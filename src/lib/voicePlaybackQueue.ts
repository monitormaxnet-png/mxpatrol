// Pure rules for auto-playing guard voice recordings on the Control Room dashboard.
export type VoiceQueueRow = { id: string; created_at?: string | null; captured_at?: string | null; sos_event_id?: string | null };

/** Realtime is only a wake-up signal; playback data is fetched again through RLS. */
export function isScopedVoiceInsert(row: { company_id?: string; site_id?: string | null; media_type?: string | null }, companyId: string, siteId: string | null): boolean {
  return row.company_id === companyId && row.media_type === 'audio' && (!siteId || row.site_id === siteId);
}

const time = (row: VoiceQueueRow) => new Date(row.created_at ?? row.captured_at ?? 0).getTime() || 0;

/** New recordings to queue: arrived after the dashboard session started, never handled before, not already queued.
 * SOS-linked recordings first, then oldest first. */
export function nextVoiceQueue<T extends VoiceQueueRow>(rows: T[], sessionStartMs: number, handled: Set<string>, queued: T[]): T[] {
  const ids = new Set(queued.map((row) => row.id));
  const fresh = rows.filter((row) => {
    if (handled.has(row.id) || ids.has(row.id) || time(row) < sessionStartMs) return false;
    ids.add(row.id);
    return true;
  });
  return [...queued, ...fresh].sort((a, b) => Number(!!b.sos_event_id) - Number(!!a.sos_event_id) || time(a) - time(b));
}

/** Keep the remembered id list bounded so localStorage never grows without limit. */
export function rememberHandled(list: string[], id: string, max = 300): string[] {
  return [...list.filter((x) => x !== id), id].slice(-max);
}
