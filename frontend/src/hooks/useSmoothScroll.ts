import { useEffect } from 'react';

/**
 * Eased wheel scrolling for the landing page only (mounted in LandingPage,
 * removed on unmount). No dependency. Keyboard, touch, scrollbar drag and
 * in-page anchors keep native behaviour. Disabled for reduced-motion users.
 */
export function useSmoothScroll(ease = 0.085, step = 0.7) {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;

    const root = document.documentElement;
    const maxY = () => root.scrollHeight - window.innerHeight;
    let target = window.scrollY;
    let current = window.scrollY;
    let raf = 0;

    const tick = () => {
      current += (target - current) * ease;
      if (Math.abs(target - current) < 0.5) current = target;
      window.scrollTo({ top: current, behavior: 'instant' as ScrollBehavior });
      raf = current === target ? 0 : requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.defaultPrevented) return;
      // let nested scrollable areas (textareas, code boxes) scroll themselves
      let el = e.target as HTMLElement | null;
      while (el && el !== document.body) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return;
        el = el.parentElement;
      }
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : 1;
      target = Math.max(0, Math.min(maxY(), target + e.deltaY * unit * step));
      if (!raf) raf = requestAnimationFrame(tick);
    };

    // keep in sync when scrolling happens by other means (anchors, keys, drag)
    const onScroll = () => {
      if (!raf) target = current = window.scrollY;
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [ease, step]);
}
