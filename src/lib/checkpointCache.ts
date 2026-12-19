import { normalizeNfcUid } from "@/lib/nfcUid";

export type CachedCheckpoint = {
  id: string;
  name: string;
  nfc_tag_id: string;
  patrol_id: string | null;
  site_id?: string | null;
  data_log_enabled?: boolean | null;
  data_log_label?: string | null;
};
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const key = (companyId: string) => `mxpatrol_checkpoints_cache_${companyId}`;
type Entry = { checkpoint: CachedCheckpoint; verifiedAt: number };

function readEntries(companyId: string, now = Date.now()): Entry[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key(companyId)) ?? "null");
    if (stored?.version !== 1 || stored.companyId !== companyId || !Array.isArray(stored.entries)) return [];
    return stored.entries.filter((entry: Entry) => {
      const cp = entry?.checkpoint;
      return cp && typeof cp.id === "string" && typeof cp.name === "string" &&
        typeof cp.nfc_tag_id === "string" && !!normalizeNfcUid(cp.nfc_tag_id) &&
        Number.isFinite(entry.verifiedAt) && entry.verifiedAt <= now && now - entry.verifiedAt <= MAX_AGE_MS;
    });
  } catch { return []; }
}

function writeEntries(companyId: string, entries: Entry[]) {
  try { localStorage.setItem(key(companyId), JSON.stringify({ version: 1, companyId, entries })); }
  catch { /* Recognition remains pending when durable storage is unavailable. */ }
}

export function readCheckpointCache(companyId: string | null): CachedCheckpoint[] {
  return companyId ? readEntries(companyId).map((entry) => entry.checkpoint) : [];
}

// Replace only after a successful complete catalog fetch; failed requests never erase it.
export function replaceCheckpointCache(companyId: string, checkpoints: CachedCheckpoint[]) {
  writeEntries(companyId, checkpoints.map((checkpoint) => ({ checkpoint, verifiedAt: Date.now() })));
}

// Device scans can seed a positive cache even when direct catalog reads are denied by RLS.
export function rememberVerifiedCheckpoint(companyId: string, checkpoint: CachedCheckpoint) {
  const uid = normalizeNfcUid(checkpoint.nfc_tag_id);
  const previousEntries = readEntries(companyId);
  const previous = previousEntries.find((entry) => entry.checkpoint.id === checkpoint.id)?.checkpoint;
  const entries = previousEntries.filter((entry) => entry.checkpoint.id !== checkpoint.id && normalizeNfcUid(entry.checkpoint.nfc_tag_id) !== uid);
  const merged = {
    ...previous, ...checkpoint,
    patrol_id: checkpoint.patrol_id ?? previous?.patrol_id ?? null,
    data_log_enabled: checkpoint.data_log_enabled ?? previous?.data_log_enabled,
    data_log_label: checkpoint.data_log_label ?? previous?.data_log_label,
  };
  writeEntries(companyId, [...entries, { checkpoint: merged, verifiedAt: Date.now() }]);
}

export function forgetCheckpointTag(companyId: string, tagId: string) {
  writeEntries(companyId, readEntries(companyId).filter((entry) => normalizeNfcUid(entry.checkpoint.nfc_tag_id) !== normalizeNfcUid(tagId)));
}