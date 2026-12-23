'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { syncVisitorAnalytics } from '@/app/lib/analytics/visitor-analytics.js';

export function VisitorAnalytics() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? '';

  useEffect(() => {
    syncVisitorAnalytics().catch(() => {});
  }, [pathname, search]);

  return null;
}
