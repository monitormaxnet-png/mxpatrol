// Controller decisions about field evidence. A photo or recording stays pending until a
// controller marks it reviewed or attaches it to an incident; nothing becomes an incident by itself.
export type EvidenceDecision = { media_id: string; incident_id: string | null; decision: 'reviewed' | 'attached' };
export type EvidenceKind = 'photo' | 'recording';
export type EvidenceMedia = {
  id: string; company_id?: string | null; site_id?: string | null; device_identifier?: string | null;
  captured_at?: string | null; created_at?: string | null; gps_lat?: number | null; gps_lng?: number | null;
};
export type EvidenceState = 'pending' | 'reviewed' | 'attached';

export function evidenceStatus(mediaId: string, decisions: EvidenceDecision[]): { state: EvidenceState; incidentIds: string[] } {
  const own = decisions.filter((row) => row.media_id === mediaId);
  const incidentIds = [...new Set(own.filter((row) => row.decision === 'attached' && row.incident_id).map((row) => row.incident_id as string))];
  if (incidentIds.length) return { state: 'attached', incidentIds };
  return { state: own.length ? 'reviewed' : 'pending', incidentIds };
}

export function pendingEvidenceCount(items: Array<{ id: string }>, decisions: EvidenceDecision[]): number {
  const decided = new Set(decisions.map((row) => row.media_id));
  return items.filter((item) => !decided.has(item.id)).length;
}

export const incidentReference = (id: string) => `INC-${id.slice(0, 6).toUpperCase()}`;

// The new incident copies the evidence's own site, device, capture time and GPS; the evidence row is never edited.
export function incidentFromEvidence(media: EvidenceMedia, kind: EvidenceKind, form: { title: string; severity: string; notes: string }) {
  const title = form.title.trim();
  if (!title) throw new Error('Enter an incident title');
  if (!media.company_id) throw new Error('Evidence company is not recorded');
  return {
    company_id: media.company_id,
    site_id: media.site_id ?? null,
    device_identifier: media.device_identifier ?? null,
    title,
    description: form.notes.trim() || `Created from a ${kind} reviewed in the Control Room.`,
    severity: form.severity,
    location_lat: media.gps_lat ?? null,
    location_lng: media.gps_lng ?? null,
    event_occurred_at: media.captured_at ?? media.created_at ?? null,
  };
}
