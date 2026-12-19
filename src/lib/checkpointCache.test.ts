import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetCheckpointTag, readCheckpointCache, rememberVerifiedCheckpoint, replaceCheckpointCache } from "./checkpointCache";

const checkpoint = { id: "cp1", name: "Gate", nfc_tag_id: "04:A2", patrol_id: null };
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
describe("durable checkpoint recognition", () => {
  it("restores a registered checkpoint after reload with normalized UID intact", () => {
    replaceCheckpointCache("company1", [checkpoint]);
    expect(readCheckpointCache("company1")).toEqual([checkpoint]);
  });
  it("never shares checkpoints across companies", () => {
    rememberVerifiedCheckpoint("company1", checkpoint);
    expect(readCheckpointCache("company2")).toEqual([]);
    expect(readCheckpointCache(null)).toEqual([]);
  });
  it("treats malformed and expired storage as unavailable", () => {
    localStorage.setItem("mxpatrol_checkpoints_cache_company1", "broken");
    expect(readCheckpointCache("company1")).toEqual([]);
    replaceCheckpointCache("company1", [checkpoint]);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 86400000);
    expect(readCheckpointCache("company1")).toEqual([]);
  });
  it("replaces removed tags only after a successful snapshot", () => {
    replaceCheckpointCache("company1", [checkpoint]);
    replaceCheckpointCache("company1", []);
    expect(readCheckpointCache("company1")).toEqual([]);
  });
  it("deduplicates confirmed tags and removes server-confirmed unknown tags", () => {
    rememberVerifiedCheckpoint("company1", checkpoint);
    rememberVerifiedCheckpoint("company1", { ...checkpoint, nfc_tag_id: "04a2", name: "New Gate" });
    expect(readCheckpointCache("company1")).toHaveLength(1);
    forgetCheckpointTag("company1", "04-A2");
    expect(readCheckpointCache("company1")).toEqual([]);
  });
  it("preserves offline datalog and patrol metadata after sparse scan confirmations", () => {
    replaceCheckpointCache("company1", [{ ...checkpoint, patrol_id: "patrol1", data_log_enabled: true, data_log_label: "Meter reading" }]);
    rememberVerifiedCheckpoint("company1", checkpoint);
    expect(readCheckpointCache("company1")[0]).toMatchObject({ patrol_id: "patrol1", data_log_enabled: true, data_log_label: "Meter reading" });
    replaceCheckpointCache("company1", [{ ...checkpoint, data_log_enabled: false, data_log_label: null }]);
    expect(readCheckpointCache("company1")[0].data_log_enabled).toBe(false);
  });
});