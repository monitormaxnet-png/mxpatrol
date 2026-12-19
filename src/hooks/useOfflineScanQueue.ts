import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { saveDeviceScan } from "@/lib/deviceScan";
import { normalizeNfcUid } from "@/lib/nfcUid";
import { playFeedbackSound } from "@/lib/feedbackSound";
import { forgetCheckpointTag, rememberVerifiedCheckpoint } from "@/lib/checkpointCache";

export type QueuedScan = {
  id: string;
  guard_id: string | null;
  checkpoint_id: string | null;
  company_id: string;
  site_id?: string | null;
  scanned_at: string;
  tag_uid?: string | null;
  tag_status?: "registered" | "unregistered" | "pending_registration" | "rejected";
  gps_lat: number | null;
  gps_lng: number | null;
  gps_accuracy?: number | null;
  scanned_by?: string | null;
  user_id?: string | null;
  device_id?: string | null;
  device_identifier?: string | null;
  device_metadata?: Record<string, unknown>;
  face_verified?: boolean | null;
  face_confidence?: number | null;
  guard_name?: string | null;
  client_scan_id?: string | null;
  data_log_responses?: Record<string, unknown> | null;
};

const STORAGE_KEY = "offline_scan_queue";
const QUEUE_CHANGED = "mxpatrol-offline-scans-changed";
let syncInFlight: Promise<void> | null = null;
const describeError = (error: unknown) => {
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
};

function loadQueue(): QueuedScan[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveQueue(queue: QueuedScan[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  window.dispatchEvent(new Event(QUEUE_CHANGED));
}

export function useOfflineScanQueue() {
  const [queue, setQueue] = useState<QueuedScan[]>(loadQueue);
  const [syncing, setSyncing] = useState(false);

  const enqueue = useCallback((scan: Omit<QueuedScan, "id">) => {
    const id = crypto.randomUUID();
    const entry: QueuedScan = { ...scan, id, client_scan_id: scan.client_scan_id ?? id };
    // Persist synchronously: a storage failure must not claim that the scan is saved.
    saveQueue([...loadQueue(), entry]);
  }, []);

  const syncQueue = useCallback(async () => {
    if (syncInFlight) return syncInFlight;
    const pending = loadQueue();
    if (pending.length === 0 || !navigator.onLine) return;

    setSyncing(true);
    syncInFlight = (async () => {
    const completed = new Set<string>();

    for (const scan of pending) {
      try {
        const normalizedTagUid = scan.tag_uid ? normalizeNfcUid(scan.tag_uid) : null;
        // The device endpoint, not a session-dependent client lookup, verifies the UID.
        const checkpointId = scan.checkpoint_id;
        const siteId = scan.site_id ?? null;
        const tagStatus = scan.tag_status ?? "pending_registration";
        const savedScan = await saveDeviceScan({
          id: scan.id,
          guard_id: scan.guard_id,
          checkpoint_id: checkpointId,
          company_id: scan.company_id,
          site_id: siteId,
          scanned_at: scan.scanned_at,
          tag_uid: normalizedTagUid,
          tag_status: tagStatus,
          gps_lat: scan.gps_lat,
          gps_lng: scan.gps_lng,
          gps_accuracy: scan.gps_accuracy ?? null,
          scanned_by: scan.scanned_by ?? null,
          user_id: scan.user_id ?? scan.scanned_by ?? null,
          device_id: scan.device_id ?? null,
          device_identifier: scan.device_identifier ?? null,
          device_metadata: scan.device_metadata ?? {},
          face_verified: scan.face_verified ?? null,
          face_confidence: scan.face_confidence ?? null,
          client_scan_id: scan.client_scan_id ?? scan.id,
          is_offline_sync: true,
          data_log_responses: scan.data_log_responses ?? null,
        });

        if (savedScan.checkpoint && normalizedTagUid) {
          rememberVerifiedCheckpoint(scan.company_id, {
            ...savedScan.checkpoint,
            name: savedScan.checkpoint.name ?? "Registered checkpoint",
            nfc_tag_id: normalizedTagUid,
            patrol_id: null,
          });
        } else if (normalizedTagUid) {
          forgetCheckpointTag(scan.company_id, normalizedTagUid);
        }
        completed.add(scan.id);

        console.info("[Scan] Offline replay result", {
          clientScanId: scan.client_scan_id ?? scan.id,
          code: savedScan.structured?.code ?? null,
          duplicate: savedScan.structured?.duplicate ?? false,
          patrolSession: savedScan.structured?.patrol?.session_id ?? null,
        });

        console.info("[Scan] Inserted into scan_logs", {
          source: "offline-sync",
          companyId: scan.company_id,
          siteId,
          tagUid: normalizedTagUid,
          checkpointId: savedScan.checkpoint?.id ?? checkpointId,
          deviceIdentifier: scan.device_identifier ?? scan.device_id ?? null,
          latitude: scan.gps_lat,
          longitude: scan.gps_lng,
          scannedAt: scan.scanned_at,
        });      } catch (error) {
        console.warn(`[OfflineScanQueue] Scan sync failed ${describeError(error)}`);
      }
    }

    // Retain scans added while this batch was uploading.
    saveQueue(loadQueue().filter((scan) => !completed.has(scan.id)));

    const synced = completed.size;
    const failedCount = pending.length - synced;
    if (synced > 0) {
      playFeedbackSound("sync-complete");
      toast.success(`Synced ${synced} offline scan${synced > 1 ? "s" : ""}`);
    }
    if (failedCount > 0) {
      playFeedbackSound("error");
      toast.error(`${failedCount} scan${failedCount > 1 ? "s" : ""} failed to sync`);
    }
    })();
    try { await syncInFlight; }
    finally { syncInFlight = null; setSyncing(false); }
  }, []);

  useEffect(() => {
    const refresh = () => setQueue(loadQueue());
    window.addEventListener(QUEUE_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(QUEUE_CHANGED, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  // Auto-sync when coming back online
  useEffect(() => {
    const handler = () => syncQueue();
    window.addEventListener("online", handler);
    // Also try on mount
    syncQueue();
    return () => window.removeEventListener("online", handler);
  }, [syncQueue]);

  return { queue, enqueue, syncQueue, syncing, pendingCount: queue.length };
}
