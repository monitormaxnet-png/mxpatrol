import { describe, expect, it } from 'vitest';
import { nextVoiceQueue, rememberHandled } from './voicePlaybackQueue';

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
});
