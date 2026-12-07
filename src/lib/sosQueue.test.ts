import { describe, expect, it } from "vitest";
import { queuePendingSos, readPendingSos, readTrackedSos, removePendingSos, trackSos, untrackSos } from "./sosQueue";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("pending SOS queue (offline recovery)", () => {
  it("keeps one entry per emergency reference across retries", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: {} }, s);
    queuePendingSos({ sosEventId: "a", key: {}, lastError: "offline" }, s);
    const list = readPendingSos(s);
    expect(list).toHaveLength(1);
    expect(list[0].attempts).toBe(2);
    expect(list[0].lastError).toBe("offline");
  });
  it("removes an alert once the control room has it", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: {} }, s);
    removePendingSos("a", s);
    expect(readPendingSos(s)).toHaveLength(0);
  });
  it("never discards an unsent SOS after 24 hours", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: {} }, s, 0);
    expect(readPendingSos(s)).toHaveLength(1);
  });
  it("survives a restart (state is only in storage)", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: { keyCode: 1079 } }, s);
    expect(readPendingSos(s)[0].key).toEqual({ keyCode: 1079 });
  });
  it("tracks sent SOS for acknowledgement feedback until resolved", () => {
    const s = mem();
    trackSos("a", "sent", s, 1000);
    trackSos("a", "acknowledged", s, 2000);
    expect(readTrackedSos(s, 3000)).toEqual([{ sosEventId: "a", status: "acknowledged", sentAt: new Date(1000).toISOString() }]);
    untrackSos("a", s);
    expect(readTrackedSos(s, 3000)).toHaveLength(0);
  });
});
