import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sosControlDenial } from "../../supabase/functions/_shared/sos-lifecycle";

const sql = readFileSync("supabase/migrations/20261207180000_sos_lifecycle_and_privilege_lockdown.sql", "utf8");
const webhook = readFileSync("supabase/functions/whatsapp-webhook/index.ts", "utf8");
const sosFn = readFileSync("supabase/functions/device-sos/index.ts", "utf8");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

describe("direct database SOS updates", () => {
  it("rejects client changes to every lifecycle and audit field", () => {
    for (const col of ["acknowledged_at", "acknowledged_by", "resolved_at", "resolved_by", "resolution_note", "resolved_source", "sos_event_id", "company_id"]) {
      expect(sql).toContain(`NEW.${col} IS DISTINCT FROM OLD.${col}`);
    }
    expect(sql).toMatch(/OLD\.type = 'panic_button' AND NEW\.is_read IS DISTINCT FROM OLD\.is_read/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON public\.alerts/);
  });
  it("only signed-in clients are restricted, so server actions keep working", () => {
    expect(sql).toMatch(/NOT IN \('authenticated', 'anon'\) THEN RETURN NEW/);
  });
});

describe("company membership and role escalation", () => {
  it("blocks client changes to profiles.company_id", () => {
    expect(sql).toMatch(/NEW\.company_id IS DISTINCT FROM OLD\.company_id[\s\S]*BEFORE UPDATE ON public\.profiles/);
  });
  it("role grants require the target user to be in the admin's own company", () => {
    expect(sql).toContain('DROP POLICY IF EXISTS "Admins can manage roles"');
    expect(sql).toMatch(/WITH CHECK \(public\.has_role\(auth\.uid\(\), 'admin'\)[\s\S]*get_user_company_id\(user_id\) = public\.get_user_company_id\(auth\.uid\(\)\)/);
  });
});

describe("supervisor and cross-company SOS control", () => {
  it("supervisors and other companies are denied", () => {
    expect(sosControlDenial({ company_id: A, role: "supervisor" }, A)).not.toBeNull();
    expect(sosControlDenial({ company_id: A, role: "admin" }, B)).not.toBeNull();
  });
});

describe("WhatsApp bypass", () => {
  it("WhatsApp no longer writes SOS state", () => {
    expect(webhook).not.toMatch(/from\("alerts"\)\s*\.update/);
    expect(webhook).toContain("USE COMMAND CENTER");
  });
});

describe("device status polling", () => {
  it("is scoped to the device's own company, identifier and unguessable event id", () => {
    expect(sosFn).toMatch(/\.eq\("company_id", device\.company_id\)\.eq\("device_identifier", device\.device_identifier\)\.eq\("sos_event_id", sosEventId\)/);
    expect(sosFn).not.toMatch(/status: sosLifecycleStatus\(row\)[^\n]*(acknowledged_by|resolved_by|resolution_note|message)/);
  });
});
