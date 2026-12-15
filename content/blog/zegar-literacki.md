---
title: Polski zegar literacki — godzina z cytatu
date: 2026-12-12
excerpt: Zegar, który co minutę pokazuje cytat z polskiej prozy z aktualną godziną. Co wyszło z 1031 książek i dlaczego rano i wieczór to największy problem.
draft: true
---

Angielskie zegary literackie istnieją od dawna: co minutę pokazują fragment książki, w którym pada aktualna godzina. Polskiego chyba nie ma, więc postanowiłem sprawdzić, czy da się go zrobić automatycznie — bez ręcznego przepisywania tysięcy cytatów.

Efekt można zobaczyć pod `/zegar-literacki`. Ale ciekawsze od samego zegara okazało się to, czego się po drodze dowiedziałem o polszczyźnie i o tym, jak literatura mówi o czasie.

## Dane: Wolne Lektury

Źródło było oczywiste — Wolne Lektury mają API i porządne teksty. Downloader pobrał 1031 książek prozą (powieści i krótsza proza; liryka, dramat, bajki i poematy odpadły na starcie). To ok. 215 MB czystego tekstu.

Licencji API nie podaje, więc wyciągam ją ze stopki każdego pliku:

- domena publiczna — 948 książek,
- CC BY-SA 3.0 — 41,
- Licencja Wolnej Sztuki 1.3 — 41,
- CC BY-SA 4.0 — 1.

Licencja jest przypisana do każdego cytatu i widać ją na stronie pod autorem i tytułem. Uczciwie trzeba też dodać, że spora część trafień to przekłady (Proust, Balzac, Verne, Stendhal) — to „polska literatura” w szerokim sensie.

## Ekstraktor, czyli polska odmiana godzin

Zamiast modelu językowego napisałem ekstraktor regułowy w Pythonie. Godziny w polszczyźnie to liczebniki porządkowe rodzaju żeńskiego, w kilku przypadkach: *piąta*, *piątej*, *piątą*, a do tego formy złożone typu *dwudziesta pierwsza*. Wszystko siedzi w jawnej tabeli odmiany, bez zewnętrznego analizatora morfologicznego.

Najwięcej zabawy było z wyrażeniami, które dla obcokrajowca są zagadką:

- *wpół do trzeciej* to 2:30, a nie 3:30,
- *kwadrans na piątą* to 4:15 (kwadrans „wchodzący” w piątą godzinę),
- *trzy kwadranse na siódmą* to 6:45,
- *za dziesięć siódma* to 6:50 — i tu nagle godzina stoi w mianowniku,
- do tego *dwadzieścia po ósmej*, *dwie minuty do piątej*, *o siódmej z kwadransem*, *wybiła północ*, zapis cyfrowy typu *o godz. 7 m. 30*.

Równie ważny jest filtr fałszywych trafień. „O drugiej stronie”, „piąta kolumna” czy „jedna po drugiej” to nie godziny, więc słowo po liczebniku nie może wyglądać na rzeczownik w tym samym przypadku. Odrzucam też „po piątej”, „przed piątą” i konstrukcje „od … do …”. Reguły pilnuje zestaw testów: 111 zdań, które mają przejść, i 53, które mają odpaść.

Na końcu jest pora dnia: jeśli tuż przy godzinie stoi *rano*, *wieczorem*, *w nocy* czy *po południu*, sprawa jest jasna. Jeśli nie, ekstraktor szuka takiej frazy w zdaniu, a w ostateczności wskazówek pośrednich (*śniadanie*, *kolacja*, *spać*).

## Kilka cytatów, które mi się podobają

> „Po nocy fatalnie spędzonej Rzecki obudził się dopiero **o trzy kwadranse na siódmą**. Własnym oczom nie chciał wierzyć patrząc na zegarek, ale w końcu uwierzył.”
> — Bolesław Prus, *Lalka* (06:45)

> „Ale już **pół do trzeciej** — trzeba iść spać.”
> — Stanisław Ignacy Witkiewicz, *Nienasycenie* (02:30)

> „Poczciwy chłop — niech mu Bóg zapłaci! Godzina **jest czwarta w nocy**, ale że ciągle spać nie mogę, więc siadam do pisania, bo nie mam co ze sobą robić.”
> — Henryk Sienkiewicz, *Bez dogmatu* (04:00)

> „List z ministerstwa przyszedł dnia 10 sierpnia. A w trzy dni później, to jest 13 sierpnia **o godzinie 7 minut 46 wieczorem**, milicjant wręczył Dżekowi wezwanie z komisariatu:”
> — Janusz Korczak, *Bankructwo małego Dżeka* (19:46)

Ten ostatni jest rzadkością — i to prowadzi do wyników.

## Wynik: uczciwie

Przed startem ustaliłem sobie bramkę: zegar automatyczny ma sens, jeśli pokryje co najmniej 25% minut doby przy precyzji co najmniej 85%. Wyszło:

- **pokrycie: 287 z 1440 minut, czyli 19,9%** (9846 rekordów, 6665 unikalnych cytatów z 654 książek),
- **precyzja: 83,3%** — 150 losowych rekordów oceniłem ręcznie, poprawnych było 125.

Obie liczby poniżej progu, więc werdykt brzmi: **NO-GO dla w pełni automatycznego zegara.**

Co ciekawe, problemem nie jest samo wykrywanie godzin — w 98% przypadków fraza naprawdę była godziną. Problemy są dwa.

Pierwszy to **materiał**. Literatura mówi „o piątej”, „kwadrans na”, „wpół do”. Pełne godziny, kwadranse i połówki mają cytat dla wszystkich 24 godzin, ale minuty w rodzaju :17 pojawiają się prawie wyłącznie w XX-wiecznych tekstach z zapisem cyfrowym. Krzywa pokrycia się nasyca: 200 książek dało 168 minut, 1031 książek — 287. Kolejne książki z Wolnych Lektur niewiele już dodadzą.

Drugi, ważniejszy, to **rano czy wieczór**. „O dziesiątej” może być 10:00 albo 22:00. Tylko 97 minut (6,7% doby) ma cytat z pewną porą dnia — i tam precyzja wynosi 94%. Żeby dojść do 20% pokrycia, trzeba ten sam cytat wstawiać pod obie godziny, a wtedy co czwarty taki duplikat trafia pod złą połowę doby. Najładniejszy błąd z próbki:

> „Kiedy był już przekonany, że niedługo zacznie świtać, zegar wybił dziesiątą. Ogarnęła go rozpacz.”
> — Mark Twain, *Przygody Tomka Sawyera*

Ekstraktor zobaczył „świtać” i uznał, że to 10:00 rano. A cały dowcip polega na tym, że Tomek myślał, że już świta, a była dopiero dziesiąta wieczorem.

## Co dalej: wersja hybrydowa

Wniosek jest prosty: automat daje szkielet — ok. 290 minut i gotowy format danych — ale resztę trzeba uzupełniać ręcznie albo społecznościowo. Na stronie pokazuję przede wszystkim cytaty z rozstrzygniętą porą dnia; tam, gdzie ich brak, pojawia się cytat pasujący i rano, i wieczorem, z dopiskiem „pora dnia niepewna”. Minuty bez żadnego cytatu dostają najbliższy wcześniejszy, z adnotacją. Strona ma też tryb kiosku i pełny ekran, więc nadaje się na stary tablet na półce.

Na liście zostało: ręczna ocena niejednoznacznych cytatów, poprawki reguł (wyliczenia typu „o jednej…, o drugiej…, o trzeciej…” wciąż przechodzą przez filtr) i szukanie materiału na „nieokrągłe” minuty — dzienniki, reportaże, prasa międzywojenna.

Ekstraktor, testy i stronę zegara pisałem z pomocą asystenta AI Claude.

Zegar działa pod `/zegar-literacki` — jeśli o którejś porze trafisz na cytat pod złą godziną, to wiesz już dlaczego.
