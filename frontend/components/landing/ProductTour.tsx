'use client';

import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {
  BatteryFull,
  CalendarDays,
  CalendarRange,
  Columns3,
  LayoutDashboard,
  PanelRight,
  Pause,
  Play,
  Search,
  Wifi
} from 'lucide-react';
import {BrandMark} from '@/components/brand/Logo';
import MacWindow from './MacWindow';

const STEPS = [
  {icon: LayoutDashboard, label: 'Dashboard', text: 'Tasks, deadlines and posts at a glance.'},
  {icon: Columns3, label: 'Boards', text: 'Drag cards as work moves forward.'},
  {icon: PanelRight, label: 'Card details', text: 'Labels, members, dates and files.'},
  {icon: CalendarDays, label: 'Schedule', text: 'Every due date on one week.'},
  {icon: CalendarRange, label: 'Social posting', text: 'Plan and schedule posts.'}
];

const MENU = ['File', 'Edit', 'View', 'Window', 'Help'];

const motionQuery = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (onChange: () => void) => {
  const query = window.matchMedia(motionQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/**
 * The recorded tour (public/landing/tour.gif) on a laptop whose lid opens as
 * it scrolls into view. Pausable; starts paused, with the lid open, for
 * reduced motion.
 */
export default function ProductTour() {
  const prefersReduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(motionQuery).matches, () => false);
  const [choice, setChoice] = useState<boolean | null>(null);
  const playing = choice ?? !prefersReduced;
  const stage = useRef<HTMLDivElement>(null);
  const lid = useRef<HTMLDivElement>(null);

  // Scroll-linked: written straight to the style each frame, no re-render.
  useEffect(() => {
    const el = stage.current;
    const screen = lid.current;
    if (!el || !screen) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const progress = prefersReduced ? 1 : Math.min(1, Math.max(0, (innerHeight - rect.top) / (innerHeight * 0.85)));
      screen.style.transform = `rotateX(${(1 - progress) * 38}deg) scale(${0.84 + 0.16 * progress})`;
      screen.style.opacity = String(0.35 + 0.65 * progress);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    addEventListener('scroll', onScroll, {passive: true});
    addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
    };
  }, [prefersReduced]);

  return (
    <div>
      <div ref={stage} className="mx-auto max-w-5xl [perspective:2200px]">
        {/* Lid */}
        <div ref={lid} className="origin-bottom will-change-transform">
          <div className="relative rounded-t-[22px] bg-[#0d0d10] p-[1.4%] pb-[2.2%] shadow-2xl shadow-black/30 ring-1 ring-black/40">
            <span aria-hidden className="absolute left-1/2 top-[0.55%] h-[1.1%] w-[1.1%] min-h-1.5 min-w-1.5 -translate-x-1/2 rounded-full bg-[#1f2a37]" />
            {/* Display: macOS desktop */}
            <div className="relative overflow-hidden rounded-[6px] bg-[radial-gradient(120%_90%_at_20%_10%,#5b7cfa_0%,#2554c7_35%,#1b2c6b_70%,#0f1736_100%)]">
              <div className="flex h-6 items-center gap-4 bg-white/55 px-3 text-[11px] text-[#1c1c1e] backdrop-blur-md">
                <BrandMark size={13} className="text-[#1c1c1e]" />
                <span className="font-semibold">Fluely</span>
                <span className="hidden gap-4 sm:flex">
                  {MENU.map(item => (
                    <span key={item}>{item}</span>
                  ))}
                </span>
                <span className="ml-auto flex items-center gap-3">
                  <BatteryFull size={14} aria-hidden />
                  <Wifi size={13} aria-hidden />
                  <Search size={12} aria-hidden />
                  <span className="tabular-nums">Fri 9:41 AM</span>
                </span>
              </div>
              <div className="px-[4%] pb-[4%] pt-[2.5%]">
                <MacWindow title="Fluely">
                  {/* eslint-disable-next-line @next/next/no-img-element -- an animated GIF; next/image would freeze or re-encode it */}
                  <img
                    src={playing ? '/landing/tour.gif' : '/landing/dashboard.webp'}
                    alt="A tour of Fluely: the dashboard, dragging a card across a board, a card's details, the weekly schedule, and scheduling a social post."
                    width={1120}
                    height={700}
                    loading="lazy"
                    className="block h-auto w-full bg-muted"
                  />
                </MacWindow>
              </div>
              <button
                type="button"
                onClick={() => setChoice(!playing)}
                aria-pressed={!playing}
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-xs font-medium text-white backdrop-blur transition-colors hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                {playing ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />}
                {playing ? 'Pause tour' : 'Play tour'}
              </button>
            </div>
          </div>
        </div>
        {/* Base */}
        <div aria-hidden className="relative -mx-[7%] h-3 rounded-b-[18px] bg-linear-to-b from-[#e2e3e7] via-[#c9cbd1] to-[#8e9097] shadow-lg shadow-black/20 sm:h-4">
          <span className="absolute left-1/2 top-0 h-1.5 w-[15%] -translate-x-1/2 rounded-b-lg bg-[#a7a9b0]" />
        </div>
      </div>

      <ol className="stagger mx-auto mt-14 grid max-w-5xl gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {STEPS.map(({icon: Icon, label, text}, i) => (
          <li key={label} className="rounded-xl border border-border bg-card p-4 transition-transform duration-300 hover:-translate-y-1">
            <Icon size={18} className="text-primary-text" aria-hidden />
            <p className="mt-3 text-sm font-semibold">
              <span className="mr-1 text-muted-foreground">{i + 1}.</span>
              {label}
            </p>
            <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
