import React, { Suspense, useEffect, useRef, useState } from 'react';

/** Mounts children only once the placeholder is within `margin` of the viewport. */
export const LazySection: React.FC<{
  children: React.ReactNode;
  minHeight?: number;
  margin?: string;
}> = ({ children, minHeight = 600, margin = '600px' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) return setShow(true);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: `${margin} 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);

  return (
    <div ref={ref} style={show ? undefined : { minHeight }}>
      {show && (
        <Suspense fallback={<div style={{ minHeight }} />}>{children}</Suspense>
      )}
    </div>
  );
};
