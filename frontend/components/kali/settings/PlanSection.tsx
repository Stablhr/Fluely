'use client'

import { Layers, User } from 'lucide-react'
import type { AccountPlan } from '@/lib/api/profileApi'
import { usePreferences } from './usePreferences'
import { SettingsCard } from './controls'

const OPTIONS: { value: AccountPlan; label: string; description: string; icon: typeof User }[] = [
  { value: 'personal', label: 'Personal', description: 'Boards, cards and your schedule. No social media posting.', icon: User },
  { value: 'workspace', label: 'Workspace', description: 'Everything in Personal, plus scheduling posts to social media.', icon: Layers },
]

export default function PlanSection() {
  const { preferences, update, isLoading } = usePreferences()
  const current = preferences.plan

  return (
    <div className="stagger grid max-w-[960px] grid-cols-1 gap-4">
      <SettingsCard
        title="Plan"
        description="Switch any time. Your posts and connected accounts are kept while you're on Personal; they come back when you switch to Workspace."
      >
        <div role="radiogroup" aria-label="Plan" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {OPTIONS.map(({ value, label, description, icon: Icon }) => {
            const selected = current === value
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={isLoading}
                onClick={() => !selected && update({ plan: value })}
                className={`flex items-start gap-3 rounded-card border p-3 text-left transition-[border-color,background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  selected
                    ? 'border-primary bg-primary-subtle ring-1 ring-primary'
                    : 'border-border bg-surface hover:border-border-strong'
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${
                    selected ? 'bg-primary text-primary-foreground' : 'bg-surface-alt text-text-secondary'
                  }`}
                >
                  <Icon size={15} />
                </span>
                <span>
                  <span className="block text-[13px] font-medium text-text-primary">{label}</span>
                  <span className="block text-[12px] text-text-muted">{description}</span>
                </span>
              </button>
            )
          })}
        </div>
      </SettingsCard>
    </div>
  )
}
