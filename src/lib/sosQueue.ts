// Pending SOS alerts survive connectivity loss; each keeps its emergency reference so retries never duplicate.
export type PendingSos = { sosEventId: string; key: Record<string, unknown>; queuedAt: string; attempts: number };
const STORAGE_KEY = "mxpatrol.pendingSos.v1";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

export function newSosEventId(): string {
  return crypto.randomUUID();
}

export function readPendingSos(s: Store | null = store(), now = Date.now()): PendingSos[] {
  if (!s) return [];
  try {
    const list = JSON.parse(s.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(list) ? list.filter((p) => p?.sosEventId && now - Date.parse(p.queuedAt) < MAX_AGE_MS) : [];
  } catch {
    return [];
  }
}

export function queuePendingSos(entry: Omit<PendingSos, "attempts" | "queuedAt">, s: Store | null = store(), now = Date.now()) {
  if (!s) return;
  const list = readPendingSos(s, now);
  const existing = list.find((p) => p.sosEventId === entry.sosEventId);
  if (existing) existing.attempts += 1;
  else list.push({ ...entry, queuedAt: new Date(now).toISOString(), attempts: 1 });
  s.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function removePendingSos(sosEventId: string, s: Store | null = store()) {
  if (!s) return;
  s.setItem(STORAGE_KEY, JSON.stringify(readPendingSos(s).filter((p) => p.sosEventId !== sosEventId)));
}
