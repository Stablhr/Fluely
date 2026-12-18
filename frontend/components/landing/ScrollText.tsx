'use client';

import {useEffect, useRef, type ElementType} from 'react';

/**
 * Text whose words rise in one after another each time it scrolls into view,
 * and reset when it leaves, so the animation plays on every pass. Words are
 * only hidden once the script runs (no-JS readers see plain text), and the
 * global reduced-motion rule in kali.css makes the change instant.
 */
export default function ScrollText({
  text,
  as: Tag = 'span',
  className = '',
  delay = 0
}: {
  text: string;
  as?: ElementType;
  className?: string;
  /** ms before the first word, to follow a heading with its subtitle. */
  delay?: number;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.dataset.ready = '';
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) el.dataset.in = '';
        else delete el.dataset.in;
      },
      {rootMargin: '0px 0px -8% 0px'}
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const lines = text.split('\n');
  let index = 0;
  return (
    <Tag ref={ref} className={`scroll-text ${className}`}>
      {lines.map((line, l) => (
        <span key={l} className="block">
          {line.split(' ').map((word, w) => (
            <span key={w}>
              <span className="word" style={{transitionDelay: `${delay + index++ * 55}ms`}}>
                {word}
              </span>{' '}
            </span>
          ))}
        </span>
      ))}
    </Tag>
  );
}
