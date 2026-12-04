---
title: ZAQE P30 — portowanie modów audio z G88 i walka z Doze
date: 2026-12-04
excerpt: Ten sam DAC ES9018 co w G88, te same problemy, trochę inne podejście do fixa
---

Po tym jak [ogarnąłem G88](/blog/oilsky-g88-viper4android-na-chinskim-dap), dostałem do ręki ZAQE P30 — podobny segment cenowy, podobna specyfikacja (MediaTek MT6765, Android 12, własna ścieżka HiFi audio), podobne problemy z dźwiękiem.

W sumie: identyczny DAC ES9018.

## Dwa problemy zamiast jednego

Na G88 był jeden problem: audio offload blokujący V4A. Na P30 okazało się, że są dwa niezależne.

### Problem 1: przycinanie muzyki przy zgaszonym ekranie

Klasyk. Odtwarzasz hi-res FLAC, zasypiasz, budzisz się — muzyka przestała grać po kilku minutach. Na G88 tego nie miałem, bo G88 jest na Android 9 gdzie Doze jest łagodniejszy.

P30 ma Android 12 ze standardowym mechanizmem Doze/App Standby. Żadna z apek hi-res (FiiO Music, HiBy Music, Qobuz, AIMP, Tidal, Spotify, RadioMobi) nie była na białej liście — Android zamrażał je agresywnie po zgaszeniu ekranu.

Fix przez adb (dla każdej apki z osobna):

```bash
dumpsys deviceidle whitelist +com.fiio.music
cmd appops set com.fiio.music RUN_IN_BACKGROUND allow
cmd appops set com.fiio.music RUN_ANY_IN_BACKGROUND allow
```

Sprawdziłem też, czy producent nie wrzucił jakiegoś własnego "optymalizatora" (Power Genie, Protected Apps i podobne) — nic nie znalazłem, więc to czysty mechanizm systemowy, bez warstwy OEM.

### Problem 2: audio offload (ten sam co w G88)

Porównałem `/vendor/etc/audio_policy_configuration.xml` z P30 z wersją z G88 sprzed fixa. Identyczny stan — `AUDIO_OUTPUT_FLAG_DIRECT` na porcie `direct_pcm`, routing omijający framework. ES9018, ta sama pozycja pliku, te same flagi.

Fix z repo G88 nadaje się 1:1. Jedyna różnica w implementacji: na G88 użyłem Magical OverlayFS, tutaj zrobiłem prostszy systemless moduł Magiska `zaqe_direct_pcm_fix`, który po prostu podmienia jeden plik przy starcie. Mniej zależności.

Zweryfikowałem po restarcie:
```bash
adb shell cat /vendor/etc/audio_policy_configuration.xml | grep direct_pcm
# flags="" — czysto
```

`audioserver` działa bez crashy.

## Stan na dziś

| Co | Status |
|---|---|
| Doze whitelist — wszystkie apki | ✅ zastosowane |
| direct_pcm fix (moduł Magiska) | ✅ zastosowane, zweryfikowane |
| Viper4Android RE + APK | ⏳ do instalacji |
| Test słuchowy po V4A | ⏳ czeka na użytkownika |

Hipoteza z `indexMax=25` (kroki głośności) i `hp_impedance_enable=0` (impedancja słuchawek) — odłożone jako prawdopodobnie nieistotne po znalezieniu głównego problemu z DAC. Zweryfikuję, jak będzie pełne brzmienie z V4A.

Zasadniczy wniosek: te tanie MediaTek DAP-y są często konfigurowane identycznie. Skoro fix zadziałał na G88, prawdopodobnie zadziała na każdym podobnym urządzeniu z ES9018 i MT67xx — wystarczy podmienić jeden plik XML.
