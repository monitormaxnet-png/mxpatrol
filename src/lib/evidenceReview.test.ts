import { describe, expect, it } from 'vitest';
import { evidenceStatus, incidentFromEvidence, pendingEvidenceCount, type EvidenceDecision } from './evidenceReview';

const decisions: EvidenceDecision[] = [
  { media_id: 'photo-1', incident_id: 'incident-a', decision: 'attached' },
  { media_id: 'audio-1', incident_id: 'incident-a', decision: 'attached' },
  { media_id: 'photo-2', incident_id: null, decision: 'reviewed' },
];

describe('Control Room evidence review', () => {
  it('keeps evidence pending until a controller reviews or attaches it', () => {
    expect(evidenceStatus('photo-3', decisions).state).toBe('pending');
    expect(pendingEvidenceCount([{ id: 'photo-1' }, { id: 'photo-2' }, { id: 'photo-3' }], decisions)).toBe(1);
  });
  it('marks evidence reviewed without linking it to an incident', () => {
    expect(evidenceStatus('photo-2', decisions)).toEqual({ state: 'reviewed', incidentIds: [] });
  });
  it('allows several photos and recordings on the same incident', () => {
    expect(evidenceStatus('photo-1', decisions).incidentIds).toEqual(['incident-a']);
    expect(evidenceStatus('audio-1', decisions).incidentIds).toEqual(['incident-a']);
  });
  it('creates the incident from the evidence capture time, GPS, site and device', () => {
    const media = { id: 'photo-3', company_id: 'company-a', site_id: 'site-a', device_identifier: 'RG360-1', captured_at: '2026-12-19T08:00:00Z', gps_lat: -24.66, gps_lng: 25.99 };
    expect(incidentFromEvidence(media, 'photo', { title: ' Broken gate ', severity: 'high', notes: '' })).toMatchObject({
      company_id: 'company-a', site_id: 'site-a', device_identifier: 'RG360-1', title: 'Broken gate', severity: 'high',
      location_lat: -24.66, location_lng: 25.99, event_occurred_at: '2026-12-19T08:00:00Z',
    });
    expect(() => incidentFromEvidence(media, 'photo', { title: ' ', severity: 'high', notes: '' })).toThrow('Enter an incident title');
  });
});
