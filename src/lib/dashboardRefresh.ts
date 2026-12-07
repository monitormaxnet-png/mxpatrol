// Maps each realtime-watched table to the dashboard query keys it refreshes.
// Mirrors the table set used before the presentation release; adds no new subscriptions.
export const realtimeQueryKeys: Record<string, string[]> = {
  alerts: ["alerts"],
  scan_logs: [
    "scan_logs",
    "live_patrol_scans",
    "session_scan_logs",
    "pending_unregistered_checkpoints",
    "pending_nfc_tags_count",
    "patrol_scans_today",
    "dashboard_scan_count_today",
    "device_trails",
    "scan_map_events",
  ],
  incidents: ["incidents"],
  patrols: ["patrols"],
  guards: ["guards"],
  devices: ["devices", "device_positions"],
  pending_nfc_tags: ["pending_nfc_tags", "pending_nfc_tags_count", "pending_unregistered_checkpoints"],
  checkpoints: ["checkpoints"],
};

export const allDashboardRefreshQueryKeys: string[] = Array.from(new Set(Object.values(realtimeQueryKeys).flat()));
