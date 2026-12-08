---
title: Oilsky G88 — modyfikacje DAP'a
date: 2026-10-15
excerpt: Jak odblokuję pełny potencjał DAC ES9018 w G88 i robię repo pod to
---

W moje ręce wpadło urządzenmie Oilsky G88 - odtwarzacz DAP plików muzycznych wysokiej jakości np FLAC. Sprzęt na papierze niezły — dedykowany DAC ES9018, osobny wzmacniacz słuchawkowy, Android 9. W praktyce jednak od razu rzucało się w uszy, że brzmienie jest płaskie (nie ma żadnej regulacji jak w droższych urządzeniach), a żaden equalizer ani Viper4Android nie robi żadnej różnicy. Jakby dźwięk szedł obok systemu.

I właśnie o to chodzi — szedł obok. Sam system też był nie do końca dopracowany.

## Problem: audio offload

Domyślna konfiguracja G88 (jak zresztą większości tanich chińskich DAP-ów opartych na MediaTek) ustawia port `direct_pcm` z flagą `AUDIO_OUTPUT_FLAG_DIRECT`. Oznacza to, że: odtwarzacz wysyła strumień audio bezpośrednio do sprzętu, omijając kompletnie warstwę audio frameworka Androida. Czyli żaden efekt dźwiękowy po stronie systemu — Viper4Android, systemowy EQ, cokolwiek — nie ma żadnego wpływu na to, co trafia do DAC-a i ostatecznie do słuchawek.

Z perspektywy producenta to ma sens: mniej "brudu" w torze sygnału, marketing "pure signal path", tańsza implementacja. Ma też to znaczenie gdyby urządzenie było jakoś wybitnie wykonane i miało swój tor audio dostrojony - ale nie ma. Z perspektywy użytkownika chcącego cokolwiek zmienić w brzmieniu: ściana.

## Fix

Plik odpowiedzialny: `/vendor/etc/audio_policy_configuration.xml`

Zmiana jest minimalnie prosta:

```xml
<!-- PRZED -->
<mixPort name="direct_pcm" ... flags="AUDIO_OUTPUT_FLAG_DIRECT">

<!-- PO -->
<mixPort name="direct_pcm" ... flags="">
```

Plus usunięcie `direct_pcm` z listy `sources` w sekcji `routes` — żeby routing faktycznie szedł przez mikser, a nie z pominięciem.

Żeby tego nie robić ręcznie przy każdej aktualizacji (i żeby partition `/vendor` pozostała RO), zrobiłem systemless moduł Magiska z Magical OverlayFS — nakłada zmodyfikowany plik przy starcie, nie dotykając oryginalnego. Kod i gotowy moduł w repo: github.com/pmcmal/oilsky-g88

## Efekt

Po restarcie i instalacji Viper4Android RE: nareszcie działa. EQ zmienia brzmienie, V4A ViperBass słychać. ES9018 w G88 to naprawdę przyzwoity DAC, po prostu wcześniej był skutecznie zakorkowany przez konfigurację audio.

Przy okazji: przy surowym hardware offload głośność miała tylko ~15 kroków efektywnych, bo hardware volume control ES9018 ma inną granulację niż Android software volume. Po przejściu przez framework — 100 kroków, regulacja płynna.

Cały projekt zaczął się jako "sprawdzę czy da się dodać Viper'a" i zajął mi ponad trzy wieczory. Ale G88 teraz brzmi jak powinien. Albo przynajmniej lepiej i da się to brzmienie dostroić.

Całe repozytorium na moim git; https://github.com/pmcmal/oilsky-g88
