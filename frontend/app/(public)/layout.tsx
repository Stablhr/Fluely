import Link from 'next/link';
import {BrandLogo} from '@/components/brand/Logo';
import {BRAND} from '@/lib/brand';

const NAV = [
  {href: '/landing#features', label: 'Features'},
  {href: '/landing#screens', label: 'Screens'},
  {href: '/landing#plans', label: 'Plans'},
  {href: '/docs', label: 'Docs'}
];

export default function PublicLayout({children}: {children: React.ReactNode}) {
  return (
    <div className="min-h-screen bg-background">
      {/* Floating pill bar; pages can slide their backdrop under it with -mt-[4.5rem]. */}
      <header className="sticky top-0 z-50 px-4 pt-3">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between rounded-2xl border border-border/70 bg-card/75 pl-5 pr-2.5 shadow-lg shadow-primary/5 backdrop-blur-md">
          <Link href="/landing" aria-label={`${BRAND.name} home`}>
            <BrandLogo size={26} textClassName="text-[16px] text-foreground" />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-7 md:flex">
            {NAV.map(item => (
              <Link key={item.href} href={item.href} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/sign-in" className="px-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
              Sign in
            </Link>
            <Link
              href="/landing#plans"
              className="btn-sheen rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-md shadow-primary/25 ring-1 ring-inset ring-white/15 transition-colors hover:bg-primary-hover"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
