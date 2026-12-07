// Pure SOS lifecycle rules shared by Edge Functions and tests (no runtime imports).
export type SosLifecycleStatus = "active" | "acknowledged" | "resolved";
export type SosAlertState = { is_read?: boolean | null; acknowledged_at?: string | null; resolved_at?: string | null };
export type SosController = { company_id?: string | null; role?: string | null; isPlatformOwner?: boolean };

export function sosLifecycleStatus(alert: SosAlertState): SosLifecycleStatus {
  if (alert.resolved_at || alert.is_read) return "resolved";
  if (alert.acknowledged_at) return "acknowledged";
  return "active";
}

/** Only company admins and platform owners may acknowledge or resolve SOS. Supervisors are denied until
 * supervisor site assignments are enforced server-side. */
export function sosControlDenial(actor: SosController | null | undefined, alertCompanyId: string | null | undefined): string | null {
  if (!actor?.company_id) return "Authenticated company context required";
  if (!actor.isPlatformOwner && actor.role !== "admin") return "Only company administrators can acknowledge or resolve SOS alerts";
  if (!alertCompanyId || alertCompanyId !== actor.company_id) return "SOS alert was not found for this company";
  return null;
}

export function normalizeResolutionNote(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const note = value.trim().slice(0, 1000);
  return note.length ? note : null;
}
