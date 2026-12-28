import gsap from 'gsap';
import {ScrollTrigger} from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

/**
 * Ties depth effects to the scroll position on the landing page. Elements opt
 * in with `data-scene`. Entrance fades stay in Reveal and ScrollText. Returns a
 * cleanup function that also restores the original styles.
 */
export function startScrollScenes(): () => void {
  const ctx = gsap.context(() => {
    const el = (name: string) => `[data-scene="${name}"]`;
    // From entering the bottom of the screen until the middle of it.
    const entering = (name: string) => ({trigger: el(name), start: 'top bottom', end: 'center center', scrub: 0.6});

    // Hero: the headline falls back while the app screenshot comes forward.
    // Both start from their resting state, so nothing jumps when GSAP loads.
    gsap.to(el('hero-shot'), {
      scale: 1.07,
      transformOrigin: '50% 0%',
      ease: 'none',
      scrollTrigger: {trigger: el('hero'), start: 'top top', end: '+=600', scrub: 0.6}
    });
    // Starts late so the buttons stay solid for as long as they can be used.
    gsap.to(el('hero-copy'), {
      y: 90,
      opacity: 0,
      ease: 'none',
      scrollTrigger: {trigger: el('hero-copy'), start: 'center top', end: 'bottom top', scrub: 0.6}
    });

    // Board cards: the two columns drift past each other for as long as they're visible.
    const passing = {trigger: el('cards'), start: 'top bottom', end: 'bottom top', scrub: 0.6};
    gsap.fromTo(el('cards-left'), {y: 50}, {y: -30, ease: 'none', scrollTrigger: passing});
    gsap.fromTo(el('cards-right'), {y: -30}, {y: 50, ease: 'none', scrollTrigger: passing});

    // Post panel: swings round to face the reader.
    gsap.from(el('post-panel'), {
      rotationY: -22,
      rotationX: 8,
      y: 60,
      transformPerspective: 1200,
      ease: 'none',
      scrollTrigger: entering('post')
    });

    // Screens: the section settles into place.
    gsap.from(el('screens-panel'), {
      scale: 0.92,
      ease: 'none',
      scrollTrigger: {trigger: el('screens'), start: 'top bottom', end: 'top 25%', scrub: 0.6}
    });
  });
  return () => ctx.revert();
}
