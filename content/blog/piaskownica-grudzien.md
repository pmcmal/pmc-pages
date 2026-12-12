---
title: Co nowego w piaskownicy
date: 2026-12-12
excerpt: Laboratorium słuchawek, kalkulator elektronika, łamigłówka Obwód, komiwojażer na żywo, automat perkusyjny, gra Kwarantanna i osiem motywów wizualnych.
draft: true
---

Piaskownica to miejsce na stronie, gdzie lądują nowe apki, zanim trafią na stronę główną. Działają pod swoimi adresami, ale jeszcze je testuję. Ostatnio trochę się tam nazbierało, więc krótki przegląd.

Wspólna cecha wszystkich poniżej: działają w całości w przeglądarce. Nie ma backendu, kont ani wysyłania danych — po załadowaniu strony da się z nich korzystać bez internetu, a jedyne, co zostaje, to rekordy czy zapisane wzory w `localStorage` na Twoim urządzeniu. Większość z nich napisałem z pomocą asystenta AI Claude.

## Laboratorium słuchawek

`/laboratorium-sluchawek` — dla każdego, kto bawi się DAP-ami i słuchawkami (jak ja z G88). Pięć zakładek:

- **Kanały i faza** — lewy, prawy, oba w fazie i w przeciwfazie, plus przełączanie A/B. Przy każdym trybie jest opis, czego się spodziewać — np. w przeciwfazie dźwięk robi się rozmyty, „w środku czaszki” i traci bas.
- **Przemiatanie** sinusem 20 Hz – 20 kHz i generator stałego tonu. Dobre do szukania rezonansów, brzęczenia obudowy albo problemu po modzie.
- **Test słyszenia** — schodzi od 20 kHz w dół i podaje bardzo zgrubne widełki wiekowe. Celowo bez udawania diagnozy.
- **Kalkulator mocy** — z czułości i impedancji słuchawek liczy, ile napięcia i mocy trzeba na 110 dB SPL, a dla podanej mocy DAP-a mówi, czy wystarczy, czy jest na granicy.
- **Pojemność karty** — ile albumów zmieści się na karcie 32 GB – 1 TB w FLAC 16/44,1, 24/96, 24/192, MP3, AAC czy DSD64.

Głośność startuje od -30 dBFS i nie da się jej podkręcić do pełnej skali — sinus na 0 dBFS w czułych dokanałówkach to zły pomysł.

## Kalkulator elektronika

`/kalkulator-elektronika` — pięć rzeczy, które zawsze liczyłem na kartce albo w przypadkowych kalkulatorach online:

- **kod paskowy rezystora** (4 i 5 pasków),
- **rezystor do LED** — wynik dokładny i zaokrąglony w górę do szeregu E24 i E12, z mocą rezystora dobraną z zapasem,
- **dzielnik napięcia** — w obie strony (policz Vout albo dobierz rezystory), z uwzględnieniem obciążenia,
- **timer 555** — astabilny, monostabilny i dobór R do zadanej częstotliwości i wypełnienia,
- **prawo Ohma** z mocą — podajesz dwie wartości, resztę liczy.

Pola rozumieją zapis elektronika: `4k7`, `470R`, `R47`, `100n`, `2u2`, a przecinek działa jak kropka.

## Obwód

`/obwod` — łamigłówka. Płytka drukowana się rozsypała i trzeba obracać kawałki ścieżek, żeby prąd z baterii dotarł do wszystkich diod. Plansze 5×5, 7×7 i 9×9, a w trybie „Ekspert” ścieżki mogą wychodzić za krawędź i wracać z drugiej strony. Jest dzienna łamigłówka (ta sama dla wszystkich danego dnia), kody poziomów do podzielenia się konkretną planszą i rekordy czasu i ruchów. Da się grać samą klawiaturą.

## Komiwojażer — ewolucja na żywo

`/komiwojazer` — ukłon w stronę studiów. Na studiach, w ramach projektu z algorytmów ewolucyjnych, napisałem solver problemu komiwojażera oparty na algorytmie genetycznym. To jego nowoczesna wersja: trasy rozmnażają się, mutują i konkurują na oczach widza.

Start jest na mapie Polski, więc długość trasy widać w kilometrach. Można klikać, żeby dodawać miasta, albo wygenerować losowe, okrąg czy siatkę. Parametry da się zmieniać w trakcie: populacja, mutacja, elitaryzm, turniej, trzy rodzaje krzyżowania (OX, PMX, ERX), dwa rodzaje mutacji i opcjonalne lokalne ulepszanie 2-opt (wariant memetyczny). Tempo od kilku generacji na sekundę — żeby zobaczyć każdą zmianę trasy — do „ile się da”. Jest też uczciwe porównanie z klasyczną heurystyką: najbliższy sąsiad + 2-opt.

## Automat perkusyjny

`/automat-perkusyjny` — sekwencer krokowy (8, 16 lub 32 kroki) z ośmioma ścieżkami: stopa, werbel, dwa hi-haty, klask, tom, krowi dzwonek i bas z wyborem nut. Wszystkie dźwięki są syntezowane na bieżąco w Web Audio — nie ma żadnych próbek do pobrania. Do tego akcenty, swing, tempo 60–200 BPM, mikser z mute/solo, kilka gotowych wzorów, cztery sloty zapisu, link z wzorem do skopiowania i eksport 4 taktów do pliku WAV.

## Kwarantanna

`/kwarantanna` — gra survival w klimacie Windowsa XP. Jesteś ostatnim działającym antywirusem i bronisz pulpitu przed falami wirusów, robaków, trojanów, adware, ransomware i rootkitów. Moduły ochrony strzelają same — Ty unikasz, zbierasz bity i wybierasz aktualizacje (Skaner, Firewall, Łatka, Sandbox, Defragmentator i inne, część z ewolucjami). Co trzy minuty wchodzi boss — Botnet albo Zero-Day. Trzeba wytrzymać 15 minut, potem można zostać w trybie bez końca. Przegrana kończy się, jak przystało, niebieskim ekranem. Sterowanie WSAD albo strzałkami, na telefonie palcem.

## Osiem motywów

Na koniec zmiana, która dotyczy całej strony: przełącznik motywów wizualnych. Jest ich osiem:

- **XP Luna** — beżowy pulpit, niebieskie belki, wypukłe przyciski,
- **Y2K** — chromowane nagłówki, pastylki, siatka i scanline (domyślny),
- **Aero** — szkło jak w Viście i Siódemce,
- **Synthwave** — neonowy zachód słońca nad siatką,
- **Terminal** — monitor CRT, w wariancie zielonego albo bursztynowego fosforu,
- **Papier** — szeryfy, ziarno papieru i atrament,
- **Aurora** — płynący gradient i szklane karty,
- **Blueprint** — kalka techniczna z białą kreską.

Jasny i ciemny tryb przełącza się osobno, więc każdy motyw ma obie wersje. Apki z piaskownicy biorą kolory z motywu — plansza Obwodu czy mapa komiwojażera wyglądają inaczej w każdym z nich.

Jeśli coś się sypie albo czegoś brakuje — daj znać. Z tych, które przetrwają testy, zrobią się kafelki na stronie głównej.
