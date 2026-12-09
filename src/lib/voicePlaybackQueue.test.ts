import { describe, expect, it } from 'vitest';
import { isScopedVoiceInsert, nextVoiceQueue, rememberHandled } from './voicePlaybackQueue';

const start = Date.parse('2026-12-09T10:00:00Z');
describe('guard voice auto-playback queue', () => {
  it('never queues recordings from before sign-in', () => {
    expect(nextVoiceQueue([{ id: 'old', created_at: '2026-12-09T09:59:00Z' }], start, new Set(), [])).toEqual([]);
  });
  it('does not replay already played or skipped recordings', () => {
    expect(nextVoiceQueue([{ id: 'a', created_at: '2026-12-09T10:01:00Z' }], start, new Set(['a']), [])).toEqual([]);
  });
  it('does not queue the same recording twice on repeated refreshes', () => {
    const row = { id: 'a', created_at: '2026-12-09T10:01:00Z' };
    expect(nextVoiceQueue([row], start, new Set(), [row]).map((r) => r.id)).toEqual(['a']);
  });
  it('plays SOS recordings first, then oldest first', () => {
    const q = nextVoiceQueue([
      { id: 'late', created_at: '2026-12-09T10:03:00Z' },
      { id: 'early', created_at: '2026-12-09T10:01:00Z' },
      { id: 'sos', created_at: '2026-12-09T10:05:00Z', sos_event_id: 'e1' },
    ], start, new Set(), []);
    expect(q.map((r) => r.id)).toEqual(['sos', 'early', 'late']);
  });
  it('bounds the remembered list', () => {
    expect(rememberHandled(['a', 'b'], 'c', 2)).toEqual(['b', 'c']);
  });
  it('rejects realtime audio from another company', () => {
    expect(isScopedVoiceInsert({ company_id: 'other', media_type: 'audio' }, 'mine', null)).toBe(false);
    expect(isScopedVoiceInsert({ company_id: 'mine', media_type: 'audio' }, 'mine', null)).toBe(true);
  });
  it('rejects realtime audio outside the selected site', () => {
    expect(isScopedVoiceInsert({ company_id: 'mine', site_id: 'other', media_type: 'audio' }, 'mine', 'selected')).toBe(false);
    expect(isScopedVoiceInsert({ company_id: 'mine', site_id: 'selected', media_type: 'audio' }, 'mine', 'selected')).toBe(true);
  });
  it('does not treat a photo as a voice recording', () => {
    expect(isScopedVoiceInsert({ company_id: 'mine', media_type: 'photo' }, 'mine', null)).toBe(false);
  });
  it('deduplicates simultaneous realtime and fallback arrivals', () => {
    const row = { id: 'a', created_at: '2026-12-09T10:01:00Z' };
    expect(nextVoiceQueue([row, row], start, new Set(), []).map(r => r.id)).toEqual(['a']);
    expect(nextVoiceQueue([row], start, new Set(['a']), []).length).toBe(0);
  });
});
