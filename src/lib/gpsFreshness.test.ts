import { describe, expect, it } from "vitest";
import { gpsFreshness } from "./gpsFreshness";

const now = Date.parse("2026-12-20T09:00:00Z");
describe("live map GPS freshness", () => {
  it("is current within five minutes of the report", () => {
    expect(gpsFreshness("2026-12-20T08:55:00Z", now)).toBe("current");
  });
  it("is last known once the report is older", () => {
    expect(gpsFreshness("2026-12-20T08:42:29Z", now)).toBe("last_known");
    expect(gpsFreshness(null, now)).toBe("last_known");
  });
  it("is unavailable without coordinates", () => {
    expect(gpsFreshness("2026-12-20T08:59:00Z", now, false)).toBe("unavailable");
  });
});
