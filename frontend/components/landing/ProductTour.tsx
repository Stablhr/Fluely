'use client';

import {useState, useSyncExternalStore} from 'react';
import {CalendarDays, CalendarRange, Columns3, LayoutDashboard, PanelRight, Pause, Play} from 'lucide-react';

const STEPS = [
  {icon: LayoutDashboard, label: 'Dashboard', text: 'Open tasks, deadlines and upcoming posts at a glance.'},
  {icon: Columns3, label: 'Boards', text: 'Drag cards between lists as work moves forward.'},
  {icon: PanelRight, label: 'Card details', text: 'Labels, members, due dates and files on every card.'},
  {icon: CalendarDays, label: 'Schedule', text: 'Every due date across your boards on one week.'},
  {icon: CalendarRange, label: 'Social posting', text: 'Plan posts on a calendar and schedule them to each platform.'}
];

const reducedMotion = (onChange: () => void) => {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** The recorded tour of the app (public/landing/tour.gif), pausable; starts paused for reduced motion. */
export default function ProductTour() {
  const prefersReduced = useSyncExternalStore(
    reducedMotion,
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false
  );
  const [choice, setChoice] = useState<boolean | null>(null);
  const playing = choice ?? !prefersReduced;

  return (
    <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="group relative">
        <div aria-hidden className="absolute -inset-6 -z-10 rounded-[28px] bg-primary/15 blur-3xl transition-opacity duration-700 group-hover:opacity-80" />
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xl shadow-black/10 transition-transform duration-500 ease-out group-hover:-translate-y-1">
          <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
            <span className="mx-auto rounded-md bg-muted px-3 py-0.5 text-[11px] text-muted-foreground">fluely.vercel.app</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- an animated GIF; next/image would freeze or re-encode it */}
          <img
            src={playing ? '/landing/tour.gif' : '/landing/dashboard.webp'}
            alt="A tour of Fluely: the dashboard, dragging a card across a board, a card's details, the weekly schedule, and scheduling a social post."
            width={1120}
            height={700}
            loading="lazy"
            className="block h-auto w-full bg-muted"
          />
        </div>
        <button
          type="button"
          onClick={() => setChoice(!playing)}
          aria-pressed={!playing}
          className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur transition-colors hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {playing ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />}
          {playing ? 'Pause tour' : 'Play tour'}
        </button>
      </div>

      <ol className="space-y-1">
        {STEPS.map(({icon: Icon, label, text}, i) => (
          <li key={label} className="flex gap-3 rounded-lg p-2.5 transition-colors hover:bg-muted">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-primary-text">
              <Icon size={16} aria-hidden />
            </span>
            <span>
              <span className="block text-sm font-semibold">
                <span className="mr-1.5 text-muted-foreground">{i + 1}.</span>
                {label}
              </span>
              <span className="block text-[13px] leading-snug text-muted-foreground">{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
