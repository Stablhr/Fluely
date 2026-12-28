'use client';

import {useEffect, useRef} from 'react';
import {motionReduced} from '@/lib/theme/theme';

/** Animated calendar cells behind the hero. Decorative: without WebGL the plain gradient stays. */
export default function HeroField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    // three.js loads after the page is usable, so it never delays the headline.
    import('./calendarField')
      .then(({startCalendarField}) => {
        if (!gone && ref.current) stop = startCalendarField(ref.current, motionReduced());
      })
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 h-[52rem] w-full"
      // Fades at the top and bottom, and around the headline so the text stays readable.
      style={{
        maskImage:
          'linear-gradient(to bottom, transparent 8%, black 45%, black 70%, transparent), radial-gradient(ellipse 40rem 20rem at 50% 23rem, rgb(0 0 0 / 0.1) 55%, black)',
        maskComposite: 'intersect'
      }}
    />
  );
}
