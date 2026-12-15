import { describe, expect, it } from "vitest";
import { mapPollInterval } from "@/hooks/useDeviceMapData";

describe("live map fallback polling", () => {
  it("polls slowly while the realtime channel delivers updates", () => {
    expect(mapPollInterval(true)).toBe(60_000);
  });

  it("returns to the 15 second cadence when realtime is disconnected", () => {
    expect(mapPollInterval(false)).toBe(15_000);
  });
});
