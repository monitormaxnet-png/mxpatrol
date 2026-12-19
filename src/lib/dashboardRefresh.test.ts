import { describe, expect, it } from 'vitest';
import { allDashboardRefreshQueryKeys, realtimeQueryKeys } from './dashboardRefresh';

describe('Control Room event refresh', () => {
  it('refreshes both photo and recording views on field media events', () => {
    expect(realtimeQueryKeys.incident_report_photos).toEqual(['dashboard_incident_photo_activity', 'dashboard_recording_activity', 'evidence_reviews']);
  });
  it('refreshes datalog views and the owner-selected company panel', () => {
    expect(realtimeQueryKeys.data_log_submissions).toContain('assistant_data_log_submissions');
    expect(realtimeQueryKeys.data_log_submissions).toContain('assistant_owner_scoped_dashboard');
  });
  it('refreshes owner-scoped SOS and NFC views without removing pending-tag refreshes', () => {
    expect(realtimeQueryKeys.alerts).toContain('assistant_owner_scoped_dashboard');
    expect(realtimeQueryKeys.scan_logs).toContain('assistant_owner_scoped_dashboard');
    expect(realtimeQueryKeys.scan_logs).toContain('pending_unregistered_checkpoints');
  });
  it('includes media and datalogs in reconnect and visible-tab recovery, without duplicate refresh keys', () => {
    expect(allDashboardRefreshQueryKeys).toContain('dashboard_incident_photo_activity');
    expect(allDashboardRefreshQueryKeys).toContain('dashboard_recording_activity');
    expect(allDashboardRefreshQueryKeys).toContain('assistant_data_log_submissions');
    expect(new Set(allDashboardRefreshQueryKeys).size).toBe(allDashboardRefreshQueryKeys.length);
  });
});