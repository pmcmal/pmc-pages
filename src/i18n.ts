import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

export const resources = {
  pl: {
    translation: {
      index: {
        name: "Paweł Malec",
        subtitle: "Portfolio: mini-projekty, blog, eksperymenty. Wybierz kafelek, zobacz bloga i GitHuba, LinkedIna na dole strony.",
        sectionAi: "Wsparte na AI",
        sectionOther: "Pozostałe projekty",
        open: "Otwórz",
        themeToggle: "Przełącz motyw",
        langToggle: "Zmień język",
        allProjects: "Wszystkie projekty",
        labLink: "Laboratorium",
        labLinkDesc: "Eksperymenty w wersji beta - przetestuj, zanim trafią tutaj.",
        filterAll: "Wszystko",
        filterAi: "AI",
        filterTools: "Narzędzia",
        filterGames: "Gry",
        filterAudio: "Audio",
        filterLabel: "Filtruj projekty",
        searchPlaceholder: "Szukaj projektu…",
        noResults: "Nic nie pasuje do wybranych filtrów.",
        clearFilters: "Wyczyść filtry",
      },
      blogBar: {
        title: "Blog",
        empty: "Brak wpisów jeszcze.",
        seeAll: "Zobacz wszystkie",
      },
      projects: {
        powershell: { title: "Generator Skryptów PowerShell", description: "Opisz co ma robić skrypt, a AI napisze go za Ciebie." },
        philosopher: { title: "Filozof i Coach Życiowy", description: "Opisz swój problem i otrzymaj głęboką poradę życiową." },
        recipe: { title: "Generator Przepisów AI", description: "Podaj składniki, które masz w kuchni, a AI wymyśli przepis." },
        story: { title: "Generator Opowiadań AI", description: "Gatunek, postać, zdarzenie — AI napisze dla Ciebie historię." },
        electronics: { title: "Generator Projektów Elektronicznych", description: "Pomysły na projekty Arduino, Raspberry Pi i lutowanie." },
        aiCourse: { title: "Krótki Kurs AI", description: "Interaktywny przewodnik po podstawach sztucznej inteligencji." },
        weather: { title: "Inteligentna Pogoda", description: "Prognoza, jakość powietrza i analiza pogodowa dla miejscowości." },
        store: { title: "Przykładowy Sklep WWW", description: "Demo sklepu w stylu terminala — portfolio projekt e-commerce." },
        lyricsFinder: { title: "Wyszukiwarka Tekstów Piosenek", description: "Sprawdź tekst piosenki w klimacie retro Winamp (lyrics.ovh, darmowe API)." },
        cvGenerator: { title: "Generator CV", description: "Prosty i schludny kreator CV z podglądem na żywo, zapisem w przeglądarce i eksportem do PDF." },
        tunel: { title: "Tunel", description: "Gra 3D: lec przez bramki i zbieraj krysztaly. Sterowanie dotykiem albo WSAD." },
        kalendarzCytatow: { title: "Kalendarz cytatow", description: "Cytaty z polskiej literatury dobrane przez AI, jeden na kazdy dzien miesiaca." },
        narzedzia: { title: "Drobne narzedzia", description: "Kod QR, generator hasel, konwerter jednostek i licznik tekstu - wszystko lokalnie w przegladarce." },
        kwarantanna: { title: "Kwarantanna", description: "Gra survival w stylu retro: jako antywirus bronisz pulpitu przed falami wirusów. Ulepszenia, bossowie, 15 minut do wygranej." },
        zegarLiteracki: { title: "Zegar literacki", description: "Co minutę cytat z polskiej prozy (Wolne Lektury), w którym pada aktualna godzina. Tryb kiosku i pełny ekran." },
      },
      a11y: {
        skipToContent: "Przejdź do treści",
      },
      palette: {
        open: "Otwórz paletę komend",
        openHint: "Szukaj i skacz",
        title: "Paleta komend",
        description: "Wpisz, aby wyszukać stronę, wpis na blogu, motyw lub ustawienie. Enter wybiera, Esc zamyka.",
        placeholder: "Szukaj strony, wpisu, motywu…",
        empty: "Nic nie znaleziono. Spróbuj \"help\".",
        groupPages: "Strony",
        groupBlog: "Blog",
        groupThemes: "Motywy",
        groupSettings: "Ustawienia",
        pageHome: "Strona główna",
        pageBlog: "Blog",
        pageLab: "Laboratorium",
        langTo: "Przełącz język na {{lang}}",
        langPl: "polski",
        langEn: "angielski",
        modeLight: "Jasny motyw",
        modeDark: "Ciemny motyw",
        keyboardHint: "↑↓ wybór · Enter otwiera · Esc zamyka",
        terminal: {
          sudo: "Nice try. Użytkownik pmc nie ma uprawnień roota na tej stronie.",
          ls: "projekty/  blog/  motywy/  tajne-plany-swiatowej-dominacji.txt (brak dostępu)",
          whoami: "gość. Ale z dobrym gustem: otwierasz paletę komend.",
          help: "Wpisz nazwę strony, wpisu na blogu albo motywu. Terminalowo: sudo, ls, whoami.",
        },
      },
      error: {
        title: "Coś poszło nie tak",
        body: "Ta strona nie mogła się wyświetlić. Odśwież ją albo wróć na stronę główną.",
        reload: "Odśwież",
        home: "Strona główna",
      },
      footer: {
        createdBy: "Stworzył Paweł Malec ®",
        support: "Jeśli chcesz mnie wesprzeć",
        sandbox: "Piaskownica",
      },
      notFound: {
        title: "404",
        message: "Nie znaleziono tej podstrony:",
        backHome: "Wróć do strony głównej",
      },
      blog: {
        title: "Blog",
        subtitle: "Notatki o projektach i rzeczach, które robię poza tymi podstronami.",
        empty: "Brak wpisów jeszcze.",
        notFoundTitle: "Nie znaleziono wpisu",
        backToBlog: "Wróć do bloga",
        backLink: "← Blog",
      },
      lab: {
        title: "Laboratorium",
        subtitle: "Eksperymenty, które już działają, ale jeszcze nie trafiły na stronę główną. Testuj śmiało i daj znać, co poprawić.",
        beta: "beta",
        open: "Otwórz",
        feedback: "Zgłoś uwagę",
        empty: "Na razie pusto - wszystkie eksperymenty trafiły już na stronę główną.",
        note: "Wersje beta mogą się zmieniać z dnia na dzień. „Zgłoś uwagę” otwiera nowe zgłoszenie na GitHubie (potrzebne konto GitHub).",
      },
    },
  },
  en: {
    translation: {
      index: {
        name: "Paweł Malec",
        subtitle: "Portfolio: mini-projects, blog, experiments. Pick a tile, check out the blog, GitHub and LinkedIn at the bottom of the page.",
        sectionAi: "AI-powered",
        sectionOther: "Other projects",
        open: "Open",
        themeToggle: "Toggle theme",
        langToggle: "Change language",
        allProjects: "All projects",
        labLink: "Lab",
        labLinkDesc: "Beta experiments - try them out before they land here.",
        filterAll: "All",
        filterAi: "AI",
        filterTools: "Tools",
        filterGames: "Games",
        filterAudio: "Audio",
        filterLabel: "Filter projects",
        searchPlaceholder: "Search projects…",
        noResults: "Nothing matches the selected filters.",
        clearFilters: "Clear filters",
      },
      blogBar: {
        title: "Blog",
        empty: "No posts yet.",
        seeAll: "See all",
      },
      projects: {
        powershell: { title: "PowerShell Script Generator", description: "Describe what the script should do, and AI writes it for you." },
        philosopher: { title: "Philosopher & Life Coach", description: "Describe your problem and get deep life advice." },
        recipe: { title: "AI Recipe Generator", description: "List what you have in the kitchen, and AI comes up with a recipe." },
        story: { title: "AI Story Generator", description: "Genre, character, event — AI writes a story for you." },
        electronics: { title: "Electronics Project Generator", description: "Ideas for Arduino, Raspberry Pi and soldering projects." },
        aiCourse: { title: "Short AI Course", description: "An interactive guide to the basics of artificial intelligence." },
        weather: { title: "Smart Weather", description: "Forecast, air quality and weather analysis for any location." },
        store: { title: "Sample Web Store", description: "Terminal-styled store demo — an e-commerce portfolio project." },
        lyricsFinder: { title: "Lyrics Search", description: "Check out the lyrics in a retro Winamp style (lyrics.ovh, free API)" },
        cvGenerator: { title: "CV Generator", description: "A simple and clean CV builder with live preview, browser storage, and PDF export." },
        tunel: { title: "Tunnel", description: "3D game: fly through gates and collect crystals. Touch or WASD control." },
        kalendarzCytatow: { title: "Quote Calendar", description: "Quotes from Polish literature added by AI, one for each day of the month." },
        narzedzia: { title: "Pocket tools", description: "QR code, password generator, unit converter, and text counter – all running locally in the browser." },
        kwarantanna: { title: "Quarantine", description: "Retro survival game: as an antivirus you defend the desktop against waves of viruses. Upgrades, bosses, 15 minutes to win." },
        zegarLiteracki: { title: "Literary clock", description: "Every minute a quote from Polish prose (Wolne Lektury) that mentions the current time. Kiosk mode and fullscreen." },
      },
      a11y: {
        skipToContent: "Skip to content",
      },
      palette: {
        open: "Open command palette",
        openHint: "Search and jump",
        title: "Command palette",
        description: "Type to search for a page, blog post, theme or setting. Enter selects, Esc closes.",
        placeholder: "Search a page, post, theme…",
        empty: "Nothing found. Try \"help\".",
        groupPages: "Pages",
        groupBlog: "Blog",
        groupThemes: "Themes",
        groupSettings: "Settings",
        pageHome: "Home page",
        pageBlog: "Blog",
        pageLab: "Laboratory",
        langTo: "Switch language to {{lang}}",
        langPl: "Polish",
        langEn: "English",
        modeLight: "Light mode",
        modeDark: "Dark mode",
        keyboardHint: "↑↓ select · Enter opens · Esc closes",
        terminal: {
          sudo: "Nice try. User pmc has no root privileges on this site.",
          ls: "projects/  blog/  themes/  secret-world-domination-plans.txt (permission denied)",
          whoami: "guest. But with good taste: you opened the command palette.",
          help: "Type a page name, a blog post or a theme. Terminal-style: sudo, ls, whoami.",
        },
      },
      error: {
        title: "Something went wrong",
        body: "This page could not be displayed. Reload it or go back to the home page.",
        reload: "Reload",
        home: "Home page",
      },
      footer: {
        createdBy: "Built by Paweł Malec ®",
        support: "If you'd like to support me",
        sandbox: "Sandbox",
      },
      notFound: {
        title: "404",
        message: "This page wasn't found:",
        backHome: "Back to home",
      },
      blog: {
        title: "Blog",
        subtitle: "Notes on projects and things I do outside of these mini-apps.",
        empty: "No posts yet.",
        notFoundTitle: "Post not found",
        backToBlog: "Back to blog",
        backLink: "← Blog",
      },
      lab: {
        title: "Lab",
        subtitle: "Experiments that already work but haven't made it to the home page yet. Try them and tell me what to improve.",
        beta: "beta",
        open: "Open",
        feedback: "Report an issue",
        empty: "Nothing here right now - every experiment has made it to the home page.",
        note: "Beta versions may change from day to day. \"Report an issue\" opens a new GitHub issue (a GitHub account is required).",
      },
    },
  },
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: "pl",
    supportedLngs: ["pl", "en"],
    interpolation: { escapeValue: false },
    detection: {
      order: ["localStorage", "navigator"],
      caches: ["localStorage"],
      lookupLocalStorage: "pmc-lang",
    },
  });

// <html lang> musi sledzic jezyk interfejsu, inaczej czytniki ekranu czytaja
// angielski tekst polska wymowa (index.html ma na sztywno lang="pl").
const syncHtmlLang = (lng?: string) => {
  if (typeof document === "undefined") return; // testy w node
  document.documentElement.lang = (lng ?? "pl").slice(0, 2);
};
i18n.on("languageChanged", syncHtmlLang);
syncHtmlLang(i18n.resolvedLanguage ?? i18n.language);

export default i18n;
