import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { normalizeResolutionNote, sosControlDenial, sosLifecycleStatus } from "../../supabase/functions/_shared/sos-lifecycle";
import { newSirenAlerts, sirenAlertIds, sosLifecycleStatus as browserStatus } from "./sosStatus";

const read = (p: string) => readFileSync(p, "utf8");
const companyA = "11111111-1111-1111-1111-111111111111";
const companyB = "22222222-2222-2222-2222-222222222222";

describe("SOS lifecycle", () => {
  it("acknowledgement does not resolve the emergency", () => {
    expect(sosLifecycleStatus({ is_read: false, acknowledged_at: "2026-12-07T10:00:00Z" })).toBe("acknowledged");
    expect(sosLifecycleStatus({ is_read: true })).toBe("resolved");
    expect(sosLifecycleStatus({ is_read: false })).toBe("active");
  });
  it("browser and server agree on status", () => {
    for (const a of [{}, { acknowledged_at: "x" }, { is_read: true }, { resolved_at: "y" }]) expect(browserStatus(a)).toBe(sosLifecycleStatus(a));
  });
  it("siren sounds only for unacknowledged SOS", () => {
    expect(sirenAlertIds([
      { id: "1", type: "panic_button" },
      { id: "2", type: "panic_button", acknowledged_at: "x" },
      { id: "3", type: "panic_button", is_read: true },
      { id: "4", type: "anomaly" },
    ])).toEqual(["1"]);
  });
  it("only a new, unacknowledged SOS starts the siren", () => {
    const opened = Date.parse("2026-12-20T08:00:00Z");
    const alerts = [
      { id: "old", type: "panic_button", created_at: "2026-11-10T10:02:01Z" },
      { id: "seen", type: "panic_button", created_at: "2026-12-20T08:20:00Z" },
      { id: "acked", type: "panic_button", created_at: "2026-12-20T08:25:00Z", acknowledged_at: "2026-12-20T08:26:00Z" },
      { id: "voice", type: "anomaly", created_at: "2026-12-20T08:29:51Z" },
      { id: "new", type: "panic_button", created_at: "2026-12-20T08:30:00Z" },
    ];
    expect(newSirenAlerts(alerts, new Set(["seen"]), opened).map((a) => a.id)).toEqual(["new"]);
    expect(newSirenAlerts(alerts.filter((a) => a.id !== "new"), new Set(["seen"]), opened)).toEqual([]);
  });
  it("resolution notes are trimmed and capped", () => {
    expect(normalizeResolutionNote("  ok  ")).toBe("ok");
    expect(normalizeResolutionNote("   ")).toBeNull();
    expect(normalizeResolutionNote("x".repeat(2000))).toHaveLength(1000);
  });
});

describe("SOS authorization", () => {
  it("allows company admins and platform owners", () => {
    expect(sosControlDenial({ company_id: companyA, role: "admin" }, companyA)).toBeNull();
    expect(sosControlDenial({ company_id: companyA, role: "guard", isPlatformOwner: true }, companyA)).toBeNull();
  });
  it("denies supervisors until site authorization is enforced", () => {
    expect(sosControlDenial({ company_id: companyA, role: "supervisor" }, companyA)).toMatch(/administrators/);
  });
  it("denies guards and users without a company", () => {
    expect(sosControlDenial({ company_id: companyA, role: "guard" }, companyA)).not.toBeNull();
    expect(sosControlDenial({ company_id: null, role: "admin" }, companyA)).not.toBeNull();
  });
  it("isolates companies", () => {
    expect(sosControlDenial({ company_id: companyA, role: "admin" }, companyB)).not.toBeNull();
  });
  it("both SOS actions use the shared check and company filter", () => {
    const src = read("supabase/functions/_shared/management-actions.ts");
    expect(src).toMatch(/loadControllableSos[\s\S]*sosControlDenial\(actor, alert\.company_id\)/);
    expect(src).toMatch(/acknowledgeSosAlert[\s\S]*loadControllableSos/);
    expect(src).toMatch(/acknowledgeSosAlert[\s\S]*\.is\("acknowledged_at", null\)/);
    expect(src).not.toMatch(/acknowledgeSosAlert[^}]*is_read: true/);
  });
});

describe("device security and idempotency", () => {
  it("a registered key always requires a signature and blocks replays", () => {
    const src = read("supabase/functions/_shared/secure-device.ts");
    expect(src).toMatch(/if \(!device\?\.public_key \|\| !input\.auth\) return \{ ok: false/);
    expect(src).toContain("DEVICE_AUTH_REPLAY");
    expect(src).toContain("DEVICE_PAYLOAD_MISMATCH");
  });
  it("re-enrollment without a key keeps a registered key", () => {
    const src = read("supabase/functions/device-enroll/index.ts");
    expect(src).toMatch(/existingDevice\.public_key \? \{\}/);
  });
  it("SOS retries reuse the alert and incident", () => {
    const src = read("supabase/functions/device-sos/index.ts");
    expect(src).toContain('inserted.error?.code === "23505"');
    expect(src).toMatch(/duplicate && sosEventId[\s\S]*from\("incidents"\)/);
    expect(read("supabase/migrations/20261207100000_sos_event_correlation.sql")).toContain("idx_incidents_sos_event");
  });
  it("evidence retries are stored once", () => {
    const src = read("supabase/functions/device-incident-photo/index.ts");
    expect(src).toMatch(/existingMedia[\s\S]*duplicate: true/);
    expect(read("supabase/migrations/20261207100000_sos_event_correlation.sql")).toContain("idx_incident_report_photos_client_media");
  });
  it("native audio is deleted only after the app confirms storage", () => {
    const java = read("android/app/src/main/java/com/monitormaxnet/mxpatrol/MainActivity.java");
    expect(java).toContain("ackVoiceRecording");
    expect(java).not.toMatch(/finally \{\s*deleteVoiceRecordingFile\(completedFile\);/);
    const web = read("src/components/devices/VoiceRecordingListener.tsx");
    expect(web).toMatch(/ackNativeVoiceRecording\(detail\.nativeFile\)/);
  });
});
