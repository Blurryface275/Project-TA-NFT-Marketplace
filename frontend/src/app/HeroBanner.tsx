"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, MapPin } from "lucide-react";

export interface BannerSlide {
  id: number | string;
  title: string;
  category: string;
  date: string;
  time: string;
  venue: string;
  price: string;
  image: string;
}

const SLIDE_MS = 6000;

export default function HeroBanner({ slides }: { slides: BannerSlide[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = slides.length;
  const next = () => setIndex((i) => (i + 1) % count);

  // Tanpa animasi CSS (reduced motion), pergantian slide dipicu timer biasa
  useEffect(() => {
    if (paused || count < 2) return;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => setIndex((i) => (i + 1) % count), SLIDE_MS);
    return () => clearTimeout(t);
  }, [paused, count, index]);

  if (count === 0) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Event pilihan"
      className="relative overflow-hidden rounded-3xl bg-[#171717] text-white shadow-xl"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="relative aspect-[4/5] sm:aspect-[16/8]">
        {slides.map((s, i) => {
          const active = i === index;
          return (
            <div
              key={s.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} dari ${slides.length}`}
              aria-hidden={!active}
              className={`absolute inset-0 transition-opacity duration-700 ${
                active ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
            >
              {s.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={s.image}
                  alt=""
                  className={`h-full w-full object-cover ${active ? "banner-zoom" : ""}`}
                  style={{ animationPlayState: paused ? "paused" : "running" }}
                />
              ) : (
                <div className="h-full w-full bg-[#D94520]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/10" />

              {/* key memaksa animasi teks mulai ulang setiap slide aktif */}
              <div
                key={active ? `on-${index}` : "off"}
                className="absolute inset-x-0 bottom-0 p-6 pb-24 sm:p-10 sm:pb-24 lg:p-12 lg:pb-24"
              >
                <div className={active ? "banner-text space-y-3 sm:max-w-2xl" : "space-y-3 sm:max-w-2xl"}>
                  <span className="inline-block rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold capitalize backdrop-blur-md">
                    {s.category}
                  </span>
                  <h2 className="text-3xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
                    {s.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-medium text-white/90">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="h-4 w-4" />
                      {s.date}, {s.time}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 shrink-0" />
                      {s.venue}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 pt-2">
                    <Link
                      href={`/dashboard/buy?eventId=${s.id}`}
                      tabIndex={active ? 0 : -1}
                      className="rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-[#D94520] transition hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      Beli tiket
                    </Link>
                    <span className="text-base font-extrabold">{s.price}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Penanda waktu: tiap segmen terisi selama slide aktif, lalu pindah otomatis */}
      {slides.length > 1 && (
        <div
          role="tablist"
          aria-label="Pilih event"
          className="absolute inset-x-0 bottom-0 grid gap-2 p-4 sm:gap-3 sm:p-6"
          style={{ gridTemplateColumns: `repeat(${slides.length}, minmax(0, 1fr))` }}
        >
          {slides.map((s, i) => {
            const active = i === index;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={s.title}
                onClick={() => setIndex(i)}
                className="group text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                <span className="relative block h-1 overflow-hidden rounded-full bg-white/30">
                  <span
                    key={active ? `fill-${index}` : "idle"}
                    className={`absolute inset-y-0 left-0 block rounded-full bg-white ${
                      active ? "banner-progress" : i < index ? "w-full" : "w-0"
                    }`}
                    style={{
                      animationDuration: `${SLIDE_MS}ms`,
                      animationPlayState: paused ? "paused" : "running",
                    }}
                    onAnimationEnd={active ? next : undefined}
                  />
                </span>
                <span
                  className={`mt-2 hidden truncate text-xs font-semibold transition-colors sm:block ${
                    active ? "text-white" : "text-white/55 group-hover:text-white/80"
                  }`}
                >
                  {s.title}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
