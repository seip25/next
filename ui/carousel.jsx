"use client";
import { Children, useCallback, useEffect, useRef, useState } from "react";
import { cn } from "./utils";

/**
 * Scroll-snap Carousel styled with Bootstrap 5 + @seip/bootstrap-material.
 */
export function Carousel({
  children,
  autoPlay = 0,
  loop = false,
  showArrows = true,
  showDots = true,
  slideClassName = "w-100",
  gap = "gap-3",
  className,
  label = "Carrusel",
}) {
  const track = useRef(null);
  const slides = Children.toArray(children);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: slides.length <= 1 });

  const scrollTo = useCallback(
    (i) => {
      const el = track.current;
      if (!el) return;
      const count = el.children.length;
      const target = loop ? (i + count) % count : Math.max(0, Math.min(count - 1, i));
      const child = el.children[target];
      if (child) el.scrollTo({ left: child.offsetLeft - el.offsetLeft, behavior: "smooth" });
    },
    [loop]
  );

  const onScroll = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const kids = [...el.children];
    let closest = 0;
    let best = Infinity;
    kids.forEach((c, i) => {
      const d = Math.abs(c.offsetLeft - el.offsetLeft - el.scrollLeft);
      if (d < best) {
        best = d;
        closest = i;
      }
    });
    setIndex(closest);
    setEdges({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  }, []);

  useEffect(() => {
    onScroll();
    const el = track.current;
    if (!el) return;
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onScroll, slides.length]);

  useEffect(() => {
    if (!autoPlay || paused || slides.length <= 1) return;
    const t = setInterval(() => {
      if (edges.end) scrollTo(loop ? 0 : index);
      else scrollTo(index + 1);
    }, autoPlay);
    return () => clearInterval(t);
  }, [autoPlay, paused, index, edges.end, loop, scrollTo, slides.length]);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={label}
      className={cn("position-relative", className)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        ref={track}
        onScroll={onScroll}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") { e.preventDefault(); scrollTo(index + 1); }
          if (e.key === "ArrowLeft") { e.preventDefault(); scrollTo(index - 1); }
        }}
        className={cn("seip-carousel-track", gap)}
      >
        {slides.map((slide, i) => (
          <div key={i} role="group" aria-roledescription="slide" aria-label={`${i + 1} de ${slides.length}`} className={cn("seip-carousel-slide", slideClassName)}>
            {slide}
          </div>
        ))}
      </div>

      {showArrows && slides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Anterior"
            onClick={() => scrollTo(index - 1)}
            disabled={!loop && edges.start}
            className="btn btn-fab btn-fab-mini btn-fab-plain position-absolute top-50 start-0 translate-middle-y ms-2"
            style={{ zIndex: 5 }}
          >
            <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M12.8 5.2a.75.75 0 0 1 0 1.06L9.06 10l3.74 3.74a.75.75 0 1 1-1.06 1.06l-4.27-4.27a.75.75 0 0 1 0-1.06L11.74 5.2a.75.75 0 0 1 1.06 0Z" clipRule="evenodd" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Siguiente"
            onClick={() => scrollTo(edges.end && loop ? 0 : index + 1)}
            disabled={!loop && edges.end}
            className="btn btn-fab btn-fab-mini btn-fab-plain position-absolute top-50 end-0 translate-middle-y me-2"
            style={{ zIndex: 5 }}
          >
            <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M7.2 14.8a.75.75 0 0 1 0-1.06L10.94 10 7.2 6.26a.75.75 0 1 1 1.06-1.06l4.27 4.27a.75.75 0 0 1 0 1.06L8.26 14.8a.75.75 0 0 1-1.06 0Z" clipRule="evenodd" />
            </svg>
          </button>
        </>
      )}

      {showDots && slides.length > 1 && (
        <div className="mt-3 d-flex justify-content-center gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Ir al slide ${i + 1}`}
              aria-current={i === index}
              onClick={() => scrollTo(i)}
              className="border-0 rounded-pill p-0"
              style={{
                height: "8px",
                width: i === index ? "24px" : "8px",
                backgroundColor: i === index ? "var(--mdl-primary, var(--bs-primary))" : "var(--mdl-divider, var(--bs-border-color))",
                transition: "width 180ms ease",
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export default Carousel;
