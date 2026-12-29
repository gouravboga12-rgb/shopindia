import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { BannerItem } from '../../hooks/useBanners';

interface HeroBannerCarouselProps {
  banners: BannerItem[];
  loading: boolean;
  onBannerClick: (banner: BannerItem) => void;
  variant?: 'mobile' | 'desktop';
  className?: string;
}

export const HeroBannerCarousel: React.FC<HeroBannerCarouselProps> = ({
  banners,
  loading,
  onBannerClick,
  variant = 'mobile',
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingTargetRef = useRef<number | null>(null);
  const lastSettledRef = useRef<number>(0);
  const userInteractedRef = useRef<boolean>(false);

  const [currentSlide, setCurrentSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const scrollToSlide = useCallback(
    (index: number, isUserInitiated: boolean) => {
      const track = trackRef.current;
      if (!track || banners.length === 0) return;
      const bounded = ((index % banners.length) + banners.length) % banners.length;

      if (isUserInitiated) {
        userInteractedRef.current = true;
      }
      pendingTargetRef.current = bounded;
      setCurrentSlide(bounded);

      const width = track.clientWidth;
      if (width > 0) {
        track.scrollTo({
          left: bounded * width,
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
      }
    },
    [banners.length]
  );

  // Keep slide index within bounds if banners list shrinks
  useEffect(() => {
    if (banners.length === 0) return;
    if (currentSlide >= banners.length) {
      setCurrentSlide(0);
      lastSettledRef.current = 0;
      if (trackRef.current) {
        trackRef.current.scrollTo({ left: 0, behavior: 'auto' });
      }
    }
  }, [banners.length, currentSlide]);

  // Auto-rotate slides when not hovered, touched, or backgrounded
  useEffect(() => {
    if (banners.length <= 1 || isPaused) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const base = pendingTargetRef.current ?? currentSlide;
      const next = (base + 1) % banners.length;
      scrollToSlide(next, false);
    }, 5000);
    return () => clearInterval(timer);
  }, [banners.length, isPaused, currentSlide, scrollToSlide]);

  const syncSettledSlide = useCallback(() => {
    const track = trackRef.current;
    if (!track || banners.length === 0) return;
    const width = track.clientWidth;
    if (width <= 0) return;

    const settled = Math.max(0, Math.min(banners.length - 1, Math.round(track.scrollLeft / width)));
    pendingTargetRef.current = null;
    setCurrentSlide(settled);

    if (settled !== lastSettledRef.current) {
      lastSettledRef.current = settled;
      if (userInteractedRef.current) {
        setAnnouncement(`Slide ${settled + 1} of ${banners.length}`);
        userInteractedRef.current = false;
      }
    }
  }, [banners.length]);

  const handleTrackScroll = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = setTimeout(() => {
      syncSettledSlide();
    }, 120);

    if (pendingTargetRef.current !== null) return;
    if (rafRef.current !== null) return;

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const track = trackRef.current;
      if (!track || banners.length === 0) return;
      const width = track.clientWidth;
      if (width <= 0) return;
      const nearest = Math.max(0, Math.min(banners.length - 1, Math.round(track.scrollLeft / width)));
      setCurrentSlide((prev) => (prev !== nearest ? nearest : prev));
    });
  }, [banners.length, syncSettledSlide]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Re-align scroll offset cleanly on orientation/resize changes
  useEffect(() => {
    const handleResize = () => {
      const track = trackRef.current;
      if (!track || banners.length === 0) return;
      track.scrollTo({ left: currentSlide * track.clientWidth, behavior: 'auto' });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [banners.length, currentSlide]);

  const isDesktop = variant === 'desktop';

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Promotions"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
      onTouchCancel={() => setIsPaused(false)}
      className={`w-full overflow-hidden relative bg-slate-100 border border-brand-border/60 ${
        isDesktop
          ? 'h-[260px] md:h-[320px] lg:h-[380px] rounded-hero shadow-premium group'
          : 'aspect-[2/1] rounded-[28px] shadow-soft'
      } ${className}`}
    >
      {banners.length > 0 ? (
        <>
          <div
            ref={trackRef}
            onScroll={handleTrackScroll}
            onScrollEnd={syncSettledSlide}
            tabIndex={0}
            role="group"
            aria-label="Promotional slides"
            style={{
              overscrollBehaviorX: 'contain',
              touchAction: 'manipulation',
            }}
            className="w-full h-full flex overflow-x-auto snap-x snap-mandatory no-scrollbar"
          >
            {banners.map((banner, idx) => (
              <div
                key={banner.id || idx}
                role="group"
                aria-roledescription="slide"
                aria-label={`${idx + 1} of ${banners.length}`}
                onClick={() => onBannerClick(banner)}
                className="flex-none w-full h-full snap-center relative cursor-pointer select-none bg-slate-100"
              >
                <img
                  src={banner.image}
                  alt={banner.title || `Promotion Banner ${idx + 1}`}
                  fetchPriority={idx === 0 ? 'high' : 'low'}
                  decoding={idx === 0 ? 'sync' : 'async'}
                  draggable={false}
                  className="w-full h-full object-cover object-center block"
                />
              </div>
            ))}
          </div>

          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>

          {/* Desktop Prev/Next Controls */}
          {isDesktop && banners.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => scrollToSlide((pendingTargetRef.current ?? currentSlide) - 1, true)}
                className="absolute left-6 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/25 hover:bg-black/45 text-white flex items-center justify-center backdrop-blur-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all duration-300 active:scale-90 z-20 focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
                aria-label="Previous slide"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => scrollToSlide((pendingTargetRef.current ?? currentSlide) + 1, true)}
                className="absolute right-6 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/25 hover:bg-black/45 text-white flex items-center justify-center backdrop-blur-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all duration-300 active:scale-90 z-20 focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
                aria-label="Next slide"
              >
                <ChevronRight size={16} />
              </button>
            </>
          )}

          {/* Pagination Indicator Dots */}
          {banners.length > 1 && (
            <nav
              aria-label="Choose a slide"
              className={`absolute left-1/2 -translate-x-1/2 flex items-center z-10 bg-slate-900/35 rounded-full ${
                isDesktop ? 'bottom-4 gap-1 px-2 py-0.5' : 'bottom-2.5 gap-1 px-1.5 py-0.5'
              }`}
            >
              {banners.map((_, idx) => {
                const active = currentSlide === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => scrollToSlide(idx, true)}
                    aria-label={`Go to slide ${idx + 1}`}
                    aria-current={active ? 'true' : undefined}
                    className="min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-white rounded-full"
                  >
                    <span
                      className={`block h-1 rounded-full transition-all duration-300 ${
                        isDesktop
                          ? active
                            ? 'w-7 bg-white'
                            : 'w-2 bg-white/55 hover:bg-white/85'
                          : active
                            ? 'w-4 bg-white'
                            : 'w-1.5 bg-white/55'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          )}
        </>
      ) : loading ? (
        <div className="absolute inset-0 skeleton-shimmer" aria-label="Loading promotions" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-zinc-500 text-xs bg-[#FAF9F6]">
          Promotions coming soon
        </div>
      )}
    </section>
  );
};
