'use client';

import {Suspense, useState} from 'react';
import Link from 'next/link';
import {Eye, EyeOff, UserPlus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {useRouter, useSearchParams} from 'next/navigation';
import {registerCustomer} from '@/lib/api/authApi';
import {getFriendlyErrorMessage} from '@/lib/api/getFriendlyErrorMessage';
import {withRedirect} from '@/lib/auth/redirects';
import {
  authErrorClass,
  authFooterClass,
  authInlineLinkClass,
  authInputClass,
  authLabelClass,
  authPasswordToggleClass,
  authPrimaryButtonClass,
  authSubtitleClass,
  authTitleClass,
} from '@/lib/auth/authStyles';

const PLANS = [
  {value: 'personal', label: 'Personal', hint: 'Boards and your schedule'},
  {value: 'workspace', label: 'Workspace', hint: 'Plus social media posting'}
] as const;

type Plan = (typeof PLANS)[number]['value'];

export default function SignUpPage() {
  // useSearchParams needs a Suspense boundary on a statically rendered page.
  return (
    <Suspense>
      <SignUpForm />
    </Suspense>
  );
}

function SignUpForm() {
  const searchParams = useSearchParams();
  // An emailed board invite pre-fills the invited address; the landing page passes the plan.
  const [plan, setPlan] = useState<Plan>(searchParams.get('plan') === 'personal' ? 'personal' : 'workspace');
  const [showPassword, setShowPassword] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please try again.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await registerCustomer({
        firstName,
        lastName,
        username,
        email,
        password,
        plan,
      });
      router.push(withRedirect(`/verify-email?email=${encodeURIComponent(email)}`));
    } catch (error) {
      setErrorMessage(
        getFriendlyErrorMessage(
          error,
          'Unable to create your account. Please try again.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

   return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h2 className={authTitleClass}>
          Create an account
        </h2>
        <p className={authSubtitleClass}>
          Plan your boards and social posts in one place.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className={authLabelClass}>Plan</legend>
          <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-2">
            {PLANS.map(option => {
              const selected = plan === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isSubmitting}
                  onClick={() => setPlan(option.value)}
                  className={`rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    selected ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-input bg-card hover:border-foreground/30'
                  }`}
                >
                  <span className="block text-[13px] font-medium text-foreground">{option.label}</span>
                  <span className="block text-[12px] text-muted-foreground">{option.hint}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[12px] text-muted-foreground">You can switch any time in Settings.</p>
        </fieldset>

        <div className="space-y-2">
          <Label className={authLabelClass} htmlFor="firstName">First Name</Label>
          <Input
            className={authInputClass}
            id="firstName"
            type="text"
            autoComplete="given-name"
            maxLength={50}
            placeholder="Juan"
            value={firstName}
            onChange={e => setFirstName(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

          <div className="space-y-2">
          <Label className={authLabelClass} htmlFor="lastName">Last Name</Label>
          <Input
            className={authInputClass}
            id="lastName"
            type="text"
            autoComplete="family-name"
            maxLength={50}
            placeholder="Dela Cruz"
            value={lastName}
            onChange={e => setLastName(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

         <div className="space-y-2">
          <Label className={authLabelClass} htmlFor="username">Username</Label>
          <Input
            className={authInputClass}
            id="username"
            type="text"
            autoComplete="username"
            spellCheck={false}
            placeholder="juandelacruz"
            value={username}
            onChange={e => setUsername(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="space-y-2">
          <Label className={authLabelClass} htmlFor="email">Email</Label>
          <Input
            id="email"
            className={authInputClass}
            type="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="you@example.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="space-y-2">
          <Label className={authLabelClass} htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              className={`${authInputClass} pr-12`}
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              aria-describedby="password-rules"
              placeholder="••••••••"
              value={password}
              onChange={e => setPassword(e.target.value)}
              disabled={isSubmitting}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              disabled={isSubmitting}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className={authPasswordToggleClass}
            >
              {showPassword ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
            </button>
          </div>
          <ul id="password-rules" className="space-y-1 text-xs">
            {[
              { label: 'At least 8 characters', ok: password.length >= 8 },
              { label: 'At least one uppercase letter', ok: /[A-Z]/.test(password) },
              { label: 'At least one lowercase letter', ok: /[a-z]/.test(password) },
              { label: 'At least one number', ok: /[0-9]/.test(password) },
              { label: 'At least one special character', ok: /[^A-Za-z0-9]/.test(password) },
            ].map((req) => (
              <li key={req.label} className={req.ok ? 'text-success-text' : 'text-text-muted'}>
                <span aria-hidden="true">{req.ok ? '✓' : '○'}</span> {req.label}
                <span className="sr-only">{req.ok ? ' (met)' : ' (not met)'}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <Label className={authLabelClass} htmlFor="confirmPassword">Confirm Password</Label>
          <Input
            className={authInputClass}
            id="confirmPassword"
            autoComplete="new-password"
            placeholder="••••••••"
            type="password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <Button
          type="submit"
          className={authPrimaryButtonClass}
          size="lg"
          disabled={isSubmitting}
        >
          <UserPlus className="size-[18px]" />
          {isSubmitting ? 'Creating account…' : 'Create Account'}
        </Button>

        {errorMessage && (
          <div role="alert" className={authErrorClass}>
            {errorMessage}
          </div>
        )}
      </form>

      <p className={authFooterClass}>
        Already have an account?{' '}
        <Link
          href="/sign-in"
          className={authInlineLinkClass}
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}