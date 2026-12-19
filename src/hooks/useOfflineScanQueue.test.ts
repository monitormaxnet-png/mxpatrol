import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/deviceScan", () => ({ saveDeviceScan: mocks.save }));
vi.mock("@/lib/feedbackSound", () => ({ playFeedbackSound: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { useOfflineScanQueue } from "./useOfflineScanQueue";
import { readCheckpointCache } from "@/lib/checkpointCache";
const scan = { guard_id: null, checkpoint_id: null, company_id: "company1", tag_uid: "04:A2", tag_status: "pending_registration" as const, scanned_at: "2026-12-19T08:00:00Z", gps_lat: -24.6, gps_lng: 25.9, device_identifier: "device1", client_scan_id: "client1" };
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); Object.defineProperty(navigator, "onLine", { configurable: true, value: false }); });
describe("offline server verification", () => {
  it("reconnect verifies pending tags directly through the device endpoint and retains original evidence", async () => {
    mocks.save.mockResolvedValue({ checkpoint: { id: "cp1", name: "Gate", site_id: "site1" }, tagStatus: "registered" });
    const { result } = renderHook(useOfflineScanQueue);
    act(() => result.current.enqueue(scan));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ client_scan_id: "client1", tag_uid: "04a2", scanned_at: scan.scanned_at, gps_lat: scan.gps_lat, gps_lng: scan.gps_lng, is_offline_sync: true }));
    expect(readCheckpointCache("company1")[0].id).toBe("cp1");
  });
  it("failed verification stays queued and does not seed recognition", async () => {
    mocks.save.mockRejectedValue(new Error("Offline"));
    const { result } = renderHook(useOfflineScanQueue);
    act(() => result.current.enqueue(scan));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await act(async () => { await result.current.syncQueue(); });
    expect(result.current.pendingCount).toBe(1);
    expect(readCheckpointCache("company1")).toEqual([]);
  });
  it("concurrent hooks send once and retain scans arriving during an upload", async () => {
    let finish!: (value: any) => void;
    mocks.save.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const first = renderHook(useOfflineScanQueue);
    const second = renderHook(useOfflineScanQueue);
    act(() => first.result.current.enqueue(scan));
    expect(second.result.current.pendingCount).toBe(1);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    let one!: Promise<void>, two!: Promise<void>;
    act(() => { one = first.result.current.syncQueue(); two = second.result.current.syncQueue(); });
    act(() => second.result.current.enqueue({ ...scan, client_scan_id: "client2" }));
    await act(async () => { finish({ checkpoint: null, tagStatus: "unregistered" }); await Promise.all([one, two]); });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(first.result.current.queue).toHaveLength(1);
    expect(first.result.current.queue[0].client_scan_id).toBe("client2");
  });
});