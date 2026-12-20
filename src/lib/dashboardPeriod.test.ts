import { describe, expect, it } from 'vitest';
import { msUntilNextOperationalDay, resolveDashboardPeriod, withCarriedOver, withinPeriod } from './dashboardPeriod';
import { patrolPerformanceInRange } from './patrolPerformance';

// 20 Dec 2026 08:54 in Botswana (UTC+2).
const now = Date.parse('2026-12-20T06:54:00Z');
const iso = (period: { fromIso: string; toIso: string }) => [period.fromIso, period.toIso];

describe('dashboard periods in Botswana time', () => {
  it('defaults to today, midnight to midnight in Africa/Gaborone', () => {
    expect(iso(resolveDashboardPeriod(null, now))).toEqual(['2026-12-19T22:00:00.000Z', '2026-12-20T22:00:00.000Z']);
    expect(resolveDashboardPeriod('nonsense', now).key).toBe('today');
  });
  it('resolves yesterday, the last 7 days and this month', () => {
    expect(iso(resolveDashboardPeriod('yesterday', now))).toEqual(['2026-12-18T22:00:00.000Z', '2026-12-19T22:00:00.000Z']);
    expect(iso(resolveDashboardPeriod('last7', now))).toEqual(['2026-12-13T22:00:00.000Z', '2026-12-20T22:00:00.000Z']);
    expect(iso(resolveDashboardPeriod('month', now))).toEqual(['2026-11-30T22:00:00.000Z', '2026-12-31T22:00:00.000Z']);
  });
  it('reads a custom date and time range as Botswana time and includes the end minute', () => {
    const period = resolveDashboardPeriod('custom', now, { from: '2026-12-18T08:00', to: '2026-12-19T17:30' });
    expect(iso(period)).toEqual(['2026-12-18T06:00:00.000Z', '2026-12-19T15:31:00.000Z']);
    expect(period.label).toBe('18 Dec 08:00 – 19 Dec 17:30');
  });
  it('falls back to today when the custom range is missing or reversed', () => {
    expect(resolveDashboardPeriod('custom', now, { from: '2026-12-19T17:30', to: '2026-12-18T08:00' }).key).toBe('today');
    expect(resolveDashboardPeriod('custom', now, { from: '2026-12-18T08:00' }).key).toBe('today');
  });
});

describe('automatic daily reset', () => {
  it('starts a new day at midnight Botswana time without a reload', () => {
    const lateEvening = Date.parse('2026-12-20T21:59:30Z'); // 23:59:30 in Botswana
    expect(msUntilNextOperationalDay(lateEvening)).toBe(30_000);
    const beforeMidnight = resolveDashboardPeriod('today', lateEvening);
    const afterMidnight = resolveDashboardPeriod('today', lateEvening + 31_000);
    const scan = '2026-12-20T21:00:00Z'; // 23:00 on the 20th
    expect(withinPeriod(scan, beforeMidnight)).toBe(true);
    expect(withinPeriod(scan, afterMidnight)).toBe(false);
  });
  it('keeps unresolved items of any date after the daily counts reset, without duplicates', () => {
    const todays = [{ id: 'photo-today' }];
    const unresolved = [{ id: 'photo-today' }, { id: 'photo-last-month' }];
    expect(withCarriedOver(todays, unresolved).map((row) => row.id)).toEqual(['photo-today', 'photo-last-month']);
    expect(withCarriedOver([], unresolved)).toHaveLength(2);
  });
});

describe('patrol performance for the selected period', () => {
  it('counts each session once, only inside the selected period', () => {
    const rows = [
      { id: 'a', status: 'completed', scheduled_start: '2026-12-19T06:00:00Z' },
      { id: 'b', status: 'missed', scheduled_start: '2026-12-19T20:00:00Z' },
      { id: 'c', status: 'completed_late', scheduled_start: '2026-12-20T05:00:00Z' },
      { id: 'c', status: 'completed_late', scheduled_start: '2026-12-20T05:00:00Z' },
    ];
    const yesterday = resolveDashboardPeriod('yesterday', now);
    expect(patrolPerformanceInRange(rows, yesterday.fromMs, yesterday.toMs).counts).toEqual({ completed: 1, late: 0, incomplete: 0, missed: 1 });
    const week = resolveDashboardPeriod('last7', now);
    expect(patrolPerformanceInRange(rows, week.fromMs, week.toMs).total).toBe(3);
  });
});
