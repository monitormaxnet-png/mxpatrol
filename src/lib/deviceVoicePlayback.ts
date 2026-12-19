// RG360 playback of control room voice messages: trusted audio links only, native
// playback first, retries with back-off, and "played" only after playback finishes.

export type DeviceVoiceCommand = {
  id: string;
  message_id?: string;
  audio_url: string;
  filename?: string;
  content_type?: string;
  duration_ms?: number | null;
  issued_at?: string;
  min_volume_percent?: number | null;
};

export type PlaybackAck = 'played' | 'failed' | 'retry';
type NativeVoiceBridge = {
  playVoiceMessage?: (audioUrl: string, commandId: string, minVolumePercent: number) => void;
  startVoiceLink?: (backendHost: string) => void;
};

export const VOICE_PLAYBACK_RESULT_EVENT = 'mxpatrolVoicePlaybackResult';
export const VOICE_POLL_EVENT = 'mxpatrolVoicePoll';
export const MAX_PLAYBACK_ATTEMPTS = 8;
export const DEFAULT_MIN_VOLUME_PERCENT = 70;
const PLAYED_COMMANDS_KEY = 'mxpatrol_played_voice_commands';
const ATTEMPTS_KEY = 'mxpatrol_voice_command_attempts';
const VOICE_AUDIO_PATH = '/storage/v1/object/sign/incident-reports/';
const RESULT_GRACE_MS = 90_000;

export class VoicePlaybackError extends Error {
  retryable: boolean;
  constructor(reason: string, retryable = true) {
    super(reason);
    this.name = 'VoicePlaybackError';
    this.retryable = retryable;
  }
}

/** Only signed links to the control room audio store on this app's own backend may be played. */
export function isTrustedVoiceUrl(url: string, backendUrl: string | undefined = import.meta.env.VITE_SUPABASE_URL) {
  try {
    const target = new URL(url);
    const backend = new URL(String(backendUrl));
    return target.protocol === 'https:' && target.origin === backend.origin && target.pathname.startsWith(VOICE_AUDIO_PATH) && !target.pathname.includes('..');
  } catch {
    return false;
  }
}

/** 30 s, 1 min, 2 min ... capped at 10 min between attempts. */
export function retryDelayMs(attempts: number) {
  return Math.min(10 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
}

function readJson<T>(key: string, fallback: T): T {
  try { return (JSON.parse(window.localStorage.getItem(key) || 'null') as T) ?? fallback; } catch { return fallback; }
}
function writeJson(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full: the server queue still holds the message */ }
}

export function readPlayedCommands() {
  return new Set(readJson<string[]>(PLAYED_COMMANDS_KEY, []));
}
export function rememberPlayedCommand(id: string) {
  const played = readPlayedCommands();
  played.add(id);
  writeJson(PLAYED_COMMANDS_KEY, Array.from(played).slice(-250));
}

type AttemptState = Record<string, { attempts: number; nextAt: number }>;
export function readAttempts() {
  return readJson<AttemptState>(ATTEMPTS_KEY, {});
}
function writeAttempts(state: AttemptState) {
  const entries = Object.entries(state).slice(-100);
  writeJson(ATTEMPTS_KEY, Object.fromEntries(entries));
}

function nativeBridge(): NativeVoiceBridge | undefined {
  return (window as unknown as { MxPatrolNative?: NativeVoiceBridge }).MxPatrolNative;
}

/** Keeps the RG360 listening for control room messages while its screen is locked. */
export function startNativeVoiceLink() {
  try { nativeBridge()?.startVoiceLink?.(new URL(String(import.meta.env.VITE_SUPABASE_URL)).host); } catch { /* older app build */ }
}

function playWithBrowserAudio(url: string) {
  return new Promise<void>((resolve, reject) => {
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.volume = 1;
    audio.onended = () => resolve();
    audio.onerror = () => reject(new VoicePlaybackError('audio_playback_failed'));
    audio.play().then(undefined, (error) => reject(new VoicePlaybackError(error instanceof Error ? error.name || 'audio_playback_failed' : 'audio_playback_failed')));
  });
}

/** Resolves only when the device reports that the whole message was played. */
export function playVoiceCommand(command: DeviceVoiceCommand): Promise<void> {
  const bridge = nativeBridge();
  if (!bridge?.playVoiceMessage) return playWithBrowserAudio(command.audio_url);
  return new Promise<void>((resolve, reject) => {
    let timer = 0;
    const finish = (error?: VoicePlaybackError) => {
      window.clearTimeout(timer);
      window.removeEventListener(VOICE_PLAYBACK_RESULT_EVENT, onResult);
      if (error) reject(error); else resolve();
    };
    const onResult = (event: Event) => {
      const detail = (event as CustomEvent<{ commandId?: string; status?: string; reason?: string; retryable?: boolean }>).detail;
      if (detail?.commandId !== command.id) return;
      if (detail.status === 'played') finish();
      else finish(new VoicePlaybackError(detail.reason || 'native_playback_failed', detail.retryable !== false));
    };
    window.addEventListener(VOICE_PLAYBACK_RESULT_EVENT, onResult);
    timer = window.setTimeout(() => finish(new VoicePlaybackError('native_playback_timeout')), Math.max(0, Number(command.duration_ms) || 60_000) + RESULT_GRACE_MS);
    try {
      const volume = Number.isFinite(Number(command.min_volume_percent)) && command.min_volume_percent !== null && command.min_volume_percent !== undefined ? Math.round(Number(command.min_volume_percent)) : DEFAULT_MIN_VOLUME_PERCENT;
      bridge.playVoiceMessage!(command.audio_url, command.id, Math.max(0, Math.min(100, volume)));
    } catch {
      finish(new VoicePlaybackError('native_bridge_failed'));
    }
  });
}

export type VoiceQueueDeps = {
  ack: (commandId: string, status: PlaybackAck, error?: string, retryAfterMs?: number) => Promise<void>;
  play?: (command: DeviceVoiceCommand) => Promise<void>;
  onReceived?: (command: DeviceVoiceCommand) => void;
  now?: () => number;
  isCancelled?: () => boolean;
};

/**
 * Plays the fetched messages one after another, oldest first. A message that fails is kept for a
 * later attempt and never blocks the ones behind it. Returns how many reached a final state.
 */
export async function processVoiceCommands(commands: DeviceVoiceCommand[], deps: VoiceQueueDeps) {
  const play = deps.play ?? playVoiceCommand;
  const now = deps.now ?? Date.now;
  let settled = 0;
  for (const command of commands) {
    if (deps.isCancelled?.()) break;
    const attempts = readAttempts();
    const clearAttempts = () => { const next = readAttempts(); delete next[command.id]; writeAttempts(next); };

    if (readPlayedCommands().has(command.id)) {
      // Already played; only the confirmation was lost.
      try { await deps.ack(command.id, 'played'); settled += 1; } catch { /* confirmed on a later poll */ }
      continue;
    }
    if (!isTrustedVoiceUrl(command.audio_url)) {
      try { await deps.ack(command.id, 'failed', 'untrusted_audio_url'); settled += 1; } catch { /* reported on a later poll */ }
      continue;
    }
    const state = attempts[command.id];
    if (state && now() < state.nextAt) continue;
    if (!state) deps.onReceived?.(command);

    try {
      await play(command);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'playback_failed';
      const retryable = !(error instanceof VoicePlaybackError) || error.retryable;
      const count = (state?.attempts ?? 0) + 1;
      if (!retryable || count >= MAX_PLAYBACK_ATTEMPTS) {
        try { await deps.ack(command.id, 'failed', reason); clearAttempts(); settled += 1; } catch { /* reported on a later poll */ }
      } else {
        writeAttempts({ ...readAttempts(), [command.id]: { attempts: count, nextAt: now() + retryDelayMs(count) } });
        void deps.ack(command.id, 'retry', reason, retryDelayMs(count)).catch(() => undefined);
      }
      continue;
    }
    rememberPlayedCommand(command.id);
    clearAttempts();
    settled += 1;
    try { await deps.ack(command.id, 'played'); } catch { /* confirmed on a later poll from the played list */ }
  }
  return settled;
}
