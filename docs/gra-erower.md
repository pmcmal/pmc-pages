# E-rower z działki — projekt gry

Trasa w grze: `/e-rower`. Kod: `src/lib/erower/` + `src/pages/ERower.tsx`.

## Skala mapy (scale.ts)
Realistyczna fizyka daje jazdę 1:1 trwającą od 57 minut (pierwszy rower) do 5 godzin (najlepszy). Dlatego **mapa jest `MAP_SCALE = 20` razy krótsza** (sklep 150 m, morze 6 km), a gracz widzi **jednostki gry**.
- Fizyka i prędkościomierz zostają realistyczne (świat). Dystans gry = `s · 20`, czas gry = `czas · 20`, więc średnia (dystans gry / czas gry) to realne km/h.
- Zużycie baterii i energia z nóg są liczone `× MAP_SCALE` na krok. `RideState.energyWh` zostaje w pełnych Wh pakietu, a zasięg w km gry równa się dawnemu zasięgowi w km (`estimatedRangeKm`, balans).
- `RideSummary.distance` [m gry] i `time` [s gry] (też czasy punktów kontrolnych) są już w jednostkach gry. Dzięki temu wyzwania, zużycie części, premia za zasięg i zapis (`bestDistance`) nie zmieniły ani jednej liczby. `RideState.s/time` zostają w jednostkach świata.
- Trasa 7500 m = 150 km gry. Punkty kontrolne: sklep 150 m, wiatrak 400, miasteczko 750, jezioro 1250, powiat 2000, miasto 3500, morze 6000. Fale wysokości i ich amplitudy są dzielone przez 20, więc nachylenia fizyczne są te same.
- `HEIGHT_EXAGGERATION = 4`: `heightAt` i `pointAt().y` (render) mają przewyższenia ×4, żeby pagórki były widoczne. `slopeAt` (fizyka) jest bez przesady. Kamera pochyla rower o `atan(slopeAt · 4)`.
- Zakręty: fale krzywizny 600/250 m, minimalny promień > 60 m (test), a teren renderuje się do ±60 m od osi, więc siatka się nie zagina.
- Nawierzchnie co 120 m, działki (ziemia, bez przeszkód) przez pierwsze 100 m. Przeszkody co 60 m: 1 / 1-2 / 2-3 (asfalt / szuter / ziemia), czyli jedna co kilka-kilkanaście sekund.
- Siła jeźdźca: `STAMINA_SCALE = 4` (pełne pedałowanie bez silnika ok. 90 s, odpoczynek ok. 22 s).
- Koniec jazdy: bateria 0 = koniec od razu (`battery:empty`), albo bez wspomagania (assist 0) opadnięcie z sił, albo postój 8 s gry, ale dopiero po ruszeniu (na starcie można spokojnie ustawiać wspomaganie).
- Bot (asysta 2) w skali świata: start ok. 5,9 km gry w 1,4 min jazdy, tier 3 ok. 121 km gry w 14,6 min jazdy. Test pilnuje widełek i czasu.

## Pętla
1. **Garaż na działce** (React UI): składasz rower z części (rama, silnik, bateria, sterownik, opony), kupujesz używane części na targu, sprzedajesz zbędne.
2. **Jazda testowa** (3D, three.js, styl PS1): ruszasz z działek drogą przez wieś do miasteczka i dalej. Jedziesz, aż padnie bateria (koniec od razu). Liczy się dystans w km gry.
3. **Wynik**: dystans, punkty kontrolne, wyzwania. Możesz **sprzedać rower**: cena = wartość części + premia za udokumentowany zasięg („przejechał 23 km na jednym ładowaniu”). Za pieniądze kupujesz lepsze części, potem następna jazda.
4. **Wyzwania** dają pieniądze i odblokowują lepszy towar na targu. Finał: dojechać nad morze (120 km gry).

## Fizyka (sim/ride.ts)
- Siły wzdłuż drogi: `F = F_motor + F_nogi − F_toczenia − F_powietrza − m·g·sin(θ) − F_hamulca`.
  - `F_toczenia = Crr(nawierzchnia) · rollingFactor · m·g`. Crr: asfalt 0.006, szuter 0.012, ziemia 0.018, trawa 0.035. Gorsza przyczepność opony (`offroadGrip`) zwiększa Crr poza asfaltem do ×1.5.
  - `F_powietrza = ½·ρ·CdA·v²`, gdzie ρ = 1.2.
  - `m` = jeździec 80 kg + rower.
  - Moc przechodzi w siłę jako `F = P / max(v, 1.5)`, żeby ruszanie nie dzieliło przez zero.
- **Jeździec**:
  - Moc nóg `pedal · 130 W · (0.4 + 0.6·stamina)`.
  - Siła (`stamina`) spada przy pedałowaniu (pełne pedałowanie bez silnika: ok. 90 s z 1 do 0, ze wspomaganiem wolniej proporcjonalnie do udziału silnika) i odnawia się w ok. 22 s, gdy nie pedałujesz. Wyczerpany jeździec bez wspomagania nie pedałuje, dopóki nie odpocznie.
- **Wspomaganie (PAS)**: silnik działa tylko przy pedałowaniu (`pedal > 0.1`).
  - Poziom `assist` 0..5 → ułamek mocy maks.: `[0, 0.2, 0.35, 0.55, 0.75, 1]`.
  - Powyżej `speedLimitKmh` wspomaganie wygasa liniowo w 2 km/h.
  - Mid-drive (`kind: "mid"`): na podjazdach > 4% sprawność +5% (lepsze przełożenie).
- **Bateria**:
  - Pobór `P_el = P_motor / efficiency`, w czasie świata liczony `× MAP_SCALE` (patrz „Skala mapy”).
  - Energia użyteczna: li-ion 0.9, LiFePO4 0.95, ołowiowa 0.5 pojemności (głębokie rozładowanie). Ołowiowa traci dodatkowo 20% przy dużym prądzie (efekt Peukerta, uproszczony).
  - Napięcie packa poza ±20% napięcia silnika daje sprawność −15% i ostrzeżenie.
- **Skręt**: `lateral += steer · f(v)`.
  - Poza jezdnią (`|lateral| > halfWidth`) nawierzchnia to trawa.
  - Dalej niż `halfWidth + 6` m to ściana, czyli prędkość spada.
  - Lekkie „samocentrowanie” nie jest potrzebne, bo droga się zakręca, a gracz ma ją trzymać. Krzywiznę trasy uwzględnia render, a sim liczy tylko `lateral`.
- **Przeszkody** (`track.obstaclesBetween`), trafienie przy `|lateral − o.lateral| < o.radius`:
  - dziura: −30% prędkości, zużycie opon i ramy;
  - kałuża: −10% i zdarzenie `puddle`;
  - garb: −5%.
- **Koniec jazdy** (`finished`):
  - bateria pusta (od razu);
  - bez wspomagania: `stamina < 0.3` i `v < 0.5 m/s` przez 3 s;
  - albo gracz kliknie „Wracam”.
- `events`: `pothole`, `puddle`, `bump`, `checkpoint:<id>`, `battery:20`, `battery:5`, `battery:empty`, `tired`.

## Zdarzenia na trasie (route-events.ts, sim/events-sim.ts, render/events-view.ts)
Jazda ma się zmieniać co kilkanaście-kilkadziesiąt sekund. Zdarzenia są **deterministyczne z ziarna trasy i numeru jazdy** (`RideContext.rideSeed`, domyślnie 0 = stałe: testy i bot). Gra podaje `save.ridesCount`, więc każda kolejna jazda ma inny układ. Generator (`generateRouteEvents`) jest czysty i liczy w metrach świata (jazda ok. 5-7 m/s). Zdarzenia zaczynają się po 150 m (pierwsza jazda jest spokojna), traktor po 500 m.

| Zdarzenie | Jak często | Fizyka | Obraz, dźwięk, HUD |
|---|---|---|---|
| **Wiatr** (`wind:head`, `wind:tail`) | odcinki 200-500 m ze szczelinami 40-150 m; w twarz 1.4-2.6 m/s, w plecy 2.4-4 m/s | opór powietrza z prędkości względnej `(v − wiatr)·abs(v − wiatr)`: w twarz kosztuje, w plecy pomaga; na krańcach narasta w 40 m | trawa i drzewa kołyszą się mocniej i wyginają z wiatrem, smugi i liście, chip ze strzałką (w górę = w plecy) i m/s, szum |
| **Deszcz** (`rain:start`, `rain:end`) | pasy 250-450 m co 500-1300 m | opór toczenia: asfalt +8%, szuter/ziemia/trawa do +28% (więcej przy słabej oponie) | kropelki (InstancedMesh przy kamerze), szare niebo, mgła, mokro, „Pada deszcz”, szum |
| **Pies** (`dog:start`, `dog:escaped`, `dog:caught`) | co kilkaset m, zamiennie z traktorem | czeka przy drodze, rusza gdy go miniesz, biegnie 18 km/h przez 6-10 s. Powyżej ok. 16 km/h uciekasz. Dogonił: −30% prędkości, −0.2 sił | low-poly pies, szczekanie, wstrząs kamery |
| **Traktor** (`tractor:start/hit/passed/off`) | ok. 30% spotkań, po 500 m | 12-15 km/h na `lateral` 0.35, po 110-170 m zjeżdża w pole. Za nim hamujesz do jego tempa (silnik 10%), wyprzedzasz na lewo (`lateral` < −0.6). Uderzenie (zbyt szybko z tyłu albo z boku): prędkość −50...−60%, odepchnięcie | traktor z przyczepą, warkot |
| **Odzysk** (`regen`) | zjazd > 4% | tylko silnik w piaście (mid nie), wspomaganie > 0; energia wraca do pakietu, lekko hamuje | „+N Wh ze zjazdu”, dźwięk |

- `RideState` ma pola opcjonalne `wind`, `rain`, `dog`, `tractor`, `regenWh`; `RideSummary` ma `regenWh`, `dogsEscaped`, `dogsCaught`, `tractorHits`. Obiekty psa i traktora powstają raz w `createRide` (pętla klatki bez alokacji).
- **Balans**: bot (trasa 1990, jazda 0) mieści się w widełkach bez zmiany testów. Za traktorem silnik pracuje 10%, bo rower i tak jedzie wolno (inaczej zejście poniżej limitu wspomagania 25 km/h zjadało kilka procent baterii na traktor).
- **Dev**: `?ev=rain|wind|wind-tail|dog|tractor` z `?start=<m>` wymusza zdarzenie (tylko DEV).
## Modele postaci i rower (render/)
- Rowerzysta i pies to gotowe modele CC0 (Quaternius) z `public/erower/models/characters/` (źródła w `CREDITS.md`), ładowane przez `render/assets.ts`. Bez modelu (testy w node, brak sieci) rysują się stare postacie z brył.
- `rider-skin.ts` ustawia kości w kodzie (stopy na pedałach, dłonie na chwytach, pochylenie, głowa), bez animacji z pliku. Czapka jest doczepiona do kości głowy.
- `dog.ts`: animacje `Idle` (czeka, odpuścił), `Gallop` (goni), `Attack` (złapał).
- Rower zostaje proceduralny (`bike-build.ts`), bo wygląd zależy od zamontowanych części. Podgląd w garażu: `createBikeModel(build, { rider: false })`.

## Paczki i dostawy (track-pickups.ts, sim/ride.ts, render/pickups.ts)
Jazda ma cel poza dystansem: monety do zebrania i paczki do rozwiezienia. Dane są czyste i deterministyczne z ziarna trasy (jak przeszkody): `track.coinsBetween / parcelsBetween / deliveriesBetween(s0, s1)`, id stabilne (numer komórki), testy w `track-pickups.test.ts`.
- **Monety**: grupa 3-6 sztuk co 4 m w jednej linii, komórka 130 m świata (grupa co ok. 110-190 m, ok. 12% komórek puste). Przesunięcie boczne losowane z `{-0.62, -0.32, 0, 0.32, 0.62}` × najwęższa połowa jezdni na długości grupy, więc ok. 1/5 grup leży na środku, reszta wymaga skrętu. Moneta pod przeszkodą jest pomijana. Zbiera się przy przejeździe (`|lateral − moneta| < 0.95`), wartość 2 zł, zdarzenie `coin`. Nic nie spowalnia roweru.
- **Paczki**: co 560 m świata (pierwsza 40-200 m), zawsze z boku od osi (0.25-0.65 połowy jezdni), promień 1 m. Limit bagażnika `CARRY_LIMIT = 3`; przy pełnym bagażniku paczka zostaje na drodze i leci zdarzenie `deliveryFull`. Zdarzenie `parcel`.
- **Punkty dostawy**: co 480 m (pierwszy 150-260 m, nie bliżej niż 45 m od punktu kontrolnego, więc część komórek jest pusta). Pierścień o promieniu 2.3 m przy krawędzi jezdni, skrzynka na listy dalej od drogi po tej samej stronie. Z paczką trzeba w nim **zatrzymać się** (prędkość < 1 m/s przez 0.7 s): −1 paczka, +30 zł, zdarzenie `delivery`. Pominięty punkt nie szkodzi, będą następne. Postój w pierścieniu nie liczy się do 8 s bezruchu kończącego jazdę, bo trwa krócej.
- **Sim**: okno znajdziek jest liczone razem z oknem przeszkód (bez alokacji w kroku). `getPickupProgress(state)` oddaje liczniki i zbiory zebranych id (HUD i render). `RideSummary`: `coins`, `parcelsDelivered`, `bonusMoney` (opcjonalne). `processRide` dodaje `bonusMoney` do pieniędzy i zwraca `RideOutcome.bonus`.
- **Balans**: bot (trzyma środek, nic nie zbiera celowo) zgarnia ok. 22 zł na starcie (6.5 km gry) i ok. 136 zł na tierze 3 (112 km gry), a wyzwania i kursy (10 zł/km) zostają głównym dochodem. Gracz, który kieruje po monety i dowozi paczki, może mieć: start ok. 25 zł z monet (+30 zł z pierwszej dostawy), tier 3 ok. 400 zł z monet + ok. 300 zł z dostaw, czyli mniej niż połowa zapłaty za kursy (ok. 1100 zł).
- **Render** (`render/pickups.ts`): monety = jedna siatka instancyjna (złote wirujące dyski, „pop” po zebraniu), paczki = karton z taśmą (kolory wierzchołków, kołysanie), dostawa = świecący pierścień + dysk + słup światła (zielone z paczką, bursztynowe bez), skrzynka i zielona strzałka nad nią tylko gdy wozisz paczkę. Razem 7 draw calli, okno 15 m za graczem i 330 m przed.
- **HUD**: karta pod baterią ze złotówkami z jazdy i licznikiem paczek (np. 2/3), komunikaty „Paczka 2/3!”, „+30 zł dostawa!”, „Bagażnik pełny”, dźwięki: blip monety, arpeggio przy odbiorze i dostawie. Ekran wyniku: „Monety: 23 (+46 zł)”, „Dostawy: 2 (+60 zł)”.

## Tempo jazdy i komunikaty (pacing.ts, time-scale.ts, RideView.tsx)
Każda jazda ma trwać najwyżej ok. 3 minuty realnego czasu, także pod koniec gry. Tryb **Auto** (domyślny): na pustych odcinkach symulacja robi do `MAX_TEMPO = 40` kroków na klatkę, a przed tym, co wymaga gracza, płynnie wraca do ×1. Przycisk w rogu i klawisz F: Auto → ×1 → ×2 → ×10. Stare zapisy `1/2/10` w `pmc-erower-speed` dają Auto (nowy format: `auto`, `x1`, `x2`, `x10`).
- **Fizyka bez zmian**: `STEP` jest stały, zmienia się tylko liczba kroków na klatkę, więc wynik jazdy i ekonomia są identyczne (test porównuje podsumowania).
- **Hamowanie przed celem**: dozwolone tempo = podłoga + 6 · odległość / prędkość, czyli maleje wykładniczo w czasie realnym, niezależnie od roweru. Wzrost tempa jest ograniczony (bez skoków).
- **×1**: start, postój, hamulec, pies (w pogoni, do 2,5 s), traktor (podjazd i pierwsze 2 s za nim), paczka (jeśli jest miejsce w bagażniku), dostawa (jeśli wieziesz paczkę), punkt kontrolny, końcówka baterii.
- **Zwolnienie częściowe**: monety, do których trzeba odbić (×14; te na wprost zbierają się same), trzymany skręt (×8), pies w tyle albo jazda za traktorem (×8), pobocze (×3).
- **Bardzo długie jazdy**: po 100 s realnych kolejne spotkania idą stopniowo do ×3 zamiast ×1 (hamulec nadal daje ×1).
- **Skręt**: dzielony przez tempo^0,75. Kamera w `scene.ts` dostaje `timeScale`, żeby nie zostawać w tyle.
- **Czasy z testu** (`pacing.test.ts`, bot): start 6 km gry: 84 s → 16 s; środek ok. 60 km: 10 min → ok. 80 s; koniec ok. 170-190 km: 27-28 min → 165-175 s.
- **Komunikaty**: małe toasty przy górnej krawędzi (maks. 2; 1,8 s, ważne 2,8 s: punkt kontrolny, bateria). Na niskim ekranie w poziomie w prawym górnym rogu pod przyciskami. Nic nie wyskakuje na środku ekranu.

## Części i ekonomia (sim/catalog.ts, sim/bike.ts, sim/economy.ts)
Ceny w zł, rynek wtórny. Poziomy (`tier`) odblokowują się wyzwaniami.

| Gniazdo | Tier 0 (start) | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|---|
| Rama | Wigry z piwnicy (16 kg, CdA 0.55, bateria ≤ 4.5 kg, 80 zł) | Góral z OLX (15 kg, 0.6, 5 kg, 250) | Trekking alu (13 kg, 0.5, 6 kg, 600) / Cargo (22 kg, 0.65, 12 kg, 1500) | Szosa karbon (8 kg, 0.4, 4 kg, 3500) |
| Silnik | Z wkrętarki (150 W, 18 V, sprawn. 0.55, 2 kg, 40) | Hub 250 W 36 V (0.78, 3.5 kg, 400) | Hub 500 W 48 V (0.8, 4.5 kg, 700) / Mid 350 W 36 V (0.85, 3.2 kg, 1400) | Mid 750 W 48 V (0.86, 4 kg, 2500) |
| Bateria | Żelowe 2×12 V 3.5 Ah (ołów, 12S1P × 2 V, 4.4 kg, 120) | 18650 z laptopów 10S2P (2.0 Ah, 5 A/ogn., stan 0.7, 1.1 kg, 150) | 10S3P 36 V 7 Ah (2.2 Ah, 10 A, 2 kg, 650) / 13S3P 48 V 8 Ah (2.6 Ah, 10 A, 2.6 kg, 1300) | 14S4P 52 V 12 Ah (3.0 Ah, 15 A, 3.8 kg, 1800) / LiFePO4 16S1P 48 V 20 Ah (3.2 V, 40 A, 9 kg, 2200) |
| Sterownik | 15 A, 25 km/h (80) | 22 A, 25 km/h (200) | 30 A, 45 km/h „odblokowany” (450) | Sinus 40 A, 45 km/h (900) |
| Opony | Łyse (opór 1.4, grip 0.3, 0 zł) | Trekking (1.0, 0.5, 120) | Terenowe (1.25, 1.0, 200) / Slick (0.75, 0.2, 250) | Uniwersalne pancerne (0.9, 0.6, 300) |

- **Start**: 300 zł + rower z tieru 0 (kompletny, kiepski). Pierwsza jazda: ok. 4–7 km gry (ok. 1,5 min jazdy).
- **Balans (test jednostkowy pilnuje)**:
  - najlepszy rower tieru 1: 15–30 km;
  - tieru 2: 25–50 km (hub 500 + pakiet 48 V), z pakietem 52 V z tieru 3: 60–110 km;
  - tieru 3: ≥ 120 km gry możliwe przy oszczędnej jeździe (asysta 2, pedałowanie).
  - **Przejście gry** (`progression.test.ts`): zachłanny bot-gracz kupuje to, co najbardziej wydłuża szacowany zasięg. Musi dojechać nad morze w 8–25 jazd, po 1. jeździe kupić ulepszenie (2. jazda ≥ 2× dalej), bez przestojów dłuższych niż 5 jazd bez zakupu. Obecnie: 6 → 27 → 58 → 91 → 138 km, morze w 14. jeździe.
  - Liczyć symulacją na trasie z `createTrack(1990)` z prostym „botem” (pedal 1, assist 2, steer trzyma środek).
- **Zużycie**: stan części spada z kilometrami (opony 0.4%/km, bateria 1% na jazdę, reszta 0.1%/km) i od dziur.
- **Wartość części**: `basePrice · (0.3 + 0.6·condition)`.
- **Sprzedaż**:
  - pojedynczej części: 50% wartości;
  - całego roweru (wszystkie zamontowane części naraz): 70% wartości + **premia za zasięg** `25 zł · najlepszy dystans tym rowerem [km]`, ale nie więcej niż wartość części;
  - po sprzedaży gniazda są puste.
- **Targ**: 10 ofert, losowane po każdej jeździe ze stanem 0.5–1.0 i ceną `basePrice · (0.35 + 0.55·condition)`. W każdym gnieździe jest oferta z dwóch najwyższych odblokowanych poziomów (zawsze jest czym ulepszać), reszta losowo z wagami. Zawsze jest też tania oferta w każdym gnieździe, w którym gracz ma pusto.
- **Kursy**: każda jazda płaci `RIDE_PAY_PER_KM = 10 zł` za km gry („paczki dla sąsiadów”). Stały dochód: bez niego po zebraniu nagród nie było za co ulepszać.
- **Podgląd w garażu**: przy ofertach i częściach z magazynu „Zasięg po montażu: X km (±Y)” plus nowe ostrzeżenia (`previewMount`).
- **Szacowany zasięg** (`computeStats`): prędkość ustalona tam, gdzie nogi (50% mocy, zmęczenie) + silnik na asyście 2 = opory na średnim wzniesieniu 1%. Zgadza się z botem ±25% (test) i nie nagradza szybszego sterownika ani mocniejszego silnika, które na trasie skracają zasięg.
- **Za wysokie napięcie**: pakiet > 1,5× napięcia silnika = sterownik odcina silnik (`motorOvervolt`, moc 0, jazda jak na samych nogach). Inaczej silnik z wkrętarki z pakietem 48 V był najoszczędniejszym rowerem w grze.
- **Antyutknięcie**: jeśli rower jest niekompletny, a pieniędzy nie starcza na brakującą najtańszą część, gracz dostaje „fuchę u sąsiada” (+100 zł, przycisk w garażu, raz na stan).

## Wyzwania (sim/challenges.ts)
Odblokowania poziomów (`economy.TIER_UNLOCKS`): sklep → 1, miasteczko → 2, powiat → 3. Każdy próg leży w zasięgu roweru z poprzedniego poziomu (dawniej tier 1 dawał wiatrak na 8 km, a start jeździ 4–7 km: zastój po 1. jeździe).

| id | Warunek | Nagroda |
|---|---|---|
| sklep | dojedź do sklepu (3 km gry = 150 m) | 100 zł, **tier 1** |
| wiatrak | dojedź pod wiatrak (8 km) | 200 zł |
| bez-nog | do sklepu bez pedałowania ponad 20% energii z nóg | 200 zł |
| miasteczko | dojedź do miasteczka (15 km) | 300 zł, **tier 2** |
| kurier | do miasteczka w < 40 min gry | 300 zł |
| jezioro | nad jezioro (25 km) | 400 zł |
| handlarz | sprzedaj rower za ≥ 1500 zł | 300 zł |
| lekkoduch | rower < 22 kg i dystans > 20 km | 300 zł |
| powiat | do miasta powiatowego (40 km) | 600 zł, **tier 3** |
| miasto | do miasta (70 km) | 800 zł |
| morze | nad morze (120 km) | koniec gry: napisy końcowe, zostaje tryb swobodny |

## Jazda 3D (render/)
- three.js, render w pełnej rozdzielczości urządzenia z antyaliasingiem; `devicePixelRatio` ograniczony per poziom jakości (low 1, medium 1.5, high 2, `quality.ts`). Canvas wypełnia hosta (100% x 100%).
  - Styl: gładki mobilny low-poly (jak Alto's Adventure / Mini Motorways w 3D), bez pikselizacji i ditheringu. Płaskie, nasycone kolory, gładkie gradienty.
  - Światło: ciepłe słońce (Directional) + półkula nieba/ziemi (Hemisphere), mapowanie tonów Khronos Neutral (nie wyszarza kolorów jak ACES), wyjście sRGB. Mapa cieni na medium/high; na low rower ma plamę cienia, bryły cieniuje Lambert.
  - Niebo (`sky.ts`): kopuła z gładkim gradientem, poświatą słońca i miękkimi chmurami; kolor horyzontu = kolor mgły, więc dal wtapia się w niebo.
  - Teren ma gładkie normalne (uśrednione w węzłach siatki), jasność kolorów liczona per węzeł; drzewa, skały i budynki zostają fasetkowe (trójkąty bez wspólnych wierzchołków).
- Świat generowany kawałkami po 200 m wokół gracza (recykling; kawałek -1 to działki za bramą, s < 0, bo kamera na starcie patrzy do tyłu):
  - tekstury: jeden atlas 1024x1024 rysowany w kodzie (`textures.ts`; kafelki 32x32 powiększone gładko 2x, napisy rysowane od razu w pełnej rozdzielczości), filtr liniowy + mipmapy + anizotropia, zawijanie kafelka w shaderze; szum słaby i miękki; asfalt czysty z kolejami, krawędziami i przerywaną linią środkową, szuter, pola (zboże, orka, rzepak, ziemniaki), cegła, eternit, okna;
  - teren: siatka 4 m x 33 pól (droga, pobocze, rów, pola); kafelek wybiera `layout.ts` (`fieldTile`), w miastach krawężnik i chodnik;
  - plan obiektów (`layout.ts`, czysta logika, ziarno trasy + numer kawałka, testy): nic nie stoi na jezdni, w wodzie ani na innym obiekcie;
  - rysowanie obiektów (`props.ts`) do jednej siatki na kawałek (`MeshBuilder`): działki (altanki, tunele, grządki, pranie...), wieś (domy z ogródkami, stodoły, stogi, traktory, kapliczki, przystanek PKS), miasta (bloki z oknami, sklepy z szyldami, stacja paliw, kościół, billboardy, zebra, znaki), jezioro (pomost, łódka, wędkarz, trzciny), plaża (parawany, parasole, latarnia, żaglówki);
  - ruch: ptaki (instancing), dym z kominów, auta z naprzeciwka, kołysanie drzew/zbóż i woda (shader), lopaty wiatraka; `World.animate(time)` korzysta z pozycji z ostatniego `update(s)`;
  - przeszkody z `track.obstaclesBetween`, słupy z przewodami, tablice z nazwą miejscowości.
- Przyroda z gotowych modeli CC0 (`render/nature.ts`, `public/erower/models/nature/nature.glb`, źródła w `CREDITS.md`): drzewa, krzaki, trawa, kwiaty, kamienie i uprawy rysowane instancingiem (jeden draw call na model), daleko uproszczone wersje drzew (`*_far`), drobnica tylko blisko gracza, zasięgi per jakość. Dosiewanie (kępy przy poboczu, rzędy upraw, linia drzew na horyzoncie): `vegetation.ts` (`scatterNature`). Bez wczytanych modeli świat rysuje dawne bryły proceduralne.
- Ziemia i droga mają własny materiał (`render/ground.ts`): faktura liczona w shaderze z jednej tekstury szumu (trawa, bruzdy pól, asfalt z koleinami, szuter, droga gruntowa, postrzępione pobocze).
- **Pory dnia** (`tod.ts`): rano / południe / złota godzina, losowane z chwili startu jazdy (dev: `?tod=morning|noon|evening`). Każda ma własny kierunek słońca, światło, mgłę, niebo (poświata, sztuczne promienie; na low bez promieni) i korektę barw przez `CustomToneMapping` (nasycenie, chłodne cienie, ciepłe światła, bez osobnego przebiegu).
- **Rzeźba i daleki plan**: `placement.hillRoll` faluje teren dalej niż ok. 8 m od jezdni (droga i symulacja bez zmian), co ok. 290 m bywa staw w niecce. `backdrop.ts` to siatka zakotwiczona w świecie (pagórki, pola, kępy lasu, dalekie domy, kościoły, wiatraki) z mgłą o niższym suficie dla grzbietów (perspektywa powietrzna).
- **Życie na wsi**: pastwiska z krowami, owcami i końmi (`critters.ts`, modele CC0, skubanie w shaderze), motyle (nie na low), baloty, sady, pasieki, stosy drewna, bocian na słupie, dalsze gospodarstwa (`layout.countryside`). Cień kontaktowy drzew i budynków to przyciemnione węzły siatki terenu.
- Rower i jeździec z prymitywów (koła, rama, bateria widoczna na ramie, kolor zależny od części).
- Kamera za rowerem, łagodnie podążająca, przechył z `lean`.
- **HUD**:
  - bateria % i Wh;
  - prędkość km/h (realna), dystans w km gry;
  - poziom wspomagania;
  - pasek sił;
  - moc silnika W;
  - następny punkt kontrolny i odległość do niego (w jednostkach gry);
  - komunikaty zdarzeń („Dziura!”, „Sklep — 3 km!”, „Bateria 20%”).
- **Sterowanie**:
  - Klawiatura: W/↑ pedałuj, A/D/←/→ skręt, S/↓ hamulec, Q/E lub 1–5 wspomaganie, Esc pauza, „Wracam” w pauzie.
  - Dotyk: lewy kciuk skręt (pozioma gałka), prawa strona: duży przycisk „Pedałuj” (trzymaj), hamulec, +/−. Wymuszony poziom z podpowiedzią.
  - Pad: lewa gałka skręt, RT pedał, LT hamulec, LB/RB wspomaganie, Start pauza.
- **Dźwięk** (Web Audio, synteza, bez plików):
  - wycie silnika (wysokość ∝ prędkość, głośność ∝ moc);
  - szum wiatru ∝ v²;
  - chrzęst szutru;
  - „łup” na dziurze, plusk w kałuży;
  - piknięcie przy 20% baterii.
  - Wyciszenie w pauzie i przycisk dźwięku.
- **Jakość**: 3 poziomy (zasięg widzenia, gęstość drzew, limit devicePixelRatio), autodobór po FPS (poniżej 30 FPS schodzi poziom niżej) w pierwszych 3 s. `prefers-reduced-motion` wyłącza kołysanie kamery.

## Podział kodu
- **Kontrakt** (bez zmian bez potrzeby): `types.ts`, `track.ts`.
- **Worker sim**:
  - `sim/*` (catalog, bike, ride, economy, challenges, save) + testy;
  - `ui/Garage.tsx`, `ui/RideResult.tsx`;
  - tłumaczenia `i18n-garage.ts`.
- **Worker 3D**:
  - `render/*`, `ui/RideView.tsx` (+ HUD, sterowanie), `src/pages/ERower.tsx` (maszyna stanów garaż → jazda → wynik, zapis przez `sim/save.ts`);
  - trasa w `App.tsx`, kafelek na stronie głównej, meta;
  - tłumaczenia `i18n-ride.ts`.
- Tłumaczenia gry są poza `src/i18n.ts` (ładowane z chunkiem gry przez `i18n.addResourceBundle`, żeby nie rosła główna paczka). W `src/i18n.ts` zostają tylko `projects.erower.*` (kafelek) i meta.

## Garaz (UI)
- Garaz i ekran wyniku to pelnoekranowa "aplikacja mobilna" (`ERower.tsx`: `fixed inset-0`, 100dvh, bez naglowka strony i stopki, sr-only `h1`). Kolumna max 480 px w pionie, w poziomie dwa panele (scena 3D po lewej, zakladki po prawej, max 1100 px). Safe-area przez `env(safe-area-inset-*)`.
- `Garage.tsx`: gorny pasek (dom, kasa, zasieg, jezyk), `BikePreview` (lazy, three.js, ~30 fps, pauza gdy karta ukryta, obrot przeciaganiem), przycisk JEDZ i dolne zakladki Rower / Targ / Magazyn / Wyzwania. Opisy czesci i akcje (zdejmij / montuj / sprzedaj / kup) w bottom sheet (`Sheet`). Plakietka "+X km" przy ofertach i magazynie to `previewMount`.
- `BikePreview.tsx` wola `createBikeModel(build)`; jezdziec i twardy cien modelu sa ukryte (po nazwach wezlow), cien robi miekki gradient.
- `app-kit.tsx`: paleta (zielen dzialki + bursztyn zachodu), przyciski "chunky", `ConditionBar`, `Chip`. Brak WebGL = statyczna ikona roweru.
- e2e: canvas jazdy lokalizujemy po `canvas[aria-label]` (podglad w garazu ma `aria-hidden`).
