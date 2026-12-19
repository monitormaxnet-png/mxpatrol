import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isTrustedVoiceUrl, MAX_PLAYBACK_ATTEMPTS, playVoiceCommand, processVoiceCommands, readAttempts, retryDelayMs,
  VoicePlaybackError, VOICE_PLAYBACK_RESULT_EVENT, type DeviceVoiceCommand,
} from './deviceVoicePlayback';

const backend = String(import.meta.env.VITE_SUPABASE_URL);
const url = (name: string) => `${backend}/storage/v1/object/sign/incident-reports/co/control-room/audio/${name}?token=t`;
const command = (id: string, extra: Partial<DeviceVoiceCommand> = {}): DeviceVoiceCommand => ({ id, audio_url: url(`${id}.webm`), duration_ms: 1000, ...extra });
const native = () => (window as unknown as { MxPatrolNative?: Record<string, unknown> });

beforeEach(() => { localStorage.clear(); });
afterEach(() => { delete native().MxPatrolNative; vi.useRealTimers(); });

describe('trusted audio links', () => {
  it('accepts only signed https links to the control room audio store on this backend', () => {
    expect(isTrustedVoiceUrl(url('a.webm'))).toBe(true);
    expect(isTrustedVoiceUrl('https://evil.example/storage/v1/object/sign/incident-reports/a.webm')).toBe(false);
    expect(isTrustedVoiceUrl(url('a.webm').replace('https://', 'http://'))).toBe(false);
    expect(isTrustedVoiceUrl(`${backend}/storage/v1/object/sign/other-bucket/a.webm`)).toBe(false);
    expect(isTrustedVoiceUrl('file:///sdcard/a.webm')).toBe(false);
    expect(isTrustedVoiceUrl('not a url')).toBe(false);
  });
});

describe('retry back-off', () => {
  it('doubles from 30 seconds and stops at 10 minutes', () => {
    expect(retryDelayMs(1)).toBe(30_000);
    expect(retryDelayMs(2)).toBe(60_000);
    expect(retryDelayMs(20)).toBe(600_000);
  });
});

describe('native playback bridge', () => {
  it('resolves only when the device reports the matching message as played', async () => {
    const playVoiceMessage = vi.fn();
    native().MxPatrolNative = { playVoiceMessage };
    let done = false;
    const pending = playVoiceCommand(command('c1', { min_volume_percent: 85 })).then(() => { done = true; });
    expect(playVoiceMessage).toHaveBeenCalledWith(url('c1.webm'), 'c1', 85);
    window.dispatchEvent(new CustomEvent(VOICE_PLAYBACK_RESULT_EVENT, { detail: { commandId: 'other', status: 'played' } }));
    await Promise.resolve();
    expect(done).toBe(false);
    window.dispatchEvent(new CustomEvent(VOICE_PLAYBACK_RESULT_EVENT, { detail: { commandId: 'c1', status: 'played' } }));
    await pending;
    expect(done).toBe(true);
  });
  it('uses the 70% default volume and passes on a non-retryable failure', async () => {
    const playVoiceMessage = vi.fn();
    native().MxPatrolNative = { playVoiceMessage };
    const pending = playVoiceCommand(command('c2'));
    expect(playVoiceMessage).toHaveBeenCalledWith(url('c2.webm'), 'c2', 70);
    window.dispatchEvent(new CustomEvent(VOICE_PLAYBACK_RESULT_EVENT, { detail: { commandId: 'c2', status: 'failed', reason: 'media_error_1_-1010', retryable: false } }));
    await expect(pending).rejects.toMatchObject({ message: 'media_error_1_-1010', retryable: false });
  });
  it('treats a missing result as a retryable failure', async () => {
    vi.useFakeTimers();
    native().MxPatrolNative = { playVoiceMessage: vi.fn() };
    const pending = playVoiceCommand(command('c3'));
    const assertion = expect(pending).rejects.toMatchObject({ message: 'native_playback_timeout', retryable: true });
    await vi.advanceTimersByTimeAsync(1000 + 90_000);
    await assertion;
  });
});

describe('message queue', () => {
  it('plays queued messages in order and acknowledges each as played only after it finishes', async () => {
    const events: string[] = [];
    const ack = vi.fn(async (id: string, status: string) => { events.push(`ack:${id}:${status}`); });
    const play = vi.fn(async (c: DeviceVoiceCommand) => { events.push(`start:${c.id}`); await Promise.resolve(); events.push(`end:${c.id}`); });
    const settled = await processVoiceCommands([command('a'), command('b'), command('c')], { ack, play });
    expect(settled).toBe(3);
    expect(events).toEqual(['start:a', 'end:a', 'ack:a:played', 'start:b', 'end:b', 'ack:b:played', 'start:c', 'end:c', 'ack:c:played']);
  });
  it('keeps a temporarily failed message for retry and still plays the next one', async () => {
    const ack = vi.fn(async () => undefined);
    const play = vi.fn(async (c: DeviceVoiceCommand) => { if (c.id === 'a') throw new VoicePlaybackError('audio_download_timeout'); });
    let now = 1_000_000;
    const settled = await processVoiceCommands([command('a'), command('b')], { ack, play, now: () => now });
    expect(settled).toBe(1);
    expect(ack).toHaveBeenCalledWith('a', 'retry', 'audio_download_timeout', 30_000);
    expect(ack).not.toHaveBeenCalledWith('a', 'failed', expect.anything());
    expect(ack).toHaveBeenCalledWith('b', 'played');
    expect(readAttempts().a).toEqual({ attempts: 1, nextAt: now + 30_000 });

    // Too early: not replayed.
    play.mockClear();
    await processVoiceCommands([command('a')], { ack, play, now: () => now + 10_000 });
    expect(play).not.toHaveBeenCalled();

    // After the back-off the message plays and is confirmed.
    play.mockImplementation(async () => undefined);
    now += 31_000;
    expect(await processVoiceCommands([command('a')], { ack, play, now: () => now })).toBe(1);
    expect(ack).toHaveBeenLastCalledWith('a', 'played');
    expect(readAttempts().a).toBeUndefined();
  });
  it('gives up only after the attempt limit or a permanent failure', async () => {
    const ack = vi.fn(async () => undefined);
    const failing = vi.fn(async () => { throw new VoicePlaybackError('audio_focus_denied'); });
    let now = 0;
    for (let attempt = 1; attempt < MAX_PLAYBACK_ATTEMPTS; attempt += 1) {
      await processVoiceCommands([command('a')], { ack, play: failing, now: () => now });
      now += 600_001;
    }
    expect(ack).not.toHaveBeenCalledWith('a', 'failed', expect.anything());
    await processVoiceCommands([command('a')], { ack, play: failing, now: () => now });
    expect(ack).toHaveBeenLastCalledWith('a', 'failed', 'audio_focus_denied');

    const permanent = vi.fn(async () => { throw new VoicePlaybackError('media_error_1_-1010', false); });
    await processVoiceCommands([command('b')], { ack, play: permanent });
    expect(ack).toHaveBeenLastCalledWith('b', 'failed', 'media_error_1_-1010');
  });
  it('never plays an untrusted link', async () => {
    const ack = vi.fn(async () => undefined);
    const play = vi.fn(async () => undefined);
    await processVoiceCommands([command('a', { audio_url: 'https://evil.example/a.webm' })], { ack, play });
    expect(play).not.toHaveBeenCalled();
    expect(ack).toHaveBeenCalledWith('a', 'failed', 'untrusted_audio_url');
  });
  it('does not replay a played message whose confirmation was lost; it confirms it again', async () => {
    const play = vi.fn(async () => undefined);
    const offlineAck = vi.fn(async () => { throw new Error('offline'); });
    await processVoiceCommands([command('a')], { ack: offlineAck, play });
    expect(play).toHaveBeenCalledTimes(1);
    const ack = vi.fn(async () => undefined);
    await processVoiceCommands([command('a')], { ack, play });
    expect(play).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledWith('a', 'played');
  });
});
