// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dateRangeBounds } from '../pages/Reports';

const openedAt = new Date('2026-12-09T06:12:00.000Z');

describe('Reports page date range', () => {
  it.each(['today', '7d', '30d'] as const)('keeps the %s range open to later activity on the current Botswana day', (range) => {
    const bounds = dateRangeBounds(range, openedAt);
    const laterThatDay = '2026-12-09T18:45:00.000Z';

    expect(bounds.to).toBe('2026-12-09T21:59:59.999Z');
    expect(laterThatDay >= bounds.from && laterThatDay <= bounds.to).toBe(true);
  });

  it('keeps yesterday as a closed historical range', () => {
    expect(dateRangeBounds('yesterday', openedAt)).toEqual({
      from: '2026-12-07T22:00:00.000Z',
      to: '2026-12-08T22:00:00.000Z',
      label: 'Yesterday',
    });
  });

  it.each([
    ['incidents', 'reports_incident_rows'],
    ['alerts', 'reports_sos_rows'],
    ['data_log_submissions', 'reports_datalog_submissions'],
  ])('refreshes %s through the company-scoped realtime channel', (table, queryKey) => {
    const source = readFileSync('src/pages/Reports.tsx', 'utf8');
    const start = source.indexOf(`table: "${table}"`);
    const end = source.indexOf('.on("postgres_changes"', start + 1);
    const handler = source.slice(start, end);

    expect(start).toBeGreaterThan(-1);
    expect(handler).toContain('filter: `company_id=eq.${companyId}`');
    expect(handler).toContain(`queryKey: ["${queryKey}", companyId]`);
  });
});
