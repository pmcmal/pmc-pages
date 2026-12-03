import type { ElementType } from "react";
import { useEffect, useRef, useState } from "react";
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
} from "lucide-react";
import { SiteControls } from "@/components/SiteControls";
import { PMCLogo } from "@/components/PMCLogo";
import { PageFooter } from "@/components/PageFooter";
import { getAllPosts, getPostTranslation, type BlogPost } from "@/lib/blog";
import { fetchWeatherTile, instantInfo, type LiveInfo } from "@/lib/tile-live";
import { useTranslatedBlogFields } from "@/hooks/use-blog-translation";

const BlogBarItem = ({ post }: { post: BlogPost }) => {
  const { title, isTranslating } = useTranslatedBlogFields(
    post.slug,
    { title: post.title, excerpt: "", content: "" },
    getPostTranslation(post.slug),
  );
  return (
    <Link to={`/blog/${post.slug}`} className="block group">
      <div className="text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1.5">
        {post.date}
        {isTranslating && (
          <span className="inline-block w-2.5 h-2.5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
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
];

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
      onMouseMove={(e) => setMousePos({ x: e.clientX, y: e.clientY })}
      onMouseLeave={() => setMousePos(null)}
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
            style={{ transform: `scale(${getScale(project.path)})`, transition: "transform 150ms ease-out" }}
            className="group flex flex-col rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:border-gray-300 dark:hover:border-gray-700 hover:shadow-md will-change-transform overflow-hidden"
          >
            <div className={`h-1 ${project.bar}`} />
            <div className="flex flex-col flex-grow p-5">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center mb-4 ${project.accent}`}>
                <Icon className="w-5 h-5" />
              </div>
              <h2 className="font-semibold mb-1">{project.title}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 flex-grow">{project.description}</p>
              {live[project.key] && (
                <span
                  className={`mt-3 text-xs truncate ${
                    live[project.key]!.kind === "data"
                      ? "text-primary font-medium"
                      : "text-gray-400 dark:text-gray-500 italic"
                  }`}
                >
                  {live[project.key]!.text}
                </span>
              )}
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-gray-400 dark:text-gray-500 group-hover:text-gray-900 dark:group-hover:text-gray-100 transition-colors">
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
  const { t, i18n } = useTranslation();
  const [blogOpen, setBlogOpen] = useState(true);
  const posts = getAllPosts();

  const projects: ProjectCard[] = projectsMeta.map((p) => ({
    ...p,
    title: t(`projects.${p.key}.title`),
    description: t(`projects.${p.key}.description`),
  }));
  const aiProjects = projects.filter((p) => p.category === "ai");
  const otherProjects = projects.filter((p) => p.category === "other");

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
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      <SiteControls />

      <div className="container mx-auto max-w-5xl xl:max-w-7xl px-4 py-16">
        <header className="flex flex-col items-center text-center mb-14">
          <PMCLogo />
          <h1 className="font-display text-xl sm:text-2xl font-semibold mt-5 tracking-tight">{t("index.name")}</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 max-w-xl">{t("index.subtitle")}</p>
        </header>

        <div className="mb-10 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
          <button
            onClick={() => setBlogOpen(!blogOpen)}
            className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
          >
            <span className="flex items-center gap-2 font-semibold">
              <Newspaper className="w-4 h-4 text-cyan-500" /> {t("blogBar.title")}
            </span>
            <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${blogOpen ? "rotate-180" : ""}`} />
          </button>
          {blogOpen && (
            <div className="px-5 pb-5 border-t border-gray-200 dark:border-gray-800 pt-4">
              {posts.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">{t("blogBar.empty")}</p>
              ) : (
                <div className="space-y-3">
                  {posts.slice(0, 3).map((post) => (
                    <BlogBarItem key={post.slug} post={post} />
                  ))}
                </div>
              )}
              <Link
                to="/blog"
                className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-gray-900 dark:hover:text-gray-100"
              >
                {t("blogBar.seeAll")} <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>

        <section className="mb-10">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-4">
            <Sparkles className="w-4 h-4" /> {t("index.sectionAi")}
          </h2>
          <ProjectGrid items={aiProjects} openLabel={t("index.open")} live={live} />
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-4">
            {t("index.sectionOther")}
          </h2>
          <ProjectGrid items={otherProjects} openLabel={t("index.open")} live={live} />
        </section>

        <div className="mt-16">
          <PageFooter />
        </div>
      </div>
    </div>
  );
};

export default Index;
