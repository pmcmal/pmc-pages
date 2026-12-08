---
title: Drobne narzedzia
date: 2026-12-08
excerpt: Kod QR, generator hasel, konwerter jednostek i licznik tekstu - wszystko lokalnie w przegladarce.
draft: true
---

Zaczęło się od irytacji. Potrzebowałem wygenerować kod QR do ulotki, sprawdzić liczbę znaków w opisie i przeliczyć cale na centymetry — i za każdym razem trafiałem na strony, które najpierw witały mnie banerem cookies, potem reklamą, a na końcu prosiły o „zalogowanie się, aby zapisać wynik”. Do wygenerowania kodu QR. Postanowiłem więc napisać własny zestaw drobnych narzędzi, które robią dokładnie to, po co się do nich przychodzi, i nic więcej. Bez kont, bez backendu, bez wysyłania czegokolwiek na serwer.

Pod adresem `/narzedzia` działają cztery rzeczy: generator kodów QR, generator haseł, konwerter jednostek i licznik tekstu. Wszystko wykonuje się lokalnie w przeglądarce — dane nigdy nie opuszczają komputera użytkownika. Nie ma tu żadnego API, żadnego „analitycznego” beacona, żadnego ciasteczka do zaakceptowania. Wchodzisz, korzystasz, zamykasz kartę. Jak na narzędzie przystało.

Najciekawsza część to było uświadomienie sobie, jak wiele z tych rzeczy da się zrobić „po ludzku” po stronie klienta. Hasła generuję przez `crypto.getRandomValues`, a nie przez `Math.random` — bo to drugie nie nadaje się do niczego, co ma być nieprzewidywalne, a mimo to wciąż widuję je w tutorialach. Kod QR generuję w całości w JS, bez biblioteki odpytywanej przez sieć, więc narzędzie działa też offline po pierwszym załadowaniu. Konwerter jednostek zmusił mnie do zastanowienia się nad precyzją liczb zmiennoprzecinkowych — okazuje się, że „0.1 + 0.2” potrafi popsuć wynik, jeśli nie uważać na kolejność operacji i zaokrąglanie.

Licznik tekstu był chyba największym zaskoczeniem. Wydawało się, że to najprostsze z całej czwórki — `length` i gotowe. Tymczasem liczba znaków to nie liczba znaków, gdy w tekście pojawiają się emoji, znaki diakrytyczne albo pismo łączone. Rozwiązaniem okazał się `Intl.Segmenter`, który dzieli tekst na grafemy zamiast na jednostki UTF-16. Podobnie z liczeniem słów: podział po spacji działa do momentu, w którym ktoś wklei tekst z twardymi spacjami i myślnikami.

Cały projekt to kilkaset linii kodu i kilka wieczorów, ale wrócił mi w postaci najprostszej możliwej korzyści: przestałem mieć zakładkę „qr generator online” w przeglądarce. Jeśli szukasz podobnych drobiazgów bez reklam i trackerów — zapraszam na `/narzedzia`. I jeśli czegoś tam brakuje, daj znać; dopisanie kolejnego narzędzia zajmuje mniej czasu niż znalezienie porządnego zamiennika w Google.
