import { describe, expect, it } from 'vitest';
import { operationalDay, todaysPatrolPerformance } from './patrolPerformance';

const now = new Date('2026-12-08T20:00:00Z'); // 22:00 in Gaborone

describe('todaysPatrolPerformance', () => {
  it('counts each session once, with completed_late only as Late', () => {
    const rows = [
      { id: 'a', status: 'completed', scheduled_start: '2026-12-08T06:00:00Z' },
      { id: 'b', status: 'completed_late', scheduled_start: '2026-12-08T07:00:00Z' },
      { id: 'b', status: 'completed_late', scheduled_start: '2026-12-08T07:00:00Z' },
      { id: 'c', status: 'incomplete', scheduled_start: '2026-12-08T08:00:00Z' },
      { id: 'd', status: 'missed', scheduled_start: '2026-12-08T09:00:00Z' },
      { id: 'e', status: 'in_progress', scheduled_start: '2026-12-08T10:00:00Z' },
    ];
    const result = todaysPatrolPerformance(rows, now);
    expect(result.counts).toEqual({ completed: 1, late: 1, incomplete: 1, missed: 1 });
    expect(result.total).toBe(4);
  });

  it('uses the Africa/Gaborone day boundary', () => {
    // 22:30 UTC on Dec 7 is 00:30 on Dec 8 in Gaborone, so it is today.
    const rows = [
      { id: 'x', status: 'missed', scheduled_start: '2026-12-07T22:30:00Z' },
      { id: 'y', status: 'missed', scheduled_start: '2026-12-07T21:30:00Z' },
    ];
    expect(operationalDay('2026-12-07T22:30:00Z')).toBe('2026-12-08');
    expect(todaysPatrolPerformance(rows, now).counts.missed).toBe(1);
  });
});
