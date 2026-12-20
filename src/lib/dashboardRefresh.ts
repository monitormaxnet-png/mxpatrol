// Maps each realtime-watched table to the dashboard query keys it refreshes.
// Row events are wake-ups only; queries refetch with their existing access controls.
export const realtimeQueryKeys: Record<string, string[]> = {
  alerts: ["alerts", "dashboard_sos_alerts", "assistant_owner_scoped_dashboard"],
  // Review decisions refresh with the media so pending flags recover after a reconnect.
  incident_report_photos: ["dashboard_incident_photo_activity", "dashboard_recording_activity", "evidence_reviews"],
  data_log_submissions: ["assistant_data_log_submissions", "assistant_owner_scoped_dashboard"],
  scan_logs: [
    "scan_logs",
    "live_patrol_scans",
    "session_scan_logs",
    "pending_unregistered_checkpoints",
    "pending_nfc_tags_count",
    "patrol_scans_today",
    "dashboard_scan_count_today",
    "dashboard_period_scans",
    "device_trails",
    "scan_map_events",
    "assistant_owner_scoped_dashboard",
  ],
  incidents: ["incidents", "assistant_owner_scoped_dashboard"],
  patrols: ["patrols"],
  guards: ["guards"],
  devices: ["devices", "device_positions", "assistant_owner_scoped_dashboard"],
  pending_nfc_tags: ["pending_nfc_tags", "pending_nfc_tags_count", "pending_unregistered_checkpoints"],
  checkpoints: ["checkpoints"],
};

export const allDashboardRefreshQueryKeys: string[] = Array.from(new Set(Object.values(realtimeQueryKeys).flat()));
