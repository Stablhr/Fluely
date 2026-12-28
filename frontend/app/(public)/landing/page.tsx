import Link from 'next/link';
import type {ReactNode} from 'react';
import {BRAND} from '@/lib/brand';
import {WORKSPACE_PEOPLE, WORKSPACE_PRICE} from '@/lib/plans';
import Reveal from '@/components/landing/Reveal';
import FeatureExplorer from '@/components/landing/FeatureExplorer';
import ScrollScenes from '@/components/landing/ScrollScenes';
import ScrollText from '@/components/landing/ScrollText';
import Clouds from '@/components/landing/Clouds';
import HeroField from '@/components/landing/HeroField';
import PlatformIcon from '@/components/kali/social/PlatformIcon';
import {
  ArrowRight,
  AtSign,
  Bell,
  CalendarClock,
  CalendarRange,
  Check,
  Columns3,
  FileCheck2,
  GripVertical,
  Images,
  LayoutGrid,
  MonitorSmartphone,
  Send,
  Share2,
  Tags,
  Users,
  type LucideIcon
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
    name: 'Free',
    price: '$0',
    per: 'forever',
    description: 'For planning your own projects.',
    features: ['Boards, lists and cards', 'Weekly schedule of due dates', 'For personal use only']
  },
  {
    value: 'workspace',
    name: 'Workspace',
    price: WORKSPACE_PRICE,
    per: 'per person / month',
    description: 'For teams that also run social media.',
    features: ['Everything in Free', `Invite your team, up to ${WORKSPACE_PEOPLE} people`, 'Schedule posts to Facebook, LinkedIn and more', 'Connected social accounts']
  }
] as const;

/** Section label pill: a small icon and a word. */
function Eyebrow({icon: Icon, children}: {icon: LucideIcon; children: ReactNode}) {
  return (
    <p className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
      <Icon size={13} className="text-primary-text" aria-hidden />
      {children}
    </p>
  );
}

/** A real board card, captured from the app (public/landing/parts). */
function CardShot({src, title, className = ''}: {src: string; title: string; className?: string}) {
  return (
    <div
      className={`overflow-hidden rounded-xl border border-border bg-card shadow-lg shadow-primary/10 ring-1 ring-black/[0.03] transition-transform duration-300 hover:-translate-y-1 ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP crop */}
      <img src={src} alt={`Board card: ${title}`} width={508} height={224} loading="lazy" className="block h-auto w-full" />
    </div>
  );
}

/** Real cards from the Q3 Product Launch board, scattered like they float. */
function BoardCollage() {
  return (
    <div data-scene="cards" className="relative grid grid-cols-2 gap-4 sm:gap-5">
      <div data-scene="cards-left" className="space-y-4 sm:space-y-5">
        <CardShot src="/landing/parts/card-copy.webp" title="Landing page copy" />
        <CardShot src="/landing/parts/card-carousel.webp" title="Instagram carousel design" className="rotate-[-1.5deg]" />
        <CardShot src="/landing/parts/card-analytics.webp" title="Set up analytics, done" />
      </div>
      <div data-scene="cards-right" className="space-y-4 pt-12 sm:space-y-5">
        <CardShot src="/landing/parts/card-announce.webp" title="Write launch announcement" className="rotate-[1.5deg]" />
        <CardShot src="/landing/parts/card-teaser.webp" title="Teaser video edit" />
      </div>
    </div>
  );
}

/** The real Edit post panel of a scheduled post. */
function PostPanelShot() {
  return (
    <div data-scene="post" className="relative mx-auto w-full max-w-md">
      <div data-scene="post-panel" className="overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-primary/15 ring-1 ring-black/[0.03]">
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP crop */}
        <img
          src="/landing/parts/post-panel.webp"
          alt="The Edit post panel: a post scheduled for Facebook and LinkedIn, waiting for its time"
          width={880}
          height={1120}
          loading="lazy"
          className="block h-auto w-full"
        />
      </div>
    </div>
  );
}

/** Two-by-two list of small features with hairline dividers, as in the panels. */
function MiniFeatures({items}: {items: {icon: LucideIcon; title: string; text: string}[]}) {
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
      <ScrollScenes />
      {/* Hero: slides under the floating nav so its sky shows behind it. */}
      <section data-scene="hero" className="relative -mt-[4.25rem] overflow-hidden px-6 pt-36 pb-10 text-center sm:pt-40">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-b from-primary/15 via-primary/[0.06] to-background" />
        <HeroField />
        <div data-scene="hero-copy" className="stagger relative mx-auto max-w-4xl">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-card/80 py-1 pl-1 pr-3 text-xs font-medium text-foreground shadow-sm backdrop-blur">
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary-text">
              New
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
            data-scene="hero-shot"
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
            <PostPanelShot />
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
      <section id="screens" data-scene="screens" className="scroll-mt-24 px-4 py-20 sm:px-6">
        <div data-scene="screens-panel" className="relative mx-auto max-w-6xl overflow-hidden rounded-[28px] border border-border/60 bg-linear-to-b from-primary/[0.07] to-card px-6 py-14 sm:px-12">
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
            <Eyebrow icon={Tags}>Plans</Eyebrow>
            <ScrollText
              as="h2"
              text={`Choose how you'll use ${BRAND.name}`}
              className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl"
            />
            <ScrollText
              as="p"
              delay={300}
              text="Workspace is free during early access. You can switch any time in Settings."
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
                    {plan.price}
                    <span className="ml-2 text-sm font-normal tracking-normal text-muted-foreground">{plan.per}</span>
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
