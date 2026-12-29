import { Suspense, lazy } from "react";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { CommandPaletteHost } from "./components/CommandPaletteHost";
import { ThemeProvider } from "next-themes";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";

const PowershellScriptGenerator = lazy(() => import("./pages/PowershellScriptGenerator"));
const PhilosopherCoach = lazy(() => import("./pages/PhilosopherCoach"));
const RecipeGenerator = lazy(() => import("./pages/RecipeGenerator"));
const StoryGenerator = lazy(() => import("./pages/StoryGenerator"));
const ElectronicProjectGenerator = lazy(() => import("./pages/ElectronicProjectGenerator"));
const ShortAICourse = lazy(() => import("./pages/ShortAICourse"));
const WeatherForecastAI = lazy(() => import("./pages/WeatherForecastAI"));
const PortfolioStore = lazy(() => import("./pages/PortfolioStore"));
const BlogList = lazy(() => import("./pages/BlogList"));
const BlogPost = lazy(() => import("./pages/BlogPost"));
const Admin = lazy(() => import("./pages/Admin"));
const LyricsFinder = lazy(() => import("./pages/LyricsFinder"));
const CVGenerator = lazy(() => import("./pages/CVGenerator"));
const TunnelGame = lazy(() => import("./pages/TunnelGame"));
const DetectiveGame = lazy(() => import("./pages/DetectiveGame"));
const Tools = lazy(() => import("./pages/Tools"));
const QuoteCalendar = lazy(() => import("./pages/QuoteCalendar"));
const Gallery = lazy(() => import("./pages/Gallery"));
const Kwarantanna = lazy(() => import("./pages/Kwarantanna"));
const LiteraryClock = lazy(() => import("./pages/LiteraryClock"));
const Laboratorium = lazy(() => import("./pages/Laboratorium"));
const Privacy = lazy(() => import("./pages/Privacy"));

const AppRoutes = () => (
  <Routes>
    <Route path="/" element={<Index />} />
    <Route path="/powershell-generator" element={<PowershellScriptGenerator />} />
    <Route path="/philosopher-coach" element={<PhilosopherCoach />} />
    <Route path="/recipe-generator" element={<RecipeGenerator />} />
    <Route path="/story-generator" element={<StoryGenerator />} />
    <Route path="/electronic-project-generator" element={<ElectronicProjectGenerator />} />
    <Route path="/short-ai-course" element={<ShortAICourse />} />
    <Route path="/weather-forecast-ai" element={<WeatherForecastAI />} />
    <Route path="/portfolio-store" element={<PortfolioStore />} />
    <Route path="/blog" element={<BlogList />} />
    <Route path="/blog/:slug" element={<BlogPost />} />
    <Route path="/admin" element={<Admin />} />
    <Route path="/laboratorium" element={<Laboratorium />} />
    <Route path="/prywatnosc" element={<Privacy />} />
    {/* Piaskownica: strony gotowe technicznie, jeszcze niepromowane na strone glowna - patrz src/lib/sandbox-apps.ts */}
    <Route path="/lyrics-finder" element={<LyricsFinder />} />
    <Route path="/cv-generator" element={<CVGenerator />} />
    <Route path="/tunel" element={<TunnelGame />} />
    <Route path="/sprawa-magazynu" element={<DetectiveGame />} />
    <Route path="/narzedzia" element={<Tools />} />
    <Route path="/kalendarz-cytatow" element={<QuoteCalendar />} />
    <Route path="/galeria" element={<Gallery />} />
    <Route path="/kwarantanna" element={<Kwarantanna />} />
    <Route path="/zegar-literacki" element={<LiteraryClock />} />
    {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
    <Route path="*" element={<NotFound />} />
  </Routes>
);

// Jedyny landmark <main> na stronie: strony nie maja wspolnego layoutu, wiec
// opakowujemy trasy tutaj (strony nie moga miec wlasnego <main>). Boundary jest
// w srodku, zeby fallback tez mial landmark, i dostaje key=pathname, zeby
// po nawigacji z bledu wrocic do normalnego renderu.
const Content = () => {
  const { pathname } = useLocation();
  return (
    <main id="content" tabIndex={-1} className="outline-none">
      <ErrorBoundary key={pathname}>
        <Suspense fallback={null}>
          <AppRoutes />
        </Suspense>
      </ErrorBoundary>
    </main>
  );
};

const SkipLink = () => {
  const { t } = useTranslation();
  return (
    <a
      href="#content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-foreground focus:shadow-lg focus:ring-2 focus:ring-ring"
    >
      {t("a11y.skipToContent")}
    </a>
  );
};

// Bez QueryClientProvider, TooltipProvider i Radixowego <Toaster /> z szablonu
// shadcn: nic z nich nie korzystalo (zapytania ida przez supabase.functions,
// powiadomienia przez sonner), a razem to ~40 kB min w glownym bundlu.
const App = () => (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
    <Sonner />
    <BrowserRouter>
      <SkipLink />
      <CommandPaletteHost />
      <Content />
    </BrowserRouter>
  </ThemeProvider>
);

export default App;