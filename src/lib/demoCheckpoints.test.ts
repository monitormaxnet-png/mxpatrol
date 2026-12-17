import { describe, expect, it } from "vitest";
import { buildDemoRelocationPayload, isValidCoordinate } from "./demoCheckpoints";

describe("demo checkpoint relocation", () => {
  it("requires at least one selected checkpoint", () => {
    expect(buildDemoRelocationPayload([])).toMatchObject({ ok: false });
  });

  it("keeps GPS mandatory: blank, zero or out-of-range coordinates are refused", () => {
    expect(buildDemoRelocationPayload([{ checkpoint_id: "a", lat: "", lng: "25.9" }])).toMatchObject({ ok: false });
    expect(buildDemoRelocationPayload([{ checkpoint_id: "a", lat: 0, lng: 0 }])).toMatchObject({ ok: false });
    expect(isValidCoordinate(-91, 25)).toBe(false);
    expect(isValidCoordinate(-24.6, 181)).toBe(false);
  });

  it("refuses the whole batch when one checkpoint has no valid position", () => {
    const result = buildDemoRelocationPayload([
      { checkpoint_id: "a", lat: "-24.6479", lng: "25.9147" },
      { checkpoint_id: "b", lat: "abc", lng: "25.9147" },
    ]);
    expect(result.ok).toBe(false);
  });

  it("sends checkpoint ids with numeric coordinates only", () => {
    expect(buildDemoRelocationPayload([{ checkpoint_id: "a", lat: "-24.6479", lng: "25.9147" }])).toEqual({
      ok: true,
      updates: [{ checkpoint_id: "a", lat: -24.6479, lng: 25.9147 }],
    });
  });
});
