import Link from 'next/link';
import type {ReactNode} from 'react';
import {BRAND} from '@/lib/brand';
import Reveal from '@/components/landing/Reveal';
import FeatureExplorer from '@/components/landing/FeatureExplorer';
import ScrollText from '@/components/landing/ScrollText';
import Clouds from '@/components/landing/Clouds';
import PlatformIcon from '@/components/kali/social/PlatformIcon';
import {
  ArrowRight,
  AtSign,
  Bell,
  CalendarClock,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  Columns3,
  FileCheck2,
  GripVertical,
  Images,
  LayoutGrid,
  MessageSquare,
  MonitorSmartphone,
  Paperclip,
  Search,
  Send,
  Share2,
  Sparkles,
  Tags,
  Users
} from 'lucide-react';

const MORE_FEATURES = [
  {
    icon: CalendarRange,
    title: 'Schedule',
    description: 'Deadlines from every board on one day, week, month or year view.'
  },
  {
    icon: Users,
    title: 'Collaboration',
    description: 'Invite teammates as editors or viewers, comment on cards and mention people.'
  },
  {
    icon: Bell,
    title: 'Notifications',
    description: 'Invitations, mentions and changes come to you, in the app and by email.'
  },
  {
    icon: Images,
    title: 'Media library',
    description: 'Images and video live with the cards and posts they belong to.'
  }
];

const PLANS = [
  {
    value: 'personal',
    name: 'Personal',
    description: 'For planning your own projects.',
    features: ['Boards, lists and cards', 'Weekly schedule of due dates', 'Share boards by invite']
  },
  {
    value: 'workspace',
    name: 'Workspace',
    description: 'For teams that also run social media.',
    features: ['Everything in Personal', 'Schedule posts to Facebook, LinkedIn and more', 'Connected social accounts']
  }
] as const;

const LABEL_STYLES = {
  Marketing: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  Design: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
  Social: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  Urgent: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  Web: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
} as const;

const PEOPLE = {
  BS: 'bg-primary text-primary-foreground',
  MR: 'bg-rose-600 text-white'
} as const;

/** Section label pill, like "✦ Features". */
function Eyebrow({icon: Icon, children}: {icon: typeof Sparkles; children: ReactNode}) {
  return (
    <p className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
      <Icon size={13} className="text-primary-text" aria-hidden />
      {children}
    </p>
  );
}

function Avatars({people}: {people: (keyof typeof PEOPLE)[]}) {
  return (
    <span className="flex -space-x-1.5">
      {people.map(p => (
        <span key={p} className={`flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-semibold ring-2 ring-card ${PEOPLE[p]}`}>
          {p}
        </span>
      ))}
    </span>
  );
}

/** A board card drawn in HTML for the feature panel. */
function MockCard({
  title,
  text,
  labels,
  people,
  meta,
  done,
  image,
  className = ''
}: {
  title: string;
  text?: string;
  labels: (keyof typeof LABEL_STYLES)[];
  people: (keyof typeof PEOPLE)[];
  meta: {comments?: number; files?: number; due?: string};
  done?: boolean;
  image?: string;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-border bg-card p-4 shadow-lg shadow-primary/5 transition-transform duration-300 hover:-translate-y-1 ${className}`}
    >
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {text && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{text}</p>}
      {image && (
        // eslint-disable-next-line @next/next/no-img-element -- decorative crop of a pre-sized still
        <img src={image} alt="" width={1600} height={1000} loading="lazy" className="mt-3 h-24 w-full rounded-lg border border-border object-cover object-left-top" />
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="flex flex-wrap gap-1">
          {labels.map(l => (
            <span key={l} className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${LABEL_STYLES[l]}`}>
              {l}
            </span>
          ))}
        </span>
        <Avatars people={people} />
      </div>
      <div className="mt-3 flex items-center gap-3 border-t border-border pt-2.5 text-[11px] text-muted-foreground">
        {meta.comments !== undefined && (
          <span className="flex items-center gap-1">
            <MessageSquare size={12} aria-hidden /> {meta.comments}
          </span>
        )}
        {meta.files !== undefined && (
          <span className="flex items-center gap-1">
            <Paperclip size={12} aria-hidden /> {meta.files}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          {done ? (
            <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 size={12} aria-hidden /> Done
            </span>
          ) : (
            <>
              <CalendarClock size={12} aria-hidden /> {meta.due}
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function BoardCollage() {
  return (
    <div aria-hidden className="relative grid grid-cols-2 gap-4 sm:gap-5">
      <div className="space-y-4 sm:space-y-5">
        <MockCard
          title="Launch post copy"
          text="Final copy for Facebook and LinkedIn, ready for review."
          labels={['Marketing', 'Urgent']}
          people={['MR']}
          meta={{comments: 6, files: 2, due: 'Dec 19'}}
        />
        <MockCard
          title="Instagram carousel design"
          labels={['Design', 'Social']}
          people={['BS', 'MR']}
          meta={{comments: 3, due: 'Dec 20'}}
          className="rotate-[-1.5deg]"
        />
        <MockCard title="Set up analytics" labels={['Web']} people={['MR']} meta={{comments: 12}} done />
      </div>
      <div className="space-y-4 pt-10 sm:space-y-5">
        <MockCard
          title="Website redesign"
          labels={['Web', 'Design']}
          people={['BS', 'MR']}
          meta={{comments: 5, files: 1, due: 'Dec 22'}}
          image="/landing/dashboard.webp"
        />
        <MockCard
          title="Teaser video edit"
          text="Cut a 15 second teaser for launch day."
          labels={['Social']}
          people={['BS']}
          meta={{comments: 10, files: 2, due: 'Dec 22'}}
          className="rotate-[1.5deg]"
        />
      </div>
    </div>
  );
}

const CHANNEL_ROWS = [
  {platform: 'facebook', name: 'Facebook page', status: 'Scheduled · Fri 10:00', chip: 'bg-blue-600', on: true},
  {platform: 'linkedin', name: 'LinkedIn page', status: 'Waiting for its time', chip: 'bg-sky-700', on: true},
  {platform: 'tiktok', name: 'TikTok', status: 'Coming soon', chip: 'bg-neutral-900 dark:bg-neutral-700', on: false},
  {platform: 'youtube', name: 'YouTube', status: 'Coming soon', chip: 'bg-red-600', on: false}
] as const;

function PostToMock() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-md space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 shadow-lg shadow-primary/5">
        <Send size={16} className="text-muted-foreground" />
        <span className="text-sm font-medium text-foreground">Launch day is here</span>
        <span className="ml-auto rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary-text">Scheduled</span>
        <ChevronDown size={16} className="text-muted-foreground" />
      </div>
      <div className="rounded-2xl border border-border bg-card p-4 shadow-xl shadow-primary/10">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Post to</p>
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
          <Search size={14} />
          Search channels
          <span className="ml-auto rounded border border-border bg-card px-1.5 text-[10px] font-medium">⌘ K</span>
        </div>
        <ul className="mt-2 divide-y divide-border">
          {CHANNEL_ROWS.map(row => (
            <li key={row.platform} className={`flex items-center gap-3 py-3 ${row.on ? '' : 'opacity-55'}`}>
              <span className={`flex h-8 w-8 items-center justify-center rounded-full text-white ${row.chip}`}>
                <PlatformIcon platform={row.platform} size={15} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{row.name}</span>
                <span className="block text-[11px] text-muted-foreground">{row.status}</span>
              </span>
              <span
                className={`ml-auto flex h-5 w-5 items-center justify-center rounded-md border ${
                  row.on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'
                }`}
              >
                {row.on && <Check size={13} strokeWidth={3} />}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center justify-between rounded-xl bg-muted px-3 py-2.5 text-xs">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <CalendarClock size={14} /> Fri, Dec 19 · 10:00 AM
          </span>
          <span className="rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground">Update schedule</span>
        </div>
      </div>
    </div>
  );
}

/** Two-by-two list of small features with hairline dividers, as in the panels. */
function MiniFeatures({items}: {items: {icon: typeof Sparkles; title: string; text: string}[]}) {
  return (
    <div className="mt-8 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
      {items.map(({icon: Icon, title, text}, i) => (
        <div key={title} className={`py-4 ${i < 2 ? 'sm:border-b sm:border-border/70' : ''} ${i % 2 === 0 ? 'sm:border-r sm:border-border/70 sm:pr-6' : ''}`}>
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Icon size={16} className="text-primary-text" aria-hidden />
            {title}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        </div>
      ))}
    </div>
  );
}

function PanelCta() {
  return (
    <Link
      href="#plans"
      className="btn-sheen mt-8 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-lg shadow-primary/25 ring-1 ring-inset ring-white/15 transition-colors hover:bg-primary-hover"
    >
      Get started
      <ArrowRight size={16} />
    </Link>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Hero: slides under the floating nav so its sky shows behind it. */}
      <section className="relative -mt-[4.25rem] overflow-hidden px-6 pt-36 pb-10 text-center sm:pt-40">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-b from-primary/15 via-primary/[0.06] to-background" />
        <Clouds />
        <div
          aria-hidden
          className="animate-halo pointer-events-none absolute left-1/2 top-24 h-72 w-[720px] -translate-x-1/2 rounded-full bg-primary/20 blur-3xl"
        />
        <div className="stagger relative mx-auto max-w-4xl">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-card/80 py-1 pl-1 pr-3 text-xs font-medium text-foreground shadow-sm backdrop-blur">
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-primary-text">
              <Sparkles size={12} aria-hidden /> New
            </span>
            Schedule posts to Facebook and LinkedIn
          </p>
          <ScrollText
            as="h1"
            text={'Plan the work.\nSchedule the content.'}
            className="text-gradient mt-6 text-5xl font-semibold tracking-tight sm:text-6xl md:text-7xl"
          />
          <ScrollText
            as="p"
            delay={250}
            text={`${BRAND.name} brings your team's boards, deadlines, and social calendar together, so nothing ships late and nothing posts by surprise.`}
            className="mx-auto mt-6 max-w-xl text-lg text-muted-foreground"
          />
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Link
              href="#plans"
              className="btn-sheen inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-lg shadow-primary/25 ring-1 ring-inset ring-white/15 transition-colors hover:bg-primary-hover"
            >
              Create free account
              <ArrowRight size={16} />
            </Link>
            <Link
              href="/sign-in"
              className="rounded-xl border border-border bg-card px-6 py-3 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted"
            >
              Sign in
            </Link>
          </div>
        </div>

        {/* The real app, fading out at the bottom like it continues below the fold. */}
        <div className="animate-rise relative mx-auto mt-16 max-w-5xl" style={{animationDelay: '320ms'}}>
          <div
            className="rounded-2xl border border-border/80 bg-card/70 p-2 shadow-2xl shadow-primary/15 backdrop-blur"
            style={{maskImage: 'linear-gradient(to bottom, black 55%, transparent 98%)'}}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP still */}
            <img
              src="/landing/boards.webp"
              alt="A Fluely board with To do, In progress, Review and Done lists"
              width={1600}
              height={1000}
              fetchPriority="high"
              className="block h-auto w-full rounded-xl"
            />
          </div>
        </div>
      </section>

      {/* Channels strip */}
      <section aria-label="Channels" className="px-6 pb-16">
        <p className="text-center text-sm text-muted-foreground">Plan once, post where your audience is</p>
        <ul className="mx-auto mt-6 flex max-w-4xl flex-wrap items-center justify-center gap-x-12 gap-y-4 text-muted-foreground">
          {(['facebook', 'linkedin', 'tiktok', 'youtube'] as const).map(p => (
            <li key={p} className="flex items-center gap-2 text-lg font-semibold capitalize opacity-70 grayscale transition hover:opacity-100">
              <PlatformIcon platform={p} size={22} />
              {p === 'linkedin' ? 'LinkedIn' : p === 'tiktok' ? 'TikTok' : p === 'youtube' ? 'YouTube' : 'Facebook'}
              {(p === 'tiktok' || p === 'youtube') && (
                <span className="rounded-full border border-border px-1.5 py-0.5 text-[10px] font-medium normal-case">Soon</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Feature panels */}
      <section id="features" className="scroll-mt-24 space-y-6 px-4 pb-6 sm:px-6">
        <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-[28px] border border-border/60 bg-linear-to-br from-primary/10 via-card to-violet-500/10 px-6 py-12 sm:px-12 sm:py-16">
          <Clouds />
          <div className="relative grid items-center gap-12 lg:grid-cols-2">
            <div>
              <Eyebrow icon={Columns3}>Boards</Eyebrow>
              <ScrollText
                as="h2"
                text="Boards that keep your work moving"
                className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl"
              />
              <p className="mt-4 max-w-md text-muted-foreground">
                Lists and cards for every project. Drag a card to the next stage and everyone on the board sees it right away.
              </p>
              <MiniFeatures
                items={[
                  {icon: GripVertical, title: 'Drag and drop', text: 'Move cards between lists.'},
                  {icon: Tags, title: 'Labels and dates', text: 'Sort work at a glance.'},
                  {icon: Share2, title: 'Share boards', text: 'Invite editors or viewers.'},
                  {icon: AtSign, title: 'Comments', text: 'Talk it through and @mention.'}
                ]}
              />
              <PanelCta />
            </div>
            <BoardCollage />
          </div>
        </Reveal>

        <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-[28px] border border-border/60 bg-linear-to-br from-sky-500/10 via-card to-primary/10 px-6 py-12 sm:px-12 sm:py-16">
          <Clouds />
          <div className="relative grid items-center gap-12 lg:grid-cols-2">
            <div>
              <Eyebrow icon={Send}>Social posting</Eyebrow>
              <ScrollText
                as="h2"
                text="Posts that go out on time, every time"
                className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl"
              />
              <p className="mt-4 max-w-md text-muted-foreground">
                Write once, pick your channels and a time. {BRAND.name} publishes at the minute you set and tells you how it went.
              </p>
              <MiniFeatures
                items={[
                  {icon: LayoutGrid, title: 'Three views', text: 'Calendar, board and table.'},
                  {icon: FileCheck2, title: 'Drafts and reviews', text: 'Approve before it posts.'},
                  {icon: CalendarClock, title: 'On the minute', text: 'Scheduled, then published.'},
                  {icon: MonitorSmartphone, title: 'Linked to cards', text: 'Posts sit with their task.'}
                ]}
              />
              <PanelCta />
            </div>
            <PostToMock />
          </div>
        </Reveal>

        <Reveal className="mx-auto grid max-w-6xl gap-4 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          {MORE_FEATURES.map(({icon: Icon, title, description}) => (
            <div
              key={title}
              className="rounded-2xl border border-border bg-card p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:shadow-primary/10"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary-text">
                <Icon size={18} aria-hidden />
              </span>
              <h3 className="mt-4 text-base font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
            </div>
          ))}
        </Reveal>
      </section>

      {/* Explore: one screen at a time */}
      <section id="screens" className="scroll-mt-24 px-4 py-20 sm:px-6">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[28px] border border-border/60 bg-linear-to-b from-primary/[0.07] to-card px-6 py-14 sm:px-12">
          <Clouds />
          <div className="relative">
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <Eyebrow icon={MonitorSmartphone}>Screens</Eyebrow>
              <ScrollText as="h2" text="Explore the screens." className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl" />
              <ScrollText
                as="p"
                delay={250}
                text={`Pick a part of ${BRAND.name} to see how it works.`}
                className="mt-4 text-lg text-muted-foreground"
              />
            </div>
            <FeatureExplorer />
          </div>
        </div>
      </section>

      {/* Plans */}
      <section id="plans" className="scroll-mt-24 px-6 pb-24">
        <Reveal className="mx-auto max-w-4xl">
          <div className="text-center">
            <Eyebrow icon={Sparkles}>Plans</Eyebrow>
            <ScrollText
              as="h2"
              text={`Choose how you'll use ${BRAND.name}`}
              className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl"
            />
            <ScrollText
              as="p"
              delay={300}
              text="Both are free. You can switch any time in Settings."
              className="mt-4 text-muted-foreground"
            />
          </div>
          <div className="stagger mt-12 grid gap-5 sm:grid-cols-2">
            {PLANS.map(plan => {
              const team = plan.value === 'workspace';
              return (
                <div
                  key={plan.value}
                  className={`relative flex flex-col rounded-3xl border p-7 transition-transform duration-300 hover:-translate-y-1 ${
                    team
                      ? 'border-primary/30 bg-linear-to-b from-primary/10 to-card shadow-xl shadow-primary/10'
                      : 'border-border bg-card'
                  }`}
                >
                  {team && (
                    <span className="absolute right-6 top-6 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground">
                      For teams
                    </span>
                  )}
                  <h3 className="text-xl font-semibold">{plan.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
                  <p className="mt-5 text-4xl font-semibold tracking-tight">
                    Free
                  </p>
                  <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                    {plan.features.map(feature => (
                      <li key={feature} className="flex items-start gap-2">
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-text">
                          <Check size={11} strokeWidth={3} aria-hidden />
                        </span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={`/sign-up?plan=${plan.value}`}
                    className={`mt-7 rounded-xl px-5 py-3 text-center text-sm font-medium transition-colors ${
                      team
                        ? 'btn-sheen bg-primary text-primary-foreground shadow-lg shadow-primary/25 ring-1 ring-inset ring-white/15 hover:bg-primary-hover'
                        : 'border border-border bg-background text-foreground hover:bg-muted'
                    }`}
                  >
                    Start with {plan.name}
                  </Link>
                </div>
              );
            })}
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="border-t border-border px-6 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 sm:flex-row">
          <p className="text-sm text-muted-foreground">© {new Date().getFullYear()} {BRAND.name}</p>
          <div className="flex gap-6">
            <Link href="/privacy" className="text-sm text-muted-foreground hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="text-sm text-muted-foreground hover:text-foreground">
              Terms
            </Link>
            <Link href="/docs" className="text-sm text-muted-foreground hover:text-foreground">
              Developer docs
            </Link>
            <Link href="/sign-in" className="text-sm text-muted-foreground hover:text-foreground">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
