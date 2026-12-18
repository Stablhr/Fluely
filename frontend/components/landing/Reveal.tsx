'use client';

import {useEffect, useRef, type ReactNode} from 'react';

/**
 * Fades its content up when it scrolls into view. Content is only hidden after
 * the script runs, so it stays visible without JavaScript; reduced motion is
 * handled by the global rule in kali.css (transitions become instant).
 */
export default function Reveal({children, className = ''}: {children: ReactNode; className?: string}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return; // already on screen: leave it
    el.dataset.reveal = 'hidden';
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          el.dataset.reveal = 'shown';
          observer.disconnect();
        }
      },
      {rootMargin: '0px 0px -12% 0px'}
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`reveal ${className}`}>
      {children}
    </div>
  );
}
