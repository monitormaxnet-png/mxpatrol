import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.1";
import { z } from "npm:zod@3";
import { clampVolumePercent, DEFAULT_MIN_VOLUME_PERCENT, resolveVoiceRecipients, resolveVoiceSender, VOICE_AUDIO_BUCKET } from "../_shared/voice-messages.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BodySchema = z.object({
  action: z.enum(["send", "set_min_volume"]).optional(),
  site_id: z.string().uuid().nullable().optional(),
  recipient_mode: z.enum(["selected", "site"]).optional(),
  device_identifiers: z.array(z.string().min(1).max(256)).max(250).optional(),
  audio_base64: z.string().max(12_000_000).optional(),
  content_type: z.string().max(80).optional(),
  filename: z.string().max(200).optional(),
  duration_ms: z.number().nullable().optional(),
  min_volume_percent: z.number().int().min(0).max(100).optional(),
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function fail(error: string, status = 500, details?: unknown) {
  return json({ success: false, error, ...(details ? { details } : {}) }, status);
}

function safeName(value: string | null | undefined) {
  return String(value || "control-room-voice.m4a").replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 120) || "control-room-voice.m4a";
}

function decodeBase64Audio(value: string) {
  const normalized = value.includes(",") ? value.split(",").pop() || "" : value;
  const binary = atob(normalized.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail("Method not allowed", 405);

  try {
    const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return fail("Invalid request", 400, parsed.error.flatten().fieldErrors);
    const body = parsed.data;
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) return fail("Authentication required", 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const service = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    const { data: userData, error: userError } = await authClient.auth.getUser();
    if (userError || !userData.user) return fail("Authentication required", 401);
    const userId = userData.user.id;

    const { data: profile, error: profileError } = await service
      .from("profiles")
      .select("company_id")
      .eq("id", userId)
      .maybeSingle();
    if (profileError || !profile?.company_id) return fail("Company profile required", 403);

    const { data: roleRows, error: roleError } = await service.from("user_roles").select("role").eq("user_id", userId);
    if (roleError) throw roleError;
    const roles = (roleRows ?? []).map((row: { role: string }) => String(row.role));
    const { data: platformRows, error: platformError } = await service.from("platform_admins").select("role").eq("user_id", userId).limit(1);
    if (platformError) throw platformError;
    const platformRole = platformRows?.[0]?.role ? String(platformRows[0].role) : null;
    let supervisorSiteIds: string[] = [];
    if (platformRole !== "owner" && !roles.includes("admin") && roles.includes("supervisor")) {
      // The only recorded supervisor site assignments are the ones on the supervisor's active authorization.
      const { data: assignments, error: assignmentError } = await service
        .from("whatsapp_authorized_numbers")
        .select("allowed_site_ids")
        .eq("company_id", profile.company_id)
        .eq("user_id", userId)
        .eq("status", "active");
      if (assignmentError) throw assignmentError;
      supervisorSiteIds = (assignments ?? []).flatMap((row: { allowed_site_ids: string[] | null }) => row.allowed_site_ids ?? []);
    }
    const sender = resolveVoiceSender({ platformRole, roles, supervisorSiteIds });
    if (!sender) return fail("Operator is not authorized to send device voice messages", 403);

    if (body.action === "set_min_volume") {
      if (sender.role !== "owner") return fail("Only the platform owner can change the device playback volume", 403);
      if (body.min_volume_percent === undefined) return fail("min_volume_percent is required", 400);
      const minVolume = clampVolumePercent(body.min_volume_percent);
      const { error: settingError } = await service
        .from("company_voice_settings")
        .upsert({ company_id: profile.company_id, min_playback_volume_percent: minVolume, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: "company_id" });
      if (settingError) throw settingError;
      return json({ success: true, min_volume_percent: minVolume });
    }

    if (!body.audio_base64) return fail("audio_base64 is required", 400);
    const durationMs = Math.max(0, Math.min(60_000, Number(body.duration_ms ?? 0) || 0));
    const contentType = String(body.content_type || "audio/webm").slice(0, 80);
    const filename = safeName(body.filename);
    let audioBytes: Uint8Array;
    try { audioBytes = decodeBase64Audio(body.audio_base64); } catch { return fail("Audio recording is not valid", 400); }
    if (audioBytes.length < 128) return fail("Audio recording is empty", 400, { size: audioBytes.length });

    const mode = body.recipient_mode === "site" ? "site" : "selected";
    const siteId = mode === "site" ? body.site_id ?? null : null;
    if (siteId) {
      const { data: site, error: siteError } = await service.from("sites").select("id").eq("id", siteId).eq("company_id", profile.company_id).maybeSingle();
      if (siteError) throw siteError;
      if (!site) return fail("Site not found in your company", 404);
    }

    let query = service
      .from("devices")
      .select("id, company_id, site_id, device_identifier, device_name, status, pairing_status, secure_mode_status")
      .eq("company_id", profile.company_id)
      .eq("app_type", "guard_device")
      .eq("pairing_status", "paired");
    // A selected device is found by its identifier, whatever site the dashboard is filtered to.
    if (mode === "site" && siteId) query = query.eq("site_id", siteId);
    else if (body.device_identifiers?.length) query = query.in("device_identifier", body.device_identifiers);

    const { data: devices, error: deviceError } = await query.limit(250);
    if (deviceError) throw deviceError;
    const resolved = resolveVoiceRecipients({ sender, mode, siteId, identifiers: body.device_identifiers ?? [], devices: devices ?? [] });
    if (!resolved.ok) return fail(resolved.error, resolved.status);
    const recipients = resolved.recipients as Array<Record<string, unknown>>;

    const { data: voiceSetting } = await service.from("company_voice_settings").select("min_playback_volume_percent").eq("company_id", profile.company_id).maybeSingle();
    const minVolumePercent = clampVolumePercent(voiceSetting?.min_playback_volume_percent, DEFAULT_MIN_VOLUME_PERCENT);

    const messageId = crypto.randomUUID();
    const storagePath = `${profile.company_id}/control-room/audio/${messageId}-${filename}`;
    const { error: uploadError } = await service.storage
      .from(VOICE_AUDIO_BUCKET)
      .upload(storagePath, audioBytes, { contentType, upsert: false });
    if (uploadError) return fail("Failed to store voice message", 500, { message: uploadError.message });

    const now = new Date().toISOString();
    const commandRows = recipients.map((device: Record<string, unknown>) => ({
      company_id: profile.company_id,
      device_id: device.id,
      command_type: "voice_message",
      status: "pending",
      issued_by: userId,
      payload: {
        message_id: messageId,
        storage_path: storagePath,
        content_type: contentType,
        filename,
        duration_ms: durationMs,
        site_id: siteId ?? device.site_id ?? null,
        recipient_mode: mode,
        sender_id: userId,
        issued_at: now,
        device_identifier: device.device_identifier,
        requested_action: "play_voice_message",
        channel: "web",
      },
    }));

    const { data: commands, error: commandError } = await service
      .from("device_commands")
      .insert(commandRows)
      .select("id, device_id, command_type, status, issued_at");
    if (commandError) return fail("Failed to queue voice message commands", 500, { message: commandError.message });

    return json({
      success: true,
      message_id: messageId,
      storage_path: storagePath,
      recipient_count: recipients.length,
      min_volume_percent: minVolumePercent,
      commands: commands ?? [],
    });
  } catch (error) {
    console.error("[control-room-voice-message]", error);
    return fail((error as Error)?.message || "Voice message failed", 500);
  }
});
