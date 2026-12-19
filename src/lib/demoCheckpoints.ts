/** MonitorMax: the official demo account. Must match public.demo_company_id() in the database. */
export const DEMO_COMPANY_ID = "2a25d555-2b56-43c0-9a06-d823f20a8f1c";

export type DemoRelocationRow = { checkpoint_id: string; lat: string | number; lng: string | number };
export type DemoRelocationUpdate = { checkpoint_id: string; lat: number; lng: number };

const toNumber = (value: string | number) => (typeof value === "number" ? value : value.trim() === "" ? NaN : Number(value));

export function isValidCoordinate(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return !(lat === 0 && lng === 0);
}

/** Mirrors the checks in the relocate_demo_checkpoints database function. */
export function buildDemoRelocationPayload(rows: DemoRelocationRow[]): { ok: true; updates: DemoRelocationUpdate[] } | { ok: false; error: string } {
  if (!rows.length) return { ok: false, error: "Select at least one demonstration checkpoint" };
  const updates: DemoRelocationUpdate[] = [];
  for (const row of rows) {
    const lat = toNumber(row.lat);
    const lng = toNumber(row.lng);
    if (!isValidCoordinate(lat, lng)) return { ok: false, error: "Valid GPS coordinates are required for every selected checkpoint" };
    updates.push({ checkpoint_id: row.checkpoint_id, lat, lng });
  }
  return { ok: true, updates };
}
