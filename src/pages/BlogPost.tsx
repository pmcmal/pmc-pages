import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { getPostBySlug, getPostTranslation, autoLinkBareDomains } from "@/lib/blog";
import { useTranslatedBlogFields } from "@/hooks/use-blog-translation";
import { usePageTitle } from "@/hooks/use-page-title";

const BlogPost = () => {
  const { slug } = useParams<{ slug: string }>();
  const post = slug ? getPostBySlug(slug) : undefined;
  const { t } = useTranslation();
  const { title, content, isTranslating } = useTranslatedBlogFields(
    slug ?? "",
    post ? { title: post.title, excerpt: post.excerpt, content: post.content } : { title: "", excerpt: "", content: "" },
    slug ? getPostTranslation(slug) : undefined,
  );
  usePageTitle(post ? title : t("blog.notFoundTitle"));

  if (!post) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <SiteHomeButton />
        <SiteControls />
        <div className="container mx-auto max-w-3xl px-4 py-16 text-center">
          <h1 className="text-2xl font-bold mb-4">{t("blog.notFoundTitle")}</h1>
          <Link to="/blog">
            <Button>{t("blog.backToBlog")}</Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHomeButton />
      <SiteControls />
      <div className="container mx-auto max-w-3xl px-4 py-16">
        <Link to="/blog" className="blog-back">
          {t("blog.backLink")}
        </Link>

        {/* Arkusz wpisu: rama (pasek okna / prompt / tabliczka rysunku) zalezy od
            motywu i jest rysowana wylacznie w src/blog-themes.css. Pasek jest
            ozdoba, wiec aria-hidden - czytnik ekranu widzi tylko naglowek i tresc. */}
        <article className="blog-sheet mt-5 rounded-xl border border-border bg-card text-card-foreground">
          <div className="blog-bar" aria-hidden="true">
            <span className="blog-bar-label">{slug}.md</span>
            <span className="blog-bar-ctl">
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="blog-sheet-body">
            {isTranslating && (
              <div className="mb-5 px-4 py-2.5 rounded-lg bg-muted border border-border text-sm text-foreground flex items-center gap-2">
                <span className="inline-block w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                Translating this post to English (can take up to ~20s the first time)…
              </div>
            )}
            <header className="blog-head">
              <div className="blog-meta">{post.date}</div>
              <h1 className="blog-title font-display text-3xl sm:text-4xl font-bold tracking-tight">{title}</h1>
            </header>
            <div className="blog-prose prose prose-gray dark:prose-invert max-w-none break-words prose-pre:overflow-x-auto">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
                {autoLinkBareDomains(content)}
              </ReactMarkdown>
            </div>
          </div>
        </article>

        <div className="mt-16">
          <PageFooter />
        </div>
      </div>
    </div>
  );
};

export default BlogPost;
