// Podstrony, ktore technicznie dzialaja i sa dostepne pod swoim docelowym adresem,
// ale jeszcze nie sa promowane na strone glowna (nie ma ich w src/pages/Index.tsx
// jako kafelka, sa wylaczone w robots.txt). Przetestuj pod linkiem, i jesli sa OK,
// daj znac - wtedy dodajemy je jako kafelek i usuwamy stad + z robots.txt.
export interface SandboxApp {
  key: string;
  title: string;
  description: string;
  path: string;
}

export const sandboxApps: SandboxApp[] = [
  {
    key: "galeria",
    title: "Galeria kolekcji",
    description: "Zdjecia kolekcji IT, telefonow i elektroniki.",
    path: "/galeria",
  },
  {
    key: "laboratorium-sluchawek",
    title: "Laboratorium słuchawek",
    description: "Test kanałów i fazy, przemiatanie, test słyszenia, kalkulator mocy DAP i pojemności karty.",
    path: "/laboratorium-sluchawek",
  },
  {
    key: "kalkulator-elektronika",
    title: "Kalkulator elektronika",
    description: "Kod paskowy rezystora, rezystor do LED, dzielnik napięcia, timer 555, prawo Ohma.",
    path: "/kalkulator-elektronika",
  },
  {
    key: "obwod",
    title: "Obwód — łamigłówka",
    description: "Obracaj ścieżki, żeby prąd z baterii dotarł do wszystkich diod. Dzienna łamigłówka i kody poziomów.",
    path: "/obwod",
  },
  {
    key: "komiwojazer",
    title: "Komiwojażer — ewolucja na żywo",
    description: "Algorytm genetyczny rozwiązujący problem komiwojażera na żywo, z mapą Polski i porównaniem z heurystyką.",
    path: "/komiwojazer",
  },
  {
    key: "automat-perkusyjny",
    title: "Automat perkusyjny",
    description: "16-krokowy sekwencer z syntezowanymi dźwiękami, swingiem, linkiem do wzoru i eksportem WAV.",
    path: "/automat-perkusyjny",
  },
  {
    key: "kwarantanna",
    title: "Kwarantanna — gra",
    description: "Survival w stylu retro: jako antywirus bronisz pulpitu przed falami wirusów. Ulepszenia, bossowie, 15 minut do wygranej.",
    path: "/kwarantanna",
  },
  {
    key: "zegar-literacki",
    title: "Polski zegar literacki",
    description: "Co minutę cytat z polskiej prozy (Wolne Lektury), w którym pada aktualna godzina. Tryb kiosku i pełny ekran.",
    path: "/zegar-literacki",
  },
];
