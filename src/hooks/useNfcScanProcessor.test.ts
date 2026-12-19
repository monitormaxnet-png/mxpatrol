import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ enqueue: vi.fn(), save: vi.fn(), success: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/useOfflineScanQueue", () => ({ useOfflineScanQueue: () => ({ enqueue: mocks.enqueue }) }));
vi.mock("@/lib/deviceScan", () => ({ saveDeviceScan: mocks.save }));
vi.mock("@/lib/deviceInfo", () => ({ getPatrolDeviceInfo: () => ({ deviceIdentifier: "device1", metadata: {} }) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), warning: vi.fn() } }));
import { useNfcScanProcessor } from "./useNfcScanProcessor";
import { readCheckpointCache, replaceCheckpointCache } from "@/lib/checkpointCache";
import { describeScanResult } from "@/lib/scanResult";

const checkpoint = { id: "cp1", name: "Gate", nfc_tag_id: "04:A2", patrol_id: null, site_id: "site1" };
const gps = { lat: -24.6, lng: 25.9, accuracy: 8 };
const accepted = { checkpoint, tagStatus: "registered", scanLogId: "scan1", structured: null };
function setup(isOnline: boolean, checkpoints = [checkpoint], companyId = "company1") {
  return renderHook(() => useNfcScanProcessor({ checkpoints, patrols: [], selectedGuardId: null, companyId, isOnline, onSuccess: mocks.success }));
}
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); mocks.save.mockResolvedValue(accepted); });
describe("RG360 recognition matrix", () => {
  it("registered online is verified by the server and seeds durable recognition", async () => {
    const { result } = setup(true, []);
    let scan: any;
    await act(async () => { scan = await result.current.processScan("04-A2", gps); });
    expect(scan.tagStatus).toBe("registered");
    expect(scan.pendingVerification).toBe(false);
    expect(readCheckpointCache("company1")[0].name).toBe("Gate");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
  it("registered offline with valid cache is registered and saved offline", async () => {
    replaceCheckpointCache("company1", [checkpoint]);
    const { result } = setup(false, []);
    let scan: any;
    await act(async () => { scan = await result.current.processScan("04-A2", gps); });
    expect(scan).toMatchObject({ tagStatus: "registered", savedOffline: true, pendingVerification: false, checkpointName: "Gate" });
    expect(mocks.enqueue).toHaveBeenCalledWith(expect.objectContaining({ tag_uid: "04a2", gps_lat: gps.lat, gps_lng: gps.lng, client_scan_id: expect.any(String), scanned_at: expect.any(String) }));
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("offline without a valid cache is pending, never unregistered", async () => {
    const { result } = setup(false);
    let scan: any;
    await act(async () => { scan = await result.current.processScan("04A2", gps); });
    expect(scan).toMatchObject({ pendingVerification: true, savedOffline: true, tagStatus: "pending_registration" });
    expect(scan.checkpoint).toBeUndefined();
    expect(describeScanResult({ code: "OFFLINE_PENDING" } as any)).toMatchObject({ uiState: "pending_verification", sound: "offline-queued", tone: "info" });
  });
  it("offline cache misses and another company's cache remain pending", async () => {
    replaceCheckpointCache("company2", [checkpoint]);
    const { result } = setup(false, []);
    await act(async () => { expect((await result.current.processScan("04a2", gps)).pendingVerification).toBe(true); });
  });
  it("only server-confirmed unknown tags become unregistered and clear stale identity", async () => {
    replaceCheckpointCache("company1", [checkpoint]);
    mocks.save.mockResolvedValue({ checkpoint: null, tagStatus: "pending_registration", scanLogId: "scan1", structured: { code: "UNREGISTERED_CHECKPOINT" } });
    const { result } = setup(true);
    let scan: any;
    await act(async () => { scan = await result.current.processScan("04a2", gps); });
    expect(scan.structured.code).toBe("UNREGISTERED_CHECKPOINT");
    expect(scan.checkpoint).toBeUndefined();
    expect(scan.checkpointName).toBeUndefined();
    expect(readCheckpointCache("company1")).toEqual([]);
  });
  it("registered tags at another location remain registered with live GPS preserved", async () => {
    const { result } = setup(true);
    const elsewhere = { lat: -21.1, lng: 27.5 };
    await act(async () => { expect((await result.current.processScan("04a2", elsewhere)).tagStatus).toBe("registered"); });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ gps_lat: elsewhere.lat, gps_lng: elsewhere.lng }));
  });
  it("failed network requests queue unverified tags without an unknown-tag alarm", async () => {
    mocks.save.mockRejectedValue(new Error("Network unavailable"));
    const { result } = setup(true, []);
    let scan: any;
    await act(async () => { scan = await result.current.processScan("04a2", gps); });
    expect(scan).toMatchObject({ valid: true, savedOffline: true, pendingVerification: true });
    expect(mocks.success).toHaveBeenCalledWith(scan);
    expect(readCheckpointCache("company1")).toEqual([]);
  });
  it("does not report saved offline when local storage rejects the scan", async () => {
    mocks.enqueue.mockImplementationOnce(() => { throw new Error("Storage full"); });
    const { result } = setup(false, []);
    let scan: any;
    await act(async () => { scan = await result.current.processScan("04a2", gps); });
    expect(scan.valid).toBe(false);
    expect(scan.savedOffline).not.toBe(true);
    expect(mocks.success).not.toHaveBeenCalled();
  });
});