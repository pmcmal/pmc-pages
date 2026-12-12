"use client";

import { useCallback, useEffect, useState } from "react";
import { Camera, X, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { useProjectPageTitle } from "@/hooks/use-page-title";

interface GalleryPhoto {
  name: string;
  url: string;
  title: string;
  created: string;
}

const BUCKET = "gallery";

function titleFromFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, "");
  return base.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

const Gallery = () => {
  useProjectPageTitle("galeria", "Galeria kolekcji");
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState<number | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const { data, error } = await supabase.storage.from(BUCKET).list("", {
          sortBy: { column: "created_at", order: "desc" },
        });
        if (error) throw error;
        if (!data || data.length === 0) {
          setPhotos([]);
          return;
        }

        const items: GalleryPhoto[] = data
          .filter((f) => f.name && /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name))
          .map((f) => {
            const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(f.name);
            return {
              name: f.name,
              url: urlData.publicUrl,
              title: titleFromFilename(f.name),
              created: f.created_at ?? "",
            };
          });

        setPhotos(items);
      } catch (e) {
        console.error("Gallery fetch error:", e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const openLightbox = (index: number) => setLightbox(index);
  const closeLightbox = () => setLightbox(null);

  const navigate = useCallback(
    (dir: -1 | 1) => {
      if (lightbox === null) return;
      setLightbox((lightbox + dir + photos.length) % photos.length);
    },
    [lightbox, photos.length],
  );

  useEffect(() => {
    if (lightbox === null) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") navigate(-1);
      if (e.key === "ArrowRight") navigate(1);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [lightbox, navigate]);

  return (
    <div className="min-h-screen bg-background container mx-auto p-4 pt-16 sm:pt-4 max-w-3xl xl:max-w-5xl">
      <SiteHomeButton />
      <SiteControls />

      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-lg flex items-center justify-center text-amber-500 bg-amber-500/10">
            <Camera className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-bold">Galeria kolekcji</h1>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Kolekcja IT, telefonów i elektroniki.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <span className="inline-flex items-center gap-1.5 text-gray-400 dark:text-gray-500">
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:0ms]" />
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:150ms]" />
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:300ms]" />
          </span>
        </div>
      ) : photos.length === 0 ? (
        <div className="text-center py-20 text-gray-400 dark:text-gray-500">
          <Camera className="w-12 h-12 mx-auto mb-3 opacity-40" />
          <p className="text-lg font-medium">Brak zdjęć</p>
          <p className="text-sm mt-1">Dodaj przez panel admina.</p>
        </div>
      ) : (
        <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-3">
          {photos.map((photo, i) => (
            <button
              key={photo.name}
              onClick={() => openLightbox(i)}
              className="block w-full mb-3 break-inside-avoid group cursor-pointer"
            >
              <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-800">
                <img
                  src={photo.url}
                  alt={photo.title}
                  loading="lazy"
                  className="w-full block transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              {photo.title && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 truncate text-left">
                  {photo.title}
                </p>
              )}
            </button>
          ))}
        </div>
      )}

      {lightbox !== null && photos[lightbox] && (
        <div
          className="fixed inset-0 z-[200] bg-black/90 flex items-center justify-center"
          onClick={closeLightbox}
        >
          <button
            onClick={closeLightbox}
            className="absolute top-4 right-4 text-white/70 hover:text-white p-2"
          >
            <X className="w-6 h-6" />
          </button>

          {photos.length > 1 && (
            <>
              <button
                onClick={(e) => { e.stopPropagation(); navigate(-1); }}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-white/50 hover:text-white p-2"
              >
                <ChevronLeft className="w-8 h-8" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); navigate(1); }}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-white/50 hover:text-white p-2"
              >
                <ChevronRight className="w-8 h-8" />
              </button>
            </>
          )}

          <img
            src={photos[lightbox].url}
            alt={photos[lightbox].title}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[90vw] object-contain"
          />

          {photos[lightbox].title && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-white/80 text-sm bg-black/50 px-4 py-2 rounded-lg">
              {photos[lightbox].title}
            </div>
          )}
        </div>
      )}

      <PageFooter />
    </div>
  );
};

export default Gallery;
