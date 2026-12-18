import Link from 'next/link';
import {BRAND} from '@/lib/brand';
import Reveal from '@/components/landing/Reveal';
import ProductTour from '@/components/landing/ProductTour';
import FeatureExplorer from '@/components/landing/FeatureExplorer';
import ScrollText from '@/components/landing/ScrollText';
import {
  ArrowRight,
  Bell,
  Check,
  CalendarRange,
  Columns3,
  Images,
  Send,
  Users
} from 'lucide-react';

const FEATURES = [
  {
    icon: Columns3,
    title: 'Boards',
    description: 'Lists, cards, labels, due dates, and attachments for every project your team runs.'
  },
  {
    icon: CalendarRange,
    title: 'Schedule',
    description: 'See deadlines across every board on one weekly calendar and plan around them.'
  },
  {
    icon: Send,
    title: 'Social planner',
    description: 'Draft, review, and schedule posts for Instagram, Facebook, TikTok, and YouTube.'
  },
  {
    icon: Users,
    title: 'Collaboration',
    description: 'Invite teammates as editors or viewers, comment on cards, and mention people.'
  },
  {
    icon: Bell,
    title: 'Notifications',
    description: 'Stay on top of invitations, mentions, and changes without chasing updates.'
  },
  {
    icon: Images,
    title: 'Media library',
    description: 'Keep images and video with the cards and posts they belong to.'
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

const PREVIEW_LISTS = [
  {name: 'To do', cards: [{t: 'Q3 campaign brief', l: 'bg-violet-600'}, {t: 'Product photos', l: 'bg-orange-700'}]},
  {name: 'In progress', cards: [{t: 'Launch post copy', l: 'bg-primary'}, {t: 'Landing page review', l: 'bg-sky-700'}]},
  {name: 'Scheduled', cards: [{t: 'Instagram carousel', l: 'bg-rose-700'}]}
];

function ProductPreview() {
  return (
    <div
      aria-hidden
      className="mx-auto mt-16 max-w-5xl overflow-hidden rounded-xl text-left border border-border bg-card shadow-xl shadow-black/5"
    >
      <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-border" />
        <span className="h-2.5 w-2.5 rounded-full bg-border" />
        <span className="h-2.5 w-2.5 rounded-full bg-border" />
        <span className="ml-3 text-xs text-muted-foreground">Marketing · Board</span>
      </div>
      <div className="flex">
        <div className="hidden w-44 shrink-0 space-y-1 border-r border-border p-3 sm:block">
          {['Dashboard', 'Boards', 'Schedule', 'Social posting', 'Settings'].map((item, i) => (
            <div
              key={item}
              className={`rounded-md px-2.5 py-1.5 text-xs ${
                i === 1 ? 'bg-primary-subtle font-medium text-primary-text' : 'text-muted-foreground'
              }`}
            >
              {item}
            </div>
          ))}
        </div>
        <div className="grid flex-1 grid-cols-1 gap-3 bg-background p-4 sm:grid-cols-3">
          {PREVIEW_LISTS.map((list) => (
            <div key={list.name} className="rounded-lg bg-muted p-2.5">
              <p className="px-1 text-xs font-semibold text-foreground">{list.name}</p>
              <div className="mt-2 space-y-2">
                {list.cards.map((card) => (
                  <div key={card.t} className="rounded-md border border-border bg-card p-2.5 shadow-sm">
                    <span className={`block h-1 w-8 rounded-full ${card.l}`} />
                    <p className="mt-2 text-xs font-medium text-foreground">{card.t}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Hero */}
      <section className="relative overflow-hidden px-6 pt-24 pb-20 text-center sm:pt-28">
        {/* Hero backdrop: a fading grid, a cobalt glow, and a slow beam. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 text-foreground opacity-[0.06]"
          style={{
            backgroundImage:
              'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse at 50% 0%, black 25%, transparent 70%)'
          }}
        />
        <div
          aria-hidden
          className="animate-halo pointer-events-none absolute left-1/2 top-0 h-80 w-[640px] -translate-x-1/2 -translate-y-1/3 rounded-full bg-primary/25 blur-3xl"
        />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[560px] overflow-hidden">
          <div className="animate-beam absolute inset-x-0 h-1/2 bg-linear-to-b from-transparent via-primary/10 to-transparent" />
        </div>
        <div className="stagger relative mx-auto max-w-3xl">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-xs font-medium text-primary-text backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Projects and content in one workspace
          </p>
          <ScrollText
            as="h1"
            text={'Plan the work.\nSchedule the content.'}
            className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl md:text-6xl"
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
              className="btn-sheen inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover"
            >
              Create free account
              <ArrowRight size={16} />
            </Link>
            <Link
              href="/sign-in"
              className="rounded-md border border-border bg-card px-5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Sign in
            </Link>
          </div>
        </div>
        <div className="animate-rise relative" style={{animationDelay: '320ms'}}>
          <ProductPreview />
        </div>
      </section>

      {/* Tour: a recording of the real app */}
      <section id="tour" className="scroll-mt-16 border-t border-border px-6 py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <ScrollText as="p" text="See it in action" className="text-sm font-medium text-primary-text" />
            <ScrollText
              as="h2"
              delay={120}
              text={`A minute in ${BRAND.name}.`}
              className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl"
            />
            <ScrollText
              as="p"
              delay={350}
              text="From the morning dashboard to a post scheduled for Facebook and LinkedIn, without leaving one app."
              className="mt-4 text-lg text-muted-foreground"
            />
          </div>
          <div className="mt-12">
            <ProductTour />
          </div>
        </div>
      </section>

      {/* Explore: one screen at a time */}
      <section className="border-t border-border px-6 py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <ScrollText as="h2" text="Explore the screens." className="text-4xl font-semibold tracking-tight sm:text-5xl" />
            <ScrollText
              as="p"
              delay={250}
              text={`Pick a part of ${BRAND.name} to see how it works.`}
              className="mt-4 text-lg text-muted-foreground"
            />
          </div>
          <FeatureExplorer />
        </div>
      </section>

      {/* Features */}
      <section className="border-t border-border bg-card px-6 py-24">
        <Reveal className="mx-auto max-w-6xl">
          <div className="max-w-2xl">
            <ScrollText
              as="h2"
              text="Everything your team plans, in one place"
              className="text-3xl font-semibold tracking-tight"
            />
            <ScrollText
              as="p"
              delay={300}
              text="Replace the spreadsheet, the task app, and the content calendar with one tool."
              className="mt-3 text-muted-foreground"
            />
          </div>
          <div className="stagger mt-14 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({icon: Icon, title, description}) => (
              <div key={title}>
                <span className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background text-primary-text">
                  <Icon size={18} />
                </span>
                <h3 className="mt-4 text-base font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* Plans */}
      <section id="plans" className="scroll-mt-16 border-t border-border px-6 py-24">
        <Reveal className="mx-auto max-w-4xl">
          <div className="text-center">
            <ScrollText
              as="h2"
              text={`Choose how you'll use ${BRAND.name}`}
              className="text-3xl font-semibold tracking-tight"
            />
            <ScrollText
              as="p"
              delay={300}
              text="Both are free. You can switch any time in Settings."
              className="mt-4 text-muted-foreground"
            />
          </div>
          <div className="stagger mt-12 grid gap-4 sm:grid-cols-2">
            {PLANS.map(plan => (
              <div key={plan.value} className="flex flex-col rounded-xl border border-border bg-card p-6">
                <h3 className="text-lg font-semibold">{plan.name}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
                <ul className="mt-5 flex-1 space-y-2 text-sm">
                  {plan.features.map(feature => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check size={16} className="mt-0.5 shrink-0 text-primary-text" aria-hidden />
                      {feature}
                    </li>
                  ))}
                </ul>
                <Link
                  href={`/sign-up?plan=${plan.value}`}
                  className={`mt-6 rounded-md px-5 py-2.5 text-center text-sm font-medium transition-colors ${
                    plan.value === 'workspace'
                      ? 'btn-sheen bg-primary text-primary-foreground hover:bg-primary-hover'
                      : 'border border-border bg-background text-foreground hover:bg-muted'
                  }`}
                >
                  Start with {plan.name}
                </Link>
              </div>
            ))}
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
