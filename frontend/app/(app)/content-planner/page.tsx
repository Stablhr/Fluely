'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import ContentPlanner from '@/components/kali/content-planner/ContentPlanner'
import { useIsPersonal } from '@/components/kali/settings/usePreferences'

export default function ContentPlannerPage() {
  const isPersonal = useIsPersonal()
  const router = useRouter()
  // Personal accounts have no Social Posting; an old link or bookmark goes to the dashboard.
  useEffect(() => {
    if (isPersonal) router.replace('/')
  }, [isPersonal, router])
  return isPersonal ? null : <ContentPlanner />
}
