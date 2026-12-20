// Today's patrol performance counters for the dashboard panel above the Live Map.
// Each session is counted in exactly one bucket so totals never double-count.
export const OPERATIONAL_TIMEZONE = 'Africa/Gaborone';

export type PatrolPerformanceBucket = 'completed' | 'late' | 'incomplete' | 'missed';

export const PATROL_PERFORMANCE_BUCKETS: PatrolPerformanceBucket[] = ['completed', 'late', 'incomplete', 'missed'];

const LATE_STATUSES = new Set(['late', 'late_start', 'delayed', 'completed_late']);

export function patrolPerformanceBucket(status: string | null | undefined): PatrolPerformanceBucket | null {
  const value = String(status ?? '').toLowerCase();
  if (value === 'missed') return 'missed';
  if (value === 'incomplete') return 'incomplete';
  if (LATE_STATUSES.has(value)) return 'late';
  if (value === 'completed') return 'completed';
  return null; // scheduled / in progress sessions are not an outcome yet
}

/** Calendar day (YYYY-MM-DD) of an instant in the operational timezone. */
export function operationalDay(value: string | number | Date, timeZone = OPERATIONAL_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}

export type PatrolPerformanceRow = { id: string; status: string | null; scheduled_start: string | null };

function groupPerformance<T extends PatrolPerformanceRow>(rows: T[], inScope: (scheduledStart: string) => boolean) {
  const seen = new Set<string>();
  const groups: Record<PatrolPerformanceBucket, T[]> = { completed: [], late: [], incomplete: [], missed: [] };
  for (const row of rows) {
    if (!row?.id || seen.has(row.id) || !row.scheduled_start) continue;
    if (!inScope(row.scheduled_start)) continue;
    const bucket = patrolPerformanceBucket(row.status);
    if (!bucket) continue;
    seen.add(row.id);
    groups[bucket].push(row);
  }
  const counts = {
    completed: groups.completed.length,
    late: groups.late.length,
    incomplete: groups.incomplete.length,
    missed: groups.missed.length,
  };
  return { groups, counts, total: counts.completed + counts.late + counts.incomplete + counts.missed };
}

export function todaysPatrolPerformance<T extends PatrolPerformanceRow>(rows: T[], now: Date = new Date()) {
  const today = operationalDay(now);
  return groupPerformance(rows, (scheduledStart) => operationalDay(scheduledStart) === today);
}

/** The same one-bucket counters for sessions scheduled inside a period (fromMs inclusive, toMs exclusive). */
export function patrolPerformanceInRange<T extends PatrolPerformanceRow>(rows: T[], fromMs: number, toMs: number) {
  return groupPerformance(rows, (scheduledStart) => {
    const value = new Date(scheduledStart).getTime();
    return value >= fromMs && value < toMs;
  });
}
