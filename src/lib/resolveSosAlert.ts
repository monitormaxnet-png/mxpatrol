import { supabase } from "@/integrations/supabase/client";

type ActionPayload = { ok?: boolean; error?: string; summary?: string } | null;

async function runSosAction(action: "resolve_sos_alert" | "acknowledge_sos_alert", input: Record<string, unknown>, fallback: string) {
  const { data, error } = await supabase.functions.invoke("management-actions", { body: { action, input } });
  const payload = data as ActionPayload;
  if (error || !payload?.ok) throw new Error(payload?.error ?? error?.message ?? fallback);
  return payload;
}

/** Server-authorized resolution: records controller, time and notes. */
export async function resolveSosAlert(alertId: string, siteId?: string | null, resolutionNote?: string | null) {
  return runSosAction("resolve_sos_alert", { alert_id: alertId, site_id: siteId ?? undefined, resolved_source: "web", resolution_note: resolutionNote ?? undefined }, "SOS alert could not be resolved");
}

/** Permanent acknowledgement: records controller and time; the emergency stays open. */
export async function acknowledgeSosAlert(alertId: string, siteId?: string | null) {
  return runSosAction("acknowledge_sos_alert", { alert_id: alertId, site_id: siteId ?? undefined }, "SOS alert could not be acknowledged");
}
