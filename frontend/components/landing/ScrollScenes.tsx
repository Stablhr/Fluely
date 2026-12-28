'use client';

import {useEffect} from 'react';
import {motionReduced} from '@/lib/theme/theme';

/** Starts the landing page's scroll-linked motion. Renders nothing; without it the page is simply still. */
export default function ScrollScenes() {
  useEffect(() => {
    if (motionReduced()) return;
    let stop: (() => void) | undefined;
    let gone = false;
    import('./landingScenes')
      .then(({startScrollScenes}) => {
        if (!gone) stop = startScrollScenes();
      })
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return null;
}
