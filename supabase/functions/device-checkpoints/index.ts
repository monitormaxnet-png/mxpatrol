import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.1";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { verifyStrictDeviceRequest } from "../_shared/secure-device.ts";

const schema = z.object({
  device_identifier: z.string().min(1).max(256),
  company_id: z.string().uuid(),
  device_auth: z.record(z.unknown()).nullable().optional(),
});
const respond = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ ok: false }, 405);
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return respond({ ok: false, error: parsed.error.flatten() }, 400);
    const { device_auth, ...payload } = parsed.data;
    const serviceClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: device, error } = await serviceClient.from("devices")
      .select("id, company_id, device_identifier, pairing_status, public_key, secure_mode_enabled, secure_mode_status")
      .eq("device_identifier", payload.device_identifier).eq("pairing_status", "paired").maybeSingle();
    if (error) throw error;
    if (!device || device.company_id !== payload.company_id || ["disabled", "revoked"].includes(device.secure_mode_status)) {
      return respond({ ok: false, error: "Device authorization failed" }, 403);
    }

    // A catalog must never be disclosed using a guessable identifier alone.
    let reader = serviceClient;
    if (device.public_key || device.secure_mode_enabled) {
      const verified = await verifyStrictDeviceRequest({ serviceClient, device, auth: device_auth, action: "checkpoint_catalog", payload });
      if (!verified.ok) return respond({ ok: false, error: "Device authorization failed" }, 403);
    } else {
      const authorization = req.headers.get("Authorization") ?? "";
      reader = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
      });
      const { data: userData, error: authError } = await reader.auth.getUser();
      if (authError || !userData.user) return respond({ ok: false, error: "Authenticated catalog access required" }, 401);
      const { data: profile, error: profileError } = await reader.from("profiles").select("company_id").eq("id", userData.user.id).maybeSingle();
      if (profileError || profile?.company_id !== device.company_id) return respond({ ok: false, error: "Company authorization failed" }, 403);
    }

    const checkpoints: unknown[] = [];
    let after: string | null = null;
    while (true) {
      let query = reader.from("checkpoints")
        .select("id, name, nfc_tag_id, site_id, patrol_id, data_log_enabled, data_log_label")
        .eq("company_id", device.company_id).order("id").limit(500);
      if (after) query = query.gt("id", after);
      const { data, error: readError } = await query;
      if (readError) throw readError;
      if (!data?.length) break;
      checkpoints.push(...data);
      after = data[data.length - 1].id;
    }
    return respond({ ok: true, company_id: device.company_id, checkpoints });
  } catch {
    return respond({ ok: false, error: "Checkpoint catalog unavailable" }, 503);
  }
});