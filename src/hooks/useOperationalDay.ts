import { useEffect, useState } from 'react';
import { operationalDay } from '@/lib/patrolPerformance';
import { msUntilNextOperationalDay } from '@/lib/dashboardPeriod';

/** The current Botswana calendar day; changes at midnight without a reload, and re-checks when the tab wakes. */
export function useOperationalDay(): string {
  const [day, setDay] = useState(() => operationalDay(Date.now()));
  useEffect(() => {
    let timer = 0;
    const sync = () => {
      setDay(operationalDay(Date.now()));
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, msUntilNextOperationalDay(Date.now()) + 1000);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);
  return day;
}
