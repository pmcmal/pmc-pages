import type { ElementType, MouseEvent as ReactMouseEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Terminal,
  Brain,
  ChefHat,
  BookOpen,
  CircuitBoard,
  GraduationCap,
  CloudSun,
  ShoppingCart,
  ArrowRight,
  Newspaper,
  ChevronDown,
  Sparkles,
  Music,
  FileText,
  Gamepad2,
  Calendar,
  Wrench,
  ShieldAlert,
  Bike,
  Clock,
  FlaskConical,
  Search,
  X,
} from "lucide-react";
import { SiteControls } from "@/components/SiteControls";
import { PMCLogo } from "@/components/PMCLogo";
import { PageFooter } from "@/components/PageFooter";
import { getAllPosts, getPostTranslation, type BlogPost } from "@/lib/blog";
import { fetchWeatherTile, instantInfo, type LiveInfo } from "@/lib/tile-live";
import { useTranslatedBlogFields } from "@/hooks/use-blog-translation";
import { sandboxApps } from "@/lib/sandbox-apps";
import { PROJECT_TAG_ORDER, tagsFor, type ProjectTag } from "@/lib/project-tags";
import { usePageTitle } from "@/hooks/use-page-title";

const BlogBarItem = ({ post }: { post: BlogPost }) => {
  const { title, isTranslating } = useTranslatedBlogFields(
    post.slug,
    { title: post.title, excerpt: "", content: "" },
    getPostTranslation(post.slug),
  );
  return (
    <Link to={`/blog/${post.slug}`} className="block group">
      <div className="text-xs text-muted-foreground flex items-center gap-1.5">
        {post.date}
        {isTranslating && (
          <span className="inline-block w-2.5 h-2.5 border-2 border-muted-foreground border-t-transparent rounded-full animate-spin" />
        )}
      </div>
      <div className="font-medium group-hover:underline">{title}</div>
    </Link>
  );
};

interface ProjectMeta {
  key: string;
  path: string;
  icon: ElementType;
  accent: string;
  bar: string;
  category: "ai" | "other";
}

interface ProjectCard {
  key: string;
  title: string;
  description: string;
  path: string;
  icon: ElementType;
  accent: string;
  bar: string;
  category: "ai" | "other";
}

const projectsMeta: ProjectMeta[] = [
  { key: "powershell", path: "/powershell-generator", icon: Terminal, accent: "text-sky-500 bg-sky-500/10", bar: "bg-sky-500", category: "ai" },
  { key: "philosopher", path: "/philosopher-coach", icon: Brain, accent: "text-violet-500 bg-violet-500/10", bar: "bg-violet-500", category: "ai" },
  { key: "recipe", path: "/recipe-generator", icon: ChefHat, accent: "text-orange-500 bg-orange-500/10", bar: "bg-orange-500", category: "ai" },
  { key: "story", path: "/story-generator", icon: BookOpen, accent: "text-pink-500 bg-pink-500/10", bar: "bg-pink-500", category: "ai" },
  { key: "electronics", path: "/electronic-project-generator", icon: CircuitBoard, accent: "text-emerald-500 bg-emerald-500/10", bar: "bg-emerald-500", category: "ai" },
  { key: "aiCourse", path: "/short-ai-course", icon: GraduationCap, accent: "text-indigo-500 bg-indigo-500/10", bar: "bg-indigo-500", category: "other" },
  { key: "weather", path: "/weather-forecast-ai", icon: CloudSun, accent: "text-purple-500 bg-purple-500/10", bar: "bg-purple-500", category: "other" },
  { key: "store", path: "/portfolio-store", icon: ShoppingCart, accent: "text-lime-500 bg-lime-500/10", bar: "bg-lime-500", category: "other" },
  { key: "lyricsFinder", path: "/lyrics-finder", icon: Music, accent: "text-fuchsia-500 bg-fuchsia-500/10", bar: "bg-fuchsia-500", category: "other" },
  { key: "cvGenerator", path: "/cv-generator", icon: FileText, accent: "text-indigo-500 bg-indigo-500/10", bar: "bg-indigo-500", category: "other" },
  { key: "tunel", path: "/tunel", icon: Gamepad2, accent: "text-green-500 bg-green-500/10", bar: "bg-green-500", category: "other" },
  { key: "kalendarzCytatow", path: "/kalendarz-cytatow", icon: Calendar, accent: "text-rose-500 bg-rose-500/10", bar: "bg-rose-500", category: "ai" },
  { key: "narzedzia", path: "/narzedzia", icon: Wrench, accent: "text-orange-500 bg-orange-500/10", bar: "bg-orange-500", category: "other" },
  { key: "kwarantanna", path: "/kwarantanna", icon: ShieldAlert, accent: "text-red-500 bg-red-500/10", bar: "bg-red-500", category: "other" },
  { key: "erower", path: "/e-rower", icon: Bike, accent: "text-amber-600 bg-amber-600/10", bar: "bg-amber-600", category: "other" },
  { key: "zegarLiteracki", path: "/zegar-literacki", icon: Clock, accent: "text-amber-500 bg-amber-500/10", bar: "bg-amber-500", category: "other" },
];

// Filtry na stronie glownej. Wybor (tag + fraza) trzymamy w sessionStorage:
// powrot z podstrony przyciskiem "wstecz" zostawia liste tak, jak byla, ale
// nowa karta / nowe wejscie zaczyna od "Wszystko".
type FilterTag = "all" | ProjectTag;
const FILTER_KEY = "pmc-home-filter";
const FILTER_LABEL: Record<FilterTag, string> = {
  all: "index.filterAll",
  ai: "index.filterAi",
  tools: "index.filterTools",
  games: "index.filterGames",
  audio: "index.filterAudio",
};

function readFilter(): { tag: FilterTag; query: string } {
  try {
    const raw = JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? "null") as { tag?: string; query?: string } | null;
    const tag = raw?.tag && (raw.tag === "all" || (PROJECT_TAG_ORDER as readonly string[]).includes(raw.tag)) ? (raw.tag as FilterTag) : "all";
    return { tag, query: typeof raw?.query === "string" ? raw.query.slice(0, 100) : "" };
  } catch {
    return { tag: "all", query: "" };
  }
}

// Bez wielkosci liter i bez polskich znakow, zeby "zrodlo" znalazlo "Źródło".
function normalize(text: string): string {
  return text.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const MAGNIFY_RADIUS = 220;
const MAGNIFY_MAX_SCALE = 1.06;

const ProjectGrid = ({
  items,
  openLabel,
  live,
}: {
  items: ProjectCard[];
  openLabel: string;
  live: Record<string, LiveInfo | null>;
}) => {
  const cardRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const hoveredRef = useRef<HTMLElement | null>(null);

  // Swiatlo pod kursorem i pochylenie kafelka: zmienne CSS ustawiamy wprost
  // na elemencie (bez stanu Reacta), bo zmieniaja sie przy kazdym ruchu myszy.
  // Sila pochylenia (--tile-tilt) zalezy od motywu - w czesci motywow to 0.
  const trackPointer = (e: ReactMouseEvent<HTMLDivElement>) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>(".theme-tile");
    if (hoveredRef.current && hoveredRef.current !== card) resetTilt(hoveredRef.current);
    hoveredRef.current = card;
    if (!card) return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    card.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
    card.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
    card.style.setProperty("--px", (px - 0.5).toFixed(3));
    card.style.setProperty("--py", (py - 0.5).toFixed(3));
  };
  const resetTilt = (el: HTMLElement) => {
    el.style.setProperty("--px", "0");
    el.style.setProperty("--py", "0");
  };

  const getScale = (path: string) => {
    if (!mousePos) return 1;
    const el = cardRefs.current[path];
    if (!el) return 1;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dist = Math.hypot(mousePos.x - cx, mousePos.y - cy);
    if (dist > MAGNIFY_RADIUS) return 1;
    const t = 1 - dist / MAGNIFY_RADIUS;
    return 1 + t * (MAGNIFY_MAX_SCALE - 1);
  };

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
      onMouseMove={(e) => {
        setMousePos({ x: e.clientX, y: e.clientY });
        trackPointer(e);
      }}
      onMouseLeave={() => {
        setMousePos(null);
        if (hoveredRef.current) resetTilt(hoveredRef.current);
        hoveredRef.current = null;
      }}
    >
      {items.map((project) => {
        const Icon = project.icon;
        return (
          <Link
            key={project.path}
            ref={(el) => {
              cardRefs.current[project.path] = el;
            }}
            to={project.path}
            style={{
              transform: `perspective(900px) rotateX(calc(var(--py, 0) * var(--tile-tilt, 0deg) * -1)) rotateY(calc(var(--px, 0) * var(--tile-tilt, 0deg))) scale(${getScale(project.path)})`,
            }}
            className="theme-tile group flex flex-col rounded-xl border border-border bg-card text-card-foreground hover:border-border hover:shadow-md will-change-transform overflow-hidden"
          >
            <div className={`h-1 ${project.bar}`} />
            <div className="flex flex-col flex-grow p-5">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center mb-4 ${project.accent}`}>
                <Icon className="w-5 h-5" />
              </div>
              <h2 className="font-semibold mb-1">{project.title}</h2>
              <p className="text-sm text-muted-foreground flex-grow">{project.description}</p>
              {live[project.key] && (
                <span
                  className={`mt-3 text-xs truncate ${
                    live[project.key]!.kind === "data"
                      ? "text-primary font-medium"
                      : "text-muted-foreground italic"
                  }`}
                >
                  {live[project.key]!.text}
                </span>
              )}
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                {openLabel} <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </Link>
        );
      })}
    </div>
  );
};

const Index = () => {
  usePageTitle();
  const { t, i18n } = useTranslation();
  const [blogOpen, setBlogOpen] = useState(true);
  const posts = getAllPosts();

  const projects: ProjectCard[] = projectsMeta.map((p) => ({
    ...p,
    title: t(`projects.${p.key}.title`),
    description: t(`projects.${p.key}.description`),
  }));
  const [filter, setFilter] = useState(readFilter);
  useEffect(() => {
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify(filter));
    } catch {
      /* storage niedostepny - filtr dziala do odswiezenia */
    }
  }, [filter]);

  const needle = useMemo(() => normalize(filter.query.trim()), [filter.query]);
  const visible = projects.filter(
    (p) =>
      (filter.tag === "all" || tagsFor(p.key, p.category).includes(filter.tag)) &&
      (!needle || normalize(`${p.title} ${p.description}`).includes(needle)),
  );
  const aiProjects = visible.filter((p) => p.category === "ai");
  const otherProjects = visible.filter((p) => p.category === "other");
  const filtersActive = filter.tag !== "all" || needle !== "";

  // Zywe paski na kafelkach. Wszystko poza pogoda liczy sie od razu, bez
  // zadnego zapytania - przyklady losuja sie raz na wejscie, a rekordy
  // i zapisy czytamy z pamieci przegladarki.
  const [live, setLive] = useState<Record<string, LiveInfo | null>>({});

  useEffect(() => {
    const initial: Record<string, LiveInfo | null> = {};
    for (const project of projectsMeta) initial[project.key] = instantInfo(project.key);
    setLive(initial);

    // Pogoda dochodzi osobno, zeby nie blokowala reszty strony.
    let cancelled = false;
    void fetchWeatherTile().then((info) => {
      if (!cancelled && info) setLive((prev) => ({ ...prev, weather: info }));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteControls />

      <div className="container mx-auto max-w-5xl xl:max-w-7xl px-4 py-16">
        <header className="flex flex-col items-center text-center mb-14">
          <PMCLogo />
          <h1 className="theme-hero-name font-display text-xl sm:text-2xl font-semibold mt-5 tracking-tight">{t("index.name")}</h1>
          <p className="text-muted-foreground mt-2 max-w-xl">{t("index.subtitle")}</p>
        </header>

        <div className="mb-10 rounded-xl border border-border bg-card text-card-foreground overflow-hidden">
          <button
            onClick={() => setBlogOpen(!blogOpen)}
            className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-muted/40 transition-colors"
          >
            <span className="flex items-center gap-2 font-semibold">
              <Newspaper className="w-4 h-4 text-primary" /> {t("blogBar.title")}
            </span>
            <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${blogOpen ? "rotate-180" : ""}`} />
          </button>
          {blogOpen && (
            <div className="px-5 pb-5 border-t border-border pt-4">
              {posts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("blogBar.empty")}</p>
              ) : (
                <div className="space-y-3">
                  {posts.slice(0, 3).map((post) => (
                    <BlogBarItem key={post.slug} post={post} />
                  ))}
                </div>
              )}
              <Link
                to="/blog"
                className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                {t("blogBar.seeAll")} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>

        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="group" aria-label={t("index.filterLabel")} className="flex flex-wrap gap-2">
            {(["all", ...PROJECT_TAG_ORDER] as FilterTag[]).map((tag) => {
              const active = filter.tag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter((f) => ({ ...f, tag }))}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {t(FILTER_LABEL[tag])}
                </button>
              );
            })}
          </div>
          <label className="relative block w-full sm:w-64">
            <span className="sr-only">{t("index.searchPlaceholder")}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={filter.query}
              maxLength={100}
              onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
              placeholder={t("index.searchPlaceholder")}
              className="h-9 w-full rounded-full border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
          </label>
        </div>

        {aiProjects.length > 0 && (
          <section className="mb-10">
            <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-4">
              <Sparkles className="w-4 h-4" /> {t("index.sectionAi")}
            </h2>
            <ProjectGrid items={aiProjects} openLabel={t("index.open")} live={live} />
          </section>
        )}

        {otherProjects.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-4">
              {t("index.sectionOther")}
            </h2>
            <ProjectGrid items={otherProjects} openLabel={t("index.open")} live={live} />
          </section>
        )}

        {visible.length === 0 && (
          <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center text-muted-foreground">
            <p>{t("index.noResults")}</p>
            {filtersActive && (
              <button
                type="button"
                onClick={() => setFilter({ tag: "all", query: "" })}
                className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline underline-offset-2"
              >
                <X className="w-3.5 h-3.5" aria-hidden /> {t("index.clearFilters")}
              </button>
            )}
          </div>
        )}

        {/* Dyskretny odnosnik do publicznej piaskownicy - bez kafelka, zeby nie
            mieszac eksperymentow w becie z gotowymi projektami. */}
        {sandboxApps.length > 0 && (
          <Link
            to="/laboratorium"
            className="group mt-10 flex items-center gap-3 rounded-xl border border-dashed border-border px-5 py-4 text-sm text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
          >
            <FlaskConical className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            <span className="flex-grow">
              <span className="font-semibold text-foreground">{t("index.labLink")}</span>{" "}
              <span className="rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                {sandboxApps.length} beta
              </span>{" "}
              <span className="block sm:inline mt-1 sm:mt-0">{t("index.labLinkDesc")}</span>
            </span>
            <ArrowRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        )}

        <div className="mt-16">
          <PageFooter />
        </div>
      </div>
    </div>
  );
};

export default Index;
