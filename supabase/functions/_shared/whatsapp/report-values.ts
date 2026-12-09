// Runtime-independent report rules: shared by browser and edge, never grant access here.
export const REPORT_TIMEZONE = 'Africa/Gaborone';
export type ReportPeriod = 'today' | 'yesterday' | 'week' | '7d' | '30d';
export function reportWindow(period: ReportPeriod, now = new Date()) {
  const day = new Date(now.getTime() + 7200000).toISOString().slice(0, 10);
  const midnight = new Date(day + 'T00:00:00+02:00');
  const start = new Date(midnight);
  if (period === 'yesterday') start.setUTCDate(start.getUTCDate() - 1);
  if (period === 'week' || period === '7d') start.setUTCDate(start.getUTCDate() - 6);
  if (period === '30d') start.setUTCDate(start.getUTCDate() - 29);
  return { from: start.toISOString(), to: (period === 'yesterday' ? midnight : now).toISOString(),
    label: period === 'today' ? 'Today' : period === 'yesterday' ? 'Yesterday' : period === '30d' ? 'Last 30 Days' : 'Last 7 Days' };
}
export function friendlyName(value: unknown): string {
  return String(value ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase());
}
export function elapsedSeconds(from: unknown, to: unknown): number | null {
  if (!from || !to) return null;
  const delta = new Date(String(to)).getTime() - new Date(String(from)).getTime();
  return Number.isFinite(delta) && delta >= 0 ? Math.floor(delta / 1000) : null;
}
export function reportSosStatus(row: any): string {
  if (row.resolved_at || row.is_read) return 'Resolved';
  return row.acknowledged_at ? 'Acknowledged' : 'Triggered';
}
export function recordedData(row: any): string {
  if (row.datalog_value != null) return String(row.datalog_value);
  const values = row.responses_json;
  if (!values || typeof values !== 'object') return '-';
  return Object.entries(values).map(([key, value]) => `${row.form_fields?.find((field: any) => field.id === key)?.label ?? friendlyName(key)}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join('\n') || '-';
}