import { verifyStrictDeviceRequest } from "../_shared/secure-device.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.1";
import { sosLifecycleStatus } from "../_shared/sos-lifecycle.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(ok: boolean, payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify({ ok, ...payload }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond(false, { error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const deviceIdentifier = typeof body.device_identifier === "string" ? body.device_identifier.trim() : "";

    if (!deviceIdentifier) return respond(false, { error: "device_identifier is required" }, 400);

    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } }
    );

    const { data: device, error: deviceError } = await serviceClient
      .from("devices")
      .select("id, company_id, site_id, device_identifier, device_name, site_location, pairing_status, public_key, secure_mode_enabled, secure_mode_status")
      .eq("device_identifier", deviceIdentifier)
      .eq("pairing_status", "paired")
      .maybeSingle();

    if (deviceError) throw deviceError;
    if (!device?.company_id) return respond(false, { error: "Device is not paired" }, 403);
    const { auth, ...payload } = body;
    const verification = await verifyStrictDeviceRequest({ serviceClient, device, auth, action: "device-sos", payload });
    if (!verification.ok) return respond(false, { error: verification.message, code: verification.code }, 403);

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const sosEventId = typeof body.sos_event_id === "string" && UUID_RE.test(body.sos_event_id) ? body.sos_event_id.toLowerCase() : null;
    if (body.sos_event_id != null && !sosEventId) return respond(false, { error: "Invalid sos_event_id" }, 400);

    // Status poll from the RG360: only the device that raised the SOS can read its lifecycle state.
    if (body.action === "status") {
      if (!sosEventId) return respond(false, { error: "sos_event_id is required" }, 400);
      // Status is only disclosed to a key-signed request; a device id + event UUID alone is not authentication.
      if (!verification.required) return respond(true, { status: "unknown", signing_required: true });
      const { data: row, error: statusError } = await serviceClient.from("alerts").select("*")
        .eq("company_id", device.company_id).eq("device_identifier", device.device_identifier).eq("sos_event_id", sosEventId).maybeSingle();
      if (statusError) throw statusError;
      if (!row) return respond(true, { status: "unknown" });
      return respond(true, { status: sosLifecycleStatus(row), acknowledged_at: row.acknowledged_at ?? null, resolved_at: row.resolved_at ?? null });
    }

    const { data: company } = await serviceClient
      .from("companies")
      .select("name")
      .eq("id", device.company_id)
      .maybeSingle();

    const { data: site } = device.site_id
      ? await serviceClient
          .from("sites")
          .select("name")
          .eq("id", device.site_id)
          .eq("company_id", device.company_id)
          .maybeSingle()
      : { data: null };

    const findExisting = async () => sosEventId
      ? (await serviceClient.from("alerts").select("id, company_id, site_id, session_id, type, severity, created_at")
          .eq("company_id", device.company_id).eq("device_identifier", device.device_identifier).eq("sos_event_id", sosEventId).maybeSingle()).data
      : null;
    const existing = await findExisting();
    const companyName = company?.name ?? "Unknown company";
    const siteName = site?.name ?? device.site_location ?? "Unassigned site";

    const gps = body.gps && typeof body.gps === "object" ? body.gps as Record<string, unknown> : null;
    const key = body.key && typeof body.key === "object" ? body.key as Record<string, unknown> : {};
    const lat = typeof gps?.lat === "number" ? gps.lat : null;
    const lng = typeof gps?.lng === "number" ? gps.lng : null;
    const accuracy = typeof gps?.accuracy === "number" ? gps.accuracy : null;
    const keyName = typeof key.keyName === "string" ? key.keyName : "UNKNOWN";
    const keyCode = typeof key.keyCode === "number" ? key.keyCode : null;
    const durationMs = typeof key.durationMs === "number" ? key.durationMs : null;
    const triggeredAt = typeof body.triggered_at === "string" ? body.triggered_at : new Date().toISOString();
    const location = lat != null && lng != null
      ? `${lat.toFixed(6)}, ${lng.toFixed(6)}${accuracy ? ` (accuracy ${Math.round(accuracy)}m)` : ""}`
      : device.site_location ?? "GPS unavailable";

    const { data: matchedSessionId, error: sessionMatchError } = await serviceClient.rpc("find_eligible_patrol_session_for_event", {
      p_company_id: device.company_id,
      p_site_id: device.site_id ?? null,
      p_device_identifier: device.device_identifier,
      p_occurred_at: triggeredAt,
      p_checkpoint_id: null,
    });
    if (sessionMatchError) console.warn("device-sos session match warning:", sessionMatchError);
    const sessionId = typeof matchedSessionId === "string" ? matchedSessionId : null;

    await serviceClient
      .from("devices")
      .update({
        status: "online",
        last_seen_at: triggeredAt,
        current_gps_lat: lat,
        current_gps_lng: lng,
        current_gps_accuracy: accuracy,
        current_gps_at: lat != null && lng != null ? triggeredAt : null,
      })
      .eq("id", device.id);

    const fullDetails = [
      "SOS ALERT",
      `Company: ${companyName}`,
      `Company ID: ${device.company_id}`,
      `Site: ${siteName}`,
      `Site ID: ${device.site_id ?? "unassigned"}`,
      `Device: ${device.device_name ?? "Patrol device"}`,
      `Device ID: ${device.device_identifier}`,
      "Device registered: yes",
      `Location: ${location}`,
      `Location source: ${lat != null && lng != null ? "device GPS" : "registered device site"}`,
      `Hardware: ${keyName}${keyCode != null ? ` (${keyCode})` : ""}`,
      `Hold: ${durationMs != null ? Math.round(durationMs) : "n/a"}ms`,
      `Timestamp: ${triggeredAt}`,
      ...(sosEventId ? [`Emergency ref: ${sosEventId}`] : []),
    ].join(" | ");

    let alert: Record<string, unknown> | null = existing;
    let duplicate = Boolean(existing);
    if (!alert) {
    const inserted = await serviceClient
      .from("alerts")
      .insert({
        company_id: device.company_id,
        site_id: device.site_id ?? null,
        guard_id: null,
        session_id: sessionId,
        device_identifier: device.device_identifier,
        event_occurred_at: triggeredAt,
        location_lat: lat,
        location_lng: lng,
        gps_accuracy: accuracy,
        type: "panic_button",
        severity: "critical",
        message: fullDetails,
        ...(sosEventId ? { sos_event_id: sosEventId } : {}),
      })
      .select("id, company_id, site_id, session_id, type, severity, created_at")
      .single();
    if (inserted.error?.code === "23505" && sosEventId) {
      // A concurrent retry already created this emergency.
      alert = await findExisting();
      duplicate = true;
    } else if (inserted.error) {
      throw inserted.error;
    } else {
      alert = inserted.data;
    }
    }
    if (!alert) throw new Error("SOS alert could not be recorded");

    // Recover a missing incident on retry; the unique (company, device, sos_event_id) index prevents duplicates.
    if (duplicate && sosEventId) {
      const { data: existingIncident } = await serviceClient.from("incidents").select("id, company_id, session_id, title, severity, created_at")
        .eq("company_id", device.company_id).eq("device_identifier", device.device_identifier).eq("sos_event_id", sosEventId).maybeSingle();
      if (existingIncident) return respond(true, { alert, incident: existingIncident, duplicate: true });
    }

    const { data: incident, error: incidentError } = await serviceClient
      .from("incidents")
      .insert({
        company_id: device.company_id,
        title: `SOS panic - ${companyName} / ${siteName}`,
        description: fullDetails,
        severity: "critical",
        guard_id: null,
        site_id: device.site_id ?? null,
        session_id: sessionId,
        device_identifier: device.device_identifier,
        event_occurred_at: triggeredAt,
        location_lat: lat,
        location_lng: lng,
        ...(sosEventId ? { sos_event_id: sosEventId } : {}),
      })
      .select("id, company_id, session_id, title, severity, created_at")
      .single();

    if (incidentError && incidentError.code !== "23505") {
      console.error("device-sos incident insert error:", incidentError);
    }

    if (sessionId && !duplicate) await serviceClient.rpc("refresh_patrol_session_event_counts", { p_session_id: sessionId });

    console.info("[SOS] Panic alert inserted", {
      alertId: alert?.id ?? null,
      incidentId: incident?.id ?? null,
      companyId: device.company_id,
      companyName,
      siteName,
      deviceIdentifier,
      sessionId,
    });

    return respond(true, { alert, incident: incident ?? null, duplicate, incident_error: incidentError && incidentError.code !== "23505" ? incidentError.message : null });
  } catch (err) {
    console.error("device-sos error:", err);
    const dbError = err as { code?: string; message?: string; details?: string; hint?: string };
    return respond(false, {
      code: dbError?.code ?? "DEVICE_SOS_ERROR",
      error: dbError?.message ?? (err instanceof Error ? err.message : "Internal server error"),
      details: dbError?.details ?? null,
      hint: dbError?.hint ?? null,
    }, 500);
  }
});


