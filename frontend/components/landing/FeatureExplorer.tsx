'use client';

import {useRef, useState, type KeyboardEvent} from 'react';
import {Check} from 'lucide-react';
import MacWindow from './MacWindow';
import ScrollText from './ScrollText';

const FEATURES = [
  {
    id: 'dashboard',
    tab: 'Dashboard',
    title: 'Know where everything stands',
    text: 'Your day starts with the numbers that matter: open tasks, what is due this week, what is overdue, and the posts going out next.',
    points: [
      'Workload for the next seven days',
      'Overdue work flagged first',
      'Upcoming posts and recent boards'
    ]
  },
  {
    id: 'boards',
    tab: 'Boards',
    title: 'Move work forward with a drag',
    text: 'Lists and cards for every project. Drag a card to the next stage and everyone on the board sees it right away.',
    points: [
      'Labels, members and due dates',
      'Share boards as editor or viewer',
      'Done cards tidy themselves up'
    ]
  },
  {
    id: 'card',
    tab: 'Card details',
    title: 'Everything about a task in one place',
    text: 'Open a card for its description, files, comments with mentions, location and the social posts linked to it.',
    points: [
      'Photos, videos and attachments',
      'Comments and @mentions',
      'Covers to spot cards fast'
    ]
  },
  {
    id: 'schedule',
    tab: 'Schedule',
    title: 'See every deadline on one calendar',
    text: 'Due dates from all your boards on a single week, month or year view. Drag a card onto a day to schedule it.',
    points: [
      'Day, week, month and year views',
      'Unscheduled cards on the side',
      'Drag to set a due date'
    ]
  },
  {
    id: 'social',
    tab: 'Social posting',
    title: 'Plan posts and let them go out on time',
    text: 'Write once, pick Facebook, LinkedIn, Instagram and more, and schedule it. Fluely publishes at the minute you set.',
    points: [
      'Calendar, board and table views',
      'Ideas, drafts and reviews before posting',
      'Available on the Workspace plan'
    ]
  }
] as const;

/** Tabbed tour of the main screens, with real screenshots (public/landing/*.webp). */
export default function FeatureExplorer() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const feature = FEATURES[active];

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (active + step + FEATURES.length) % FEATURES.length;
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <div>
      <div className="flex justify-center">
        <div
          role="tablist"
          aria-label="Fluely features"
          onKeyDown={onKeyDown}
          className="inline-flex max-w-full flex-wrap justify-center gap-1 rounded-2xl border border-border bg-card/80 p-1.5 shadow-sm backdrop-blur"
        >
          {FEATURES.map((f, i) => (
            <button
              key={f.id}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`feature-tab-${f.id}`}
              aria-selected={i === active}
              aria-controls="feature-panel"
              tabIndex={i === active ? 0 : -1}
              onClick={() => setActive(i)}
              className={`rounded-xl px-4 py-2 text-sm font-medium transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                i === active
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/25'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {f.tab}
            </button>
          ))}
        </div>
      </div>

      <div
        id="feature-panel"
        role="tabpanel"
        aria-labelledby={`feature-tab-${feature.id}`}
        className="mt-10 grid items-center gap-10 lg:grid-cols-[340px_minmax(0,1fr)]"
      >
        {/* key restarts the entrance animation on every switch */}
        <div key={`text-${feature.id}`} className="stagger">
          <ScrollText
            as="h3"
            text={feature.title}
            className="text-2xl font-semibold tracking-tight sm:text-3xl"
          />
          <p className="mt-3 text-muted-foreground">{feature.text}</p>
          <ul className="mt-5 space-y-2 text-sm">
            {feature.points.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <Check size={16} className="mt-0.5 shrink-0 text-primary-text" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>
        <MacWindow title={`Fluely — ${feature.tab}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- small pre-sized WebP stills */}
          <img
            key={feature.id}
            src={`/landing/${feature.id}.webp`}
            alt={`Fluely ${feature.tab.toLowerCase()} screen`}
            width={1600}
            height={1000}
            className="animate-rise block h-auto w-full"
          />
        </MacWindow>
      </div>
      {/* Warm the other screenshots so switching tabs is instant. */}
      <div hidden>
        {FEATURES.filter((_, i) => i !== active).map((f) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={f.id} src={`/landing/${f.id}.webp`} alt="" />
        ))}
      </div>
    </div>
  );
}
