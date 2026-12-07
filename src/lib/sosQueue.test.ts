import { describe, expect, it } from "vitest";
import { queuePendingSos, readPendingSos, removePendingSos } from "./sosQueue";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("pending SOS queue", () => {
  it("keeps one entry per emergency reference across retries", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: {} }, s);
    queuePendingSos({ sosEventId: "a", key: {} }, s);
    const list = readPendingSos(s);
    expect(list).toHaveLength(1);
    expect(list[0].attempts).toBe(2);
  });
  it("removes an alert once the control room has it", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: {} }, s);
    removePendingSos("a", s);
    expect(readPendingSos(s)).toHaveLength(0);
  });
  it("drops alerts older than 24 hours", () => {
    const s = mem();
    queuePendingSos({ sosEventId: "a", key: {} }, s, 0);
    expect(readPendingSos(s, 25 * 60 * 60 * 1000)).toHaveLength(0);
  });
});
