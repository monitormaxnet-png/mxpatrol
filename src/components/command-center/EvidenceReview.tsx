import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { evidenceStatus, incidentFromEvidence, incidentReference, type EvidenceDecision, type EvidenceKind, type EvidenceMedia } from '@/lib/evidenceReview';

const db = supabase as any;
export type EvidenceIncidentOption = { id: string; title?: string | null };
type RecordingMedia = EvidenceMedia & { storage_path?: string | null; filename?: string | null; duration_seconds?: number | null; gps_accuracy?: number | null; sites?: { name?: string | null } | null };

const botswanaDateTime = (iso?: string | null) => iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Gaborone', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' (Botswana)' : 'Capture time not recorded';
const gpsText = (media: { gps_lat?: number | null; gps_lng?: number | null; gps_accuracy?: number | null }) => media.gps_lat != null && media.gps_lng != null ? `GPS: ${media.gps_lat.toFixed(6)}, ${media.gps_lng.toFixed(6)}${media.gps_accuracy != null ? ` · ±${Math.round(media.gps_accuracy)} m` : ''}` : 'GPS not recorded';

// Decisions recorded since `sinceIso` for the company; row access stays with the database rules.
export function useEvidenceDecisions(companyId: string | null, sinceIso: string, pollMs: number) {
  return useQuery({
    queryKey: ['evidence_reviews', companyId, sinceIso],
    enabled: !!companyId,
    refetchInterval: pollMs,
    queryFn: async () => {
      const { data, error } = await db.from('evidence_reviews').select('media_id, incident_id, decision')
        .eq('company_id', companyId).gte('created_at', sinceIso).order('created_at', { ascending: false }).order('id').limit(1000);
      if (error) throw error;
      return (data ?? []) as EvidenceDecision[];
    },
  });
}

export function EvidenceActions({ media, kind, decisions, incidents, canReview }: { media: EvidenceMedia; kind: EvidenceKind; decisions: EvidenceDecision[]; incidents: EvidenceIncidentOption[]; canReview: boolean }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [incidentId, setIncidentId] = useState('');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', severity: 'medium', notes: '' });
  const status = evidenceStatus(media.id, decisions);
  const label = kind === 'photo' ? 'photo' : 'recording';

  const refresh = async () => {
    await Promise.all(['evidence_reviews', 'incident_evidence', 'incidents', 'assistant_owner_scoped_dashboard'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  };
  const record = async (decision: 'reviewed' | 'attached', targetIncidentId: string | null) => {
    if (!user?.id || !media.company_id) throw new Error('Sign in again to review evidence');
    const { error } = await db.from('evidence_reviews').insert({ company_id: media.company_id, media_id: media.id, incident_id: targetIncidentId, decision, decided_by: user.id });
    // A repeat of the same decision is already recorded, so it is not a failure.
    if (error && error.code !== '23505') throw new Error(error.code === '42501' ? 'Your account is not allowed to review evidence for this company.' : error.message);
  };
  const review = useMutation({ mutationFn: () => record('reviewed', null), onSuccess: refresh });
  const attach = useMutation({ mutationFn: () => record('attached', incidentId), onSuccess: async () => { setIncidentId(''); await refresh(); } });
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.from('incidents').insert(incidentFromEvidence(media, kind, form)).select('id').single();
      if (error || !data?.id) throw new Error(error?.message ?? 'The incident could not be created');
      try { await record('attached', data.id); } catch (linkError) {
        await refresh();
        throw new Error(`${incidentReference(data.id)} was created, but the ${label} was not attached: ${linkError instanceof Error ? linkError.message : 'unknown error'}. Attach it from the incident list.`);
      }
    },
    onSuccess: async () => { setCreating(false); setForm({ title: '', severity: 'medium', notes: '' }); await refresh(); },
  });
  const busy = review.isPending || attach.isPending || create.isPending;
  const failure = review.error ?? attach.error ?? create.error;
  const statusText = status.state === 'pending' ? 'Pending review' : status.state === 'reviewed' ? 'Reviewed · not in an incident' : `Attached to ${status.incidentIds.map(incidentReference).join(', ')}`;
  const available = incidents.filter((incident) => !status.incidentIds.includes(incident.id));

  return <div className='mt-3 space-y-2 border-t border-white/10 pt-3 text-xs'>
    <p className={status.state === 'pending' ? 'font-bold text-amber-300' : 'font-bold text-emerald-300'}>{statusText}</p>
    {canReview ? <>
      <div className='flex flex-wrap items-center gap-2'>
        <Select value={incidentId} onValueChange={setIncidentId} disabled={busy || !available.length}>
          <SelectTrigger aria-label={`Incident for this ${label}`} className='h-9 w-full max-w-[16rem] border-white/10 bg-slate-950 text-xs text-slate-100'><SelectValue placeholder={available.length ? 'Select open incident' : 'No open incidents'} /></SelectTrigger>
          <SelectContent>{available.map((incident) => <SelectItem key={incident.id} value={incident.id}>{incidentReference(incident.id)} · {incident.title ?? 'Incident'}</SelectItem>)}</SelectContent>
        </Select>
        <Button size='sm' variant='outline' disabled={busy || !incidentId} onClick={() => attach.mutate()}>Attach to incident</Button>
      </div>
      <div className='flex flex-wrap gap-2'>
        <Button size='sm' variant='outline' disabled={busy} onClick={() => { create.reset(); setCreating(true); }}>Create incident</Button>
        {status.state === 'pending' ? <Button size='sm' variant='outline' disabled={busy} onClick={() => review.mutate()}>Mark reviewed</Button> : null}
        {busy ? <Loader2 className='h-4 w-4 animate-spin text-slate-400' /> : null}
      </div>
    </> : <p className='text-slate-400'>Only admins and supervisors can review evidence.</p>}
    {failure && !creating ? <p role='alert' className='text-rose-300'>{failure.message}</p> : null}
    <Dialog open={creating} onOpenChange={(open) => { if (!create.isPending) setCreating(open); }}><DialogContent className='max-w-md border-white/10 bg-slate-950 text-white'>
      <DialogTitle>Create incident from this {label}</DialogTitle>
      <DialogDescription>The {label} is attached to the new incident. Its original file, time, GPS and device details are kept unchanged.</DialogDescription>
      <form className='space-y-3' onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
        <Input aria-label='Incident title' placeholder='Incident title' value={form.title} maxLength={120} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} className='border-white/10 bg-slate-900 text-white' />
        <Select value={form.severity} onValueChange={(severity) => setForm((prev) => ({ ...prev, severity }))}>
          <SelectTrigger aria-label='Incident severity' className='border-white/10 bg-slate-900 text-white'><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value='low'>Low</SelectItem><SelectItem value='medium'>Medium</SelectItem><SelectItem value='high'>High</SelectItem><SelectItem value='critical'>Critical</SelectItem></SelectContent>
        </Select>
        <Textarea aria-label='Incident notes' placeholder='Notes (optional)' value={form.notes} maxLength={1000} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} className='border-white/10 bg-slate-900 text-white' />
        {create.error ? <p role='alert' className='text-sm text-rose-300'>{create.error.message}</p> : null}
        <div className='flex justify-end gap-2'>
          <Button type='button' variant='outline' disabled={create.isPending} onClick={() => setCreating(false)}>Cancel</Button>
          <Button type='submit' disabled={create.isPending || !form.title.trim()}>{create.isPending ? 'Creating...' : 'Create and attach'}</Button>
        </div>
      </form>
    </DialogContent></Dialog>
  </div>;
}

function useSignedEvidenceUrl(companyId: string | null, mediaId: string, path?: string | null, enabled = true) {
  return useQuery({
    queryKey: ['control_room_evidence_url', companyId, mediaId, path],
    enabled: enabled && !!companyId && !!path,
    staleTime: 8 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('incident-reports').createSignedUrl(path!, 600);
      if (error || !data?.signedUrl) throw new Error('Evidence unavailable');
      return data.signedUrl;
    },
  });
}

export function RecordingEventCard({ recording, companyId, deviceName, actions }: { recording: RecordingMedia; companyId: string | null; deviceName: string; actions?: ReactNode }) {
  const [wanted, setWanted] = useState(false);
  const allowed = !!companyId && recording.company_id === companyId;
  const audio = useSignedEvidenceUrl(companyId, recording.id, recording.storage_path, allowed && wanted);
  if (!allowed) return null;
  return <div className='rounded-xl border border-white/10 bg-slate-950/70 p-3'>
    <div className='min-w-0 space-y-1 text-xs text-slate-400'>
      <p className='break-words font-bold text-slate-100'>{deviceName}</p>
      <p>Site: {recording.sites?.name ?? 'Not recorded'}</p>
      <p>{botswanaDateTime(recording.captured_at ?? recording.created_at)}{recording.duration_seconds != null ? ` · ${recording.duration_seconds}s` : ''}</p>
      <p>{gpsText(recording)}</p>
    </div>
    <div className='mt-2'>
      {audio.data ? <audio controls autoPlay src={audio.data} className='h-9 w-full' aria-label={`Recording from ${deviceName}`} />
        : <Button size='sm' variant='outline' disabled={audio.isFetching} onClick={() => { setWanted(true); if (audio.isError) void audio.refetch(); }}>{audio.isFetching ? 'Loading...' : audio.isError ? 'Recording unavailable · Retry' : 'Play recording'}</Button>}
    </div>
    {actions}
  </div>;
}

// Evidence a controller attached to one incident: photos open full size, recordings play in place.
export function IncidentEvidence({ incidentId, companyId }: { incidentId: string; companyId?: string | null }) {
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const evidence = useQuery({
    queryKey: ['incident_evidence', incidentId],
    enabled: !!incidentId,
    queryFn: async () => {
      let query = db.from('evidence_reviews')
        .select('id, created_at, incident_report_photos(id, company_id, storage_path, media_type, filename, captured_at, device_identifier, duration_seconds, gps_lat, gps_lng, gps_accuracy)')
        .eq('incident_id', incidentId).eq('decision', 'attached');
      if (companyId) query = query.eq('company_id', companyId);
      const { data, error } = await query.order('created_at').order('id').limit(100);
      if (error) throw error;
      const rows = ((data ?? []) as any[]).map((row) => row.incident_report_photos).filter((media) => media?.storage_path);
      if (!rows.length) return [];
      const signed = await supabase.storage.from('incident-reports').createSignedUrls(rows.map((media) => media.storage_path), 1200);
      return rows.map((media, index) => ({ ...media, signed_url: signed.data?.[index]?.signedUrl ?? null }));
    },
  });
  if (evidence.isLoading) return <p className='text-xs text-slate-400'>Loading attached evidence...</p>;
  if (evidence.isError) return <p role='alert' className='text-xs text-rose-300'>Attached evidence could not be loaded.</p>;
  if (!evidence.data?.length) return <p className='text-xs text-slate-400'>No photos or recordings have been attached by a controller.</p>;
  return <div className='space-y-2'>
    <p className='text-xs font-bold text-slate-200'>Attached evidence ({evidence.data.length})</p>
    <div className='flex flex-wrap gap-3'>
      {evidence.data.map((media) => {
        const isAudio = media.media_type === 'audio';
        const details = <div className='space-y-0.5 text-[11px] text-slate-400'><p className='text-slate-200'>{isAudio ? 'Recording' : 'Photo'} · {media.device_identifier ?? 'Device not recorded'}</p><p>{botswanaDateTime(media.captured_at)}</p><p>{gpsText(media)}</p></div>;
        return <div key={media.id} className='w-full max-w-[16rem] rounded-lg border border-white/10 bg-slate-950/70 p-2'>
          {!media.signed_url ? <p className='text-xs text-slate-400'>Evidence file unavailable</p>
            : isAudio ? <audio controls preload='none' src={media.signed_url} className='h-9 w-full' aria-label='Attached recording' />
            : <button type='button' aria-label='View attached photo' onClick={() => setOpenUrl(media.signed_url)} className='overflow-hidden rounded-md border border-cyan-400/20'><img src={media.signed_url} alt='Attached evidence photo' className='h-24 w-24 object-cover' /></button>}
          {details}
        </div>;
      })}
    </div>
    <Dialog open={!!openUrl} onOpenChange={(open) => { if (!open) setOpenUrl(null); }}><DialogContent className='max-w-3xl border-white/10 bg-slate-950 text-white'>
      <DialogTitle>Attached Photo</DialogTitle><DialogDescription>Original field evidence attached to this incident.</DialogDescription>
      {openUrl ? <img src={openUrl} alt='Full attached photo' className='max-h-[70vh] w-full object-contain' /> : null}
    </DialogContent></Dialog>
  </div>;
}
