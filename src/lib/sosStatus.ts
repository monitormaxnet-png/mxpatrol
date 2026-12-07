// Mirrors supabase/functions/_shared/sos-lifecycle.ts for the browser.
export type SosLifecycleStatus = "active" | "acknowledged" | "resolved";
type AlertLike = { is_read?: boolean | null; acknowledged_at?: string | null; resolved_at?: string | null };

export function sosLifecycleStatus(alert: AlertLike): SosLifecycleStatus {
  if (alert.resolved_at || alert.is_read) return "resolved";
  if (alert.acknowledged_at) return "acknowledged";
  return "active";
}

/** The dashboard siren sounds only for SOS alerts nobody has acknowledged yet. */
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
