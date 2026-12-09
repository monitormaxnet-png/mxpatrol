import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pause, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { isScopedVoiceInsert, nextVoiceQueue, rememberHandled } from '@/lib/voicePlaybackQueue';

type Row = { id: string; created_at?: string | null; captured_at?: string | null; device_identifier?: string | null; site_id?: string | null; storage_path?: string | null; media_type?: string | null; sos_event_id?: string | null };
type Status = 'pending' | 'playing' | 'played' | 'skipped' | 'blocked' | 'error';

const POLL_MS = 60_000;
const HANDLED_KEY = 'mxpatrol_voice_autoplay_handled';
const ENABLED_KEY = 'mxpatrol_voice_autoplay_enabled';
const LOCK_KEY = 'mxpatrol_voice_autoplay_lock';
const TAB_ID = Math.random().toString(36).slice(2);
const readHandled = (): string[] => { try { return JSON.parse(localStorage.getItem(HANDLED_KEY) || '[]'); } catch { return []; } };

/** Only one dashboard tab per browser plays audio: a short-lived lock renewed by the playing tab. */
function claimTab(): boolean {
  try {
    const lock = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null') as { id: string; at: number } | null;
    if (lock && lock.id !== TAB_ID && Date.now() - lock.at < 15_000) return false;
    localStorage.setItem(LOCK_KEY, JSON.stringify({ id: TAB_ID, at: Date.now() }));
    return true;
  } catch { return true; }
}

export default function GuardVoiceAutoPlayer({ companyId, siteId, siteName }: { companyId: string | null; siteId: string | null; siteName: (id?: string | null) => string }) {
  const [sessionStart] = useState(() => Date.now());
  const [enabled, setEnabled] = useState(() => localStorage.getItem(ENABLED_KEY) !== 'false');
  const [queue, setQueue] = useState<Row[]>([]);
  const [current, setCurrent] = useState<Row | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [paused, setPaused] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const recent = useQuery({
    queryKey: ['voice_autoplay_recent', companyId, siteId, sessionStart],
    enabled: !!companyId,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      let q = (supabase as any).from('incident_report_photos')
        .select('id, created_at, captured_at, device_identifier, site_id, storage_path, media_type, sos_event_id')
        .eq('company_id', companyId).eq('media_type', 'audio')
        .gte('created_at', new Date(sessionStart).toISOString())
        .order('created_at', { ascending: true }).limit(50);
      if (siteId) q = q.eq('site_id', siteId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const refetchRef = useRef(recent.refetch);
  refetchRef.current = recent.refetch;
  useEffect(() => {
    if (!companyId) return;
    let timer: number | undefined;
    let subscribed = false;
    const refresh = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void refetchRef.current();
      }, 150);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    const channel = supabase
      .channel(`voice-recordings-${companyId}-${siteId ?? 'all'}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'incident_report_photos', filter: `company_id=eq.${companyId}` }, payload => {
        if (isScopedVoiceInsert(payload.new, companyId, siteId)) refresh();
      })
      .subscribe(state => {
        if (state === 'SUBSCRIBED') {
          // Refetch on connection/reconnection to recover events missed during the initial fetch or disconnect.
          subscribed = true;
          refresh();
        } else if (subscribed && state === 'CHANNEL_ERROR') {
          // The visible-tab fallback remains active while realtime reconnects.
          subscribed = false;
        }
      });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [companyId, siteId]);

  useEffect(() => {
    if (!recent.data) return;
    const handled = new Set(readHandled());
    if (current) handled.add(current.id);
    setQueue((q) => nextVoiceQueue(recent.data, sessionStart, handled, q));
  }, [recent.data, sessionStart, current]);

  const finish = (row: Row, s: Status) => {
    localStorage.setItem(HANDLED_KEY, JSON.stringify(rememberHandled(readHandled(), row.id)));
    setStatus(s);
    audioRef.current = null;
    setPaused(false);
    window.setTimeout(() => setCurrent((c) => (c?.id === row.id ? null : c)), s === 'played' ? 4000 : 1500);
  };

  const play = async (row: Row) => {
    audioRef.current?.pause();
    setCurrent(row); setStatus('pending'); setPaused(false);
    const { data } = row.storage_path ? await supabase.storage.from('incident-reports').createSignedUrl(row.storage_path, 600) : { data: null };
    if (!data?.signedUrl) return finish(row, 'error');
    const audio = new Audio(data.signedUrl);
    audioRef.current = audio;
    audio.onended = () => finish(row, 'played');
    audio.onerror = () => finish(row, 'error');
    try { await audio.play(); setStatus('playing'); }
    catch { setStatus('blocked'); } // browser autoplay restriction: wait for Enable Audio
  };

  // Start the next queued recording when idle (sequential, no overlap).
  useEffect(() => {
    if (!enabled || current || !queue.length) return;
    if (!claimTab()) return;
    const [next, ...rest] = queue;
    if (readHandled().includes(next.id)) { setQueue(rest); return; }
    setQueue(rest);
    void play(next);
  }, [enabled, current, queue]);

  // Renew the tab lock while playing.
  useEffect(() => {
    if (status !== 'playing') return;
    const t = window.setInterval(claimTab, 5000);
    return () => window.clearInterval(t);
  }, [status]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const toggleEnabled = () => {
    const next = !enabled;
    setEnabled(next); localStorage.setItem(ENABLED_KEY, String(next));
    if (!next && current && audioRef.current) { audioRef.current.pause(); finish(current, 'skipped'); }
  };
  const enableAudio = async () => { if (audioRef.current) { try { await audioRef.current.play(); setStatus('playing'); } catch { setStatus('blocked'); } } };
  const togglePause = () => { const a = audioRef.current; if (!a) return; if (a.paused) { void a.play(); setPaused(false); } else { a.pause(); setPaused(true); } };
  const skip = () => { if (current) { audioRef.current?.pause(); finish(current, 'skipped'); } };
  const replay = () => { if (current) void play(current); };

  const label: Record<Status, string> = { pending: 'Pending', playing: paused ? 'Paused' : 'Playing', played: 'Played', skipped: 'Skipped', blocked: 'Audio blocked', error: 'Playback failed' };
  return (
    <div className='mt-3 rounded-lg border border-cyan-400/20 bg-black/30 p-2 text-xs text-slate-300'>
      <div className='flex items-center justify-between gap-2'>
        <span className='text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400'>Auto playback{queue.length ? ` · ${queue.length} waiting` : ''}</span>
        <button type='button' onClick={toggleEnabled} aria-pressed={enabled} className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${enabled ? 'border-cyan-400/40 text-cyan-300' : 'border-white/10 text-slate-500'}`}>
          {enabled ? <Volume2 className='h-3 w-3' /> : <VolumeX className='h-3 w-3' />} {enabled ? 'On' : 'Off'}
        </button>
      </div>
      {current && status ? <div className='mt-2 flex items-center gap-2'>
        <div className='min-w-0 flex-1'>
          <p className='truncate text-slate-100'>{current.sos_event_id ? 'SOS · ' : ''}{current.device_identifier ?? 'RG360 device'} · {siteName(current.site_id)}</p>
          <p className='text-[10px] text-slate-500'>{new Date(current.captured_at ?? current.created_at ?? Date.now()).toLocaleTimeString()} · <span className={status === 'error' || status === 'blocked' ? 'text-rose-300' : 'text-cyan-300'}>{label[status]}</span></p>
        </div>
        {status === 'blocked' ? <button type='button' onClick={enableAudio} className='rounded-md bg-cyan-500/20 px-2 py-1 text-[10px] font-bold uppercase text-cyan-200'>Enable Audio</button> : <>
          <button type='button' aria-label={paused ? 'Resume' : 'Pause'} onClick={togglePause} disabled={status !== 'playing'} className='rounded p-1 hover:bg-white/10 disabled:opacity-40'>{paused ? <Play className='h-3.5 w-3.5' /> : <Pause className='h-3.5 w-3.5' />}</button>
          <button type='button' aria-label='Replay' onClick={replay} className='rounded p-1 hover:bg-white/10'><RotateCcw className='h-3.5 w-3.5' /></button>
          <button type='button' aria-label='Skip' onClick={skip} disabled={status !== 'playing' && status !== 'pending'} className='rounded p-1 hover:bg-white/10 disabled:opacity-40'><SkipForward className='h-3.5 w-3.5' /></button>
        </>}
      </div> : null}
    </div>
  );
}
