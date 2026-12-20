// Dashboard reporting periods. Every boundary is a Botswana (Africa/Gaborone) wall-clock time.
// Botswana has no daylight saving, so the operational day is a fixed UTC+2 offset.
const OFFSET_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export type DashboardPeriodKey = 'today' | 'yesterday' | 'last7' | 'month' | 'custom';
export const DASHBOARD_PERIOD_OPTIONS: Array<{ key: DashboardPeriodKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last7', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'custom', label: 'Custom range' },
];

/** A half-open period: an event belongs to it when fromMs <= time < toMs. */
export type DashboardPeriod = { key: DashboardPeriodKey; label: string; fromMs: number; toMs: number; fromIso: string; toIso: string };

/** Midnight (Botswana time) of the day that contains this instant. */
export function operationalDayStart(nowMs: number): number {
  return Math.floor((nowMs + OFFSET_MS) / DAY_MS) * DAY_MS - OFFSET_MS;
}

export function msUntilNextOperationalDay(nowMs: number): number {
  return operationalDayStart(nowMs) + DAY_MS - nowMs;
}

/** Reads a `YYYY-MM-DDTHH:mm` value as Botswana wall-clock time. */
export function parseOperationalDateTime(value?: string | null): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const [, y, m, d, h, min] = match.map(Number);
  const ms = Date.UTC(y, m - 1, d, h, min) - OFFSET_MS;
  return Number.isFinite(ms) && formatOperationalInput(ms) === value ? ms : null;
}

/** The `YYYY-MM-DDTHH:mm` Botswana wall-clock value of an instant, for date-time inputs. */
export function formatOperationalInput(ms: number): string {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 16);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortLabel(ms: number): string {
  const wall = new Date(ms + OFFSET_MS);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(wall.getUTCDate())} ${MONTHS[wall.getUTCMonth()]} ${two(wall.getUTCHours())}:${two(wall.getUTCMinutes())}`;
}

function build(key: DashboardPeriodKey, label: string, fromMs: number, toMs: number): DashboardPeriod {
  return { key, label, fromMs, toMs, fromIso: new Date(fromMs).toISOString(), toIso: new Date(toMs).toISOString() };
}

/** Resolves a period choice; an unknown choice or an invalid custom range falls back to Today. */
export function resolveDashboardPeriod(key: string | null | undefined, nowMs: number, custom?: { from?: string | null; to?: string | null }): DashboardPeriod {
  const dayStart = operationalDayStart(nowMs);
  const tomorrow = dayStart + DAY_MS;
  if (key === 'yesterday') return build('yesterday', 'Yesterday', dayStart - DAY_MS, dayStart);
  if (key === 'last7') return build('last7', 'Last 7 days', dayStart - 6 * DAY_MS, tomorrow);
  if (key === 'month') {
    const wall = new Date(dayStart + OFFSET_MS);
    const year = wall.getUTCFullYear();
    const month = wall.getUTCMonth();
    return build('month', 'This month', Date.UTC(year, month, 1) - OFFSET_MS, Date.UTC(year, month + 1, 1) - OFFSET_MS);
  }
  if (key === 'custom') {
    const from = parseOperationalDateTime(custom?.from);
    const to = parseOperationalDateTime(custom?.to);
    // The chosen end minute is included in the range.
    if (from !== null && to !== null && from <= to) return build('custom', `${shortLabel(from)} – ${shortLabel(to)}`, from, to + MINUTE_MS);
  }
  return build('today', 'Today', dayStart, tomorrow);
}

export function withinPeriod(iso: string | null | undefined, period: Pick<DashboardPeriod, 'fromMs' | 'toMs'>): boolean {
  if (!iso) return false;
  const value = new Date(iso).getTime();
  return Number.isFinite(value) && value >= period.fromMs && value < period.toMs;
}

/** Items in the selected period, followed by items of any date that still wait for a decision. */
export function withCarriedOver<T extends { id: string }>(inPeriod: T[], unresolved: T[]): T[] {
  const seen = new Set(inPeriod.map((row) => row.id));
  return [...inPeriod, ...unresolved.filter((row) => !seen.has(row.id))];
}
