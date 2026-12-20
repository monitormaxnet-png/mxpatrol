// Mirrors supabase/functions/_shared/sos-lifecycle.ts for the browser.
export type SosLifecycleStatus = "active" | "acknowledged" | "resolved";
type AlertLike = { is_read?: boolean | null; acknowledged_at?: string | null; resolved_at?: string | null };

export function sosLifecycleStatus(alert: AlertLike): SosLifecycleStatus {
  if (alert.resolved_at || alert.is_read) return "resolved";
  if (alert.acknowledged_at) return "acknowledged";
  return "active";
}

/** The dashboard siren sounds only for SOS alerts nobody has acknowledged yet. */
/** How far before the dashboard was opened an SOS may have been raised and still sound (covers clock differences). */
export const SIREN_SESSION_GRACE_MS = 10 * 60 * 1000;

/**
 * SOS alerts that should start the siren now: not seen before, still unacknowledged, and raised
 * around or after this dashboard session began. Older open alerts stay listed but silent, so a
 * refresh, a filter change or an unrelated event can never sound them again.
 */
export function newSirenAlerts<T extends AlertLike & { id: string; type?: string; created_at?: string | null }>(alerts: T[], seenIds: ReadonlySet<string>, sessionStartMs: number): T[] {
  return alerts.filter((a) => a.type === "panic_button" && sosLifecycleStatus(a) === "active" && !seenIds.has(a.id)
    && new Date(a.created_at ?? 0).getTime() >= sessionStartMs - SIREN_SESSION_GRACE_MS);
}

export function sirenAlertIds(alerts: Array<AlertLike & { id: string; type?: string }>): string[] {
  return alerts.filter((a) => a.type === "panic_button" && sosLifecycleStatus(a) === "active").map((a) => a.id);
}

export type DeviceSosFeedback = "sending" | "sent" | "acknowledged" | "resolved" | "pending_sync" | "error";
export const deviceSosLabel: Record<DeviceSosFeedback, string> = {
  sending: "SENDING SOS...",
  sent: "SOS SENT",
  acknowledged: "SOS ACKNOWLEDGED",
  resolved: "SOS RESOLVED",
  pending_sync: "SOS PENDING SYNC",
  error: "SOS FAILED - CALL YOUR SUPERVISOR",
};
