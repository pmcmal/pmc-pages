---
title: ZAQE P30 — Chiński DAP again
date: 2026-12-04
excerpt: Ten sam DAC ES9018 co w G88, te same problemy, trochę inne podejście do fixa
---

Po tym jak [ogarnąłem G88](/blog/oilsky-g88-viper4android-na-chinskim-dap), dostałem do ręki ZAQE P30 — podobny segment cenowy, podobna specyfikacja (MediaTek MT6765, Android 12, własna ścieżka HiFi audio), podobne problemy z dźwiękiem. Chyba producent ten sam tylko delikatnie inne komponenty jak ekran mniejszy.

## Dwa problemy zamiast jednego

Na G88 był jeden problem: audio offload blokujący V4A. Na P30 okazało się, że są dwa niezależne.

### Problem 1: przycinanie muzyki przy zgaszonym ekranie
Klasyka chińskich produktów. Odtwarzasz hi-res FLAC np. Genesis, wyłączasz ekran urządzenia — muzyka przestała grać po kilku minutach lub zaczyna dokładać szarpanie co jakiś czas. Na Oilsky G88 tego nie miałem, bo G88 jest na Android 9 gdzie Doze jest łagodniejszy (To już sprawka Google).

P30 ma Android 12 ze standardowym mechanizmem Doze/App Standby. Żadna z apek hi-res (FiiO Music, HiBy Music, Qobuz, AIMP, Tidal, Spotify, RadioMobi) nie była na białej liście — Android zamrażał je agresywnie po zgaszeniu ekranu. A producent nawet dołożył sobie sam takowe :)))

Fix przez adb po uzyskaniu dostępu do dewelopera (dla każdej apki z osobna):

```bash
dumpsys deviceidle whitelist +com.fiio.music
cmd appops set com.fiio.music RUN_IN_BACKGROUND allow
cmd appops set com.fiio.music RUN_ANY_IN_BACKGROUND allow
```

Sprawdziłem też, czy producent nie wrzucił jakiegoś własnego "optymalizatora" (Power Genie, Protected Apps i podobne) — nic nie znalazłem, więc to czysty mechanizm systemowy, bez warstwy OEM. Jak to bywa u chińczyków przy obciętym budżecie. 

### Problem 2: audio offload (ten sam co w G88)

Porównałem `/vendor/etc/audio_policy_configuration.xml` z P30 z wersją z G88 sprzed fixa. Identyczny stan — `AUDIO_OUTPUT_FLAG_DIRECT` na porcie `direct_pcm`, routing omijający framework. ES9018, ta sama pozycja pliku, te same flagi.

Fix z repo G88 nadaje się 1:1. Jedyna różnica w implementacji: na G88 użyłem Magical OverlayFS, tutaj zrobiłem prostszy systemless moduł Magiska `zaqe_direct_pcm_fix`, który po prostu podmienia jeden plik przy starcie. Mniej zależności. Człowiek się uczy całe życie kombinować, utrudniają mu tylko co raz bardziej :)

Zweryfikowałem po restarcie:
```bash
adb shell cat /vendor/etc/audio_policy_configuration.xml | grep direct_pcm
# flags="" — czysto
```

`audioserver` działa bez crashy.


Zasadniczy wniosek: te tanie MediaTek DAP-y są często konfigurowane identycznie, co najwyżej podbijają wersję Androida. Skoro fix zadziałał na G88, prawdopodobnie zadziała na każdym podobnym urządzeniu z ES9018 i MT67xx — wystarczy podmienić jeden plik XML. Dodatkowo zająłem się też portowaniem TWRP recovery dla ułatwienia modyfikacji innym (chyba nikt tego jeszcze nie zrobił dla takich urządzeń) - niesamowite czasy mamy :) [repozytorium zaqe-p30 na GitHubie](https://github.com/pmcmal/zaqe-p30)
