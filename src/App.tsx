import { Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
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
const HeadphoneLab = lazy(() => import("./pages/HeadphoneLab"));
const ElectronicsCalc = lazy(() => import("./pages/ElectronicsCalc"));
const CircuitGame = lazy(() => import("./pages/CircuitGame"));
const TspEvolution = lazy(() => import("./pages/TspEvolution"));
const DrumMachine = lazy(() => import("./pages/DrumMachine"));
const Kwarantanna = lazy(() => import("./pages/Kwarantanna"));
const LiteraryClock = lazy(() => import("./pages/LiteraryClock"));
const Laboratorium = lazy(() => import("./pages/Laboratorium"));

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Suspense fallback={null}>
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
              {/* Piaskownica: strony gotowe technicznie, jeszcze niepromowane na strone glowna - patrz src/lib/sandbox-apps.ts */}
              <Route path="/lyrics-finder" element={<LyricsFinder />} />
              <Route path="/cv-generator" element={<CVGenerator />} />
              <Route path="/tunel" element={<TunnelGame />} />
              <Route path="/sprawa-magazynu" element={<DetectiveGame />} />
              <Route path="/narzedzia" element={<Tools />} />
              <Route path="/kalendarz-cytatow" element={<QuoteCalendar />} />
              <Route path="/galeria" element={<Gallery />} />
              <Route path="/laboratorium-sluchawek" element={<HeadphoneLab />} />
              <Route path="/kalkulator-elektronika" element={<ElectronicsCalc />} />
              <Route path="/obwod" element={<CircuitGame />} />
              <Route path="/komiwojazer" element={<TspEvolution />} />
              <Route path="/automat-perkusyjny" element={<DrumMachine />} />
              <Route path="/kwarantanna" element={<Kwarantanna />} />
              <Route path="/zegar-literacki" element={<LiteraryClock />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;