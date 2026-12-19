import { describe, expect, it } from "vitest";
import { buildCheckpointPatch, checkpointToForm, type EditableCheckpoint } from "./checkpointEdit";

const cp: EditableCheckpoint = {
  id: "cp-1", company_id: "co-1", name: "Main Gate", nfc_tag_id: "04:A1:B2:C3", location_lat: -24.65, location_lng: 25.98,
  site_id: "site-1", data_log_enabled: false, data_log_label: null, status: "active",
};
const form = (patch = {}) => ({ ...checkpointToForm(cp), ...patch });

describe("checkpoint edit rules", () => {
  it("writes nothing when nothing changed, so guarded fields are not rewritten", () => {
    expect(buildCheckpointPatch(cp, form())).toEqual({ ok: true, patch: {}, previous: {} });
  });
  it("sends only the changed fields with their previous values for the audit trail", () => {
    expect(buildCheckpointPatch(cp, form({ name: " Front Gate ", location_lat: "-24.7" }))).toEqual({
      ok: true, patch: { name: "Front Gate", location_lat: -24.7 }, previous: { name: "Main Gate", location_lat: -24.65 },
    });
  });
  it("requires a name", () => {
    expect(buildCheckpointPatch(cp, form({ name: "  " }))).toMatchObject({ ok: false });
  });
  it("rejects half-filled, out-of-range or 0,0 coordinates but allows clearing both", () => {
    for (const bad of [{ location_lat: "" }, { location_lat: "95" }, { location_lng: "200" }, { location_lat: "0", location_lng: "0" }]) {
      expect(buildCheckpointPatch(cp, form(bad))).toMatchObject({ ok: false });
    }
    expect(buildCheckpointPatch(cp, form({ location_lat: "", location_lng: "" }))).toMatchObject({ ok: true, patch: { location_lat: null, location_lng: null } });
  });
  it("replaces an NFC tag with a normalised ID but never removes an assigned tag", () => {
    expect(buildCheckpointPatch(cp, form({ nfc_tag_id: "04:DE:AD:BE:EF:00:11" }))).toMatchObject({ ok: true, patch: { nfc_tag_id: "04deadbeef0011" }, previous: { nfc_tag_id: "04a1b2c3" } });
    expect(buildCheckpointPatch(cp, form({ nfc_tag_id: "" }))).toMatchObject({ ok: false });
    expect(buildCheckpointPatch(cp, form({ nfc_tag_id: "not-a-tag" }))).toMatchObject({ ok: false });
  });
  it("defaults the datalog label when switched on and clears it when switched off", () => {
    expect(buildCheckpointPatch(cp, form({ data_log_enabled: true }))).toMatchObject({ ok: true, patch: { data_log_enabled: true, data_log_label: "Datalog" } });
    const on = { ...cp, data_log_enabled: true, data_log_label: "Meter" };
    expect(buildCheckpointPatch(on, { ...checkpointToForm(on), data_log_enabled: false })).toMatchObject({ ok: true, patch: { data_log_enabled: false, data_log_label: null, data_log_form_id: null } });
  });
});
