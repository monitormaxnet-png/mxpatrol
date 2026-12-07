// Pending SOS alerts survive connectivity loss and restarts; each keeps its emergency reference so retries never duplicate.
// Unsent emergencies are never discarded by age: they stay until the server confirms them.
export type PendingSos = { sosEventId: string; key: Record<string, unknown>; queuedAt: string; attempts: number; lastError?: string };
// Sent SOS events the device keeps polling for acknowledgement / resolution feedback.
export type TrackedSos = { sosEventId: string; status: "sent" | "acknowledged"; sentAt: string };
const STORAGE_KEY = "mxpatrol.pendingSos.v1";
const TRACK_KEY = "mxpatrol.trackedSos.v1";
const TRACK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

export function newSosEventId(): string {
  return crypto.randomUUID();
}

function readList<T>(s: Store | null, key: string): T[] {
  if (!s) return [];
  try {
    const list = JSON.parse(s.getItem(key) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function readPendingSos(s: Store | null = store()): PendingSos[] {
  return readList<PendingSos>(s, STORAGE_KEY).filter((p) => p?.sosEventId);
}

export function queuePendingSos(entry: Omit<PendingSos, "attempts" | "queuedAt">, s: Store | null = store(), now = Date.now()) {
  if (!s) return;
  const list = readPendingSos(s);
  const existing = list.find((p) => p.sosEventId === entry.sosEventId);
  if (existing) { existing.attempts += 1; existing.lastError = entry.lastError; }
  else list.push({ ...entry, queuedAt: new Date(now).toISOString(), attempts: 1 });
  s.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function removePendingSos(sosEventId: string, s: Store | null = store()) {
  if (!s) return;
  s.setItem(STORAGE_KEY, JSON.stringify(readPendingSos(s).filter((p) => p.sosEventId !== sosEventId)));
}

export function readTrackedSos(s: Store | null = store(), now = Date.now()): TrackedSos[] {
  return readList<TrackedSos>(s, TRACK_KEY).filter((t) => t?.sosEventId && now - Date.parse(t.sentAt) < TRACK_MAX_AGE_MS);
}

export function trackSos(sosEventId: string, status: TrackedSos["status"], s: Store | null = store(), now = Date.now()) {
  if (!s) return;
  const list = readTrackedSos(s, now).filter((t) => t.sosEventId !== sosEventId);
  const prior = readTrackedSos(s, now).find((t) => t.sosEventId === sosEventId);
  list.push({ sosEventId, status, sentAt: prior?.sentAt ?? new Date(now).toISOString() });
  s.setItem(TRACK_KEY, JSON.stringify(list));
}

export function untrackSos(sosEventId: string, s: Store | null = store()) {
  if (!s) return;
  s.setItem(TRACK_KEY, JSON.stringify(readTrackedSos(s).filter((t) => t.sosEventId !== sosEventId)));
}
