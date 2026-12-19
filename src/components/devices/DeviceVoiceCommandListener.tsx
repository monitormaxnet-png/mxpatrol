import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { getPatrolDeviceInfo } from '@/lib/deviceInfo';
import { isPatrolDeviceSession } from '@/lib/devicePresence';
import { signSecureDevicePayload } from '@/lib/secureDevice';
import { processVoiceCommands, startNativeVoiceLink, VOICE_POLL_EVENT, type DeviceVoiceCommand, type PlaybackAck } from '@/lib/deviceVoicePlayback';

const POLL_MS = 30_000;
const MAX_BATCHES = 10;

export default function DeviceVoiceCommandListener() {
  const processingRef = useRef(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android' || !isPatrolDeviceSession()) return;

    let cancelled = false;
    const deviceInfo = getPatrolDeviceInfo();
    startNativeVoiceLink();

    const ackCommand = async (commandId: string, playbackStatus: PlaybackAck, error?: string, retryAfterMs?: number) => {
      const payload = { action: 'ack', device_identifier: deviceInfo.deviceIdentifier, command_id: commandId, playback_status: playbackStatus, error: error ?? null, ...(retryAfterMs !== undefined ? { retry_after_ms: retryAfterMs } : {}) };
      const deviceAuth = await signSecureDevicePayload('voice_command_ack', deviceInfo.deviceIdentifier, payload);
      const { data, error: invokeError } = await supabase.functions.invoke('device-voice-commands', { body: { ...payload, device_auth: deviceAuth } });
      if (invokeError) throw invokeError;
      if (data?.error || !data?.success) throw new Error(data?.error || 'Voice command acknowledgement failed');
    };

    const fetchBatch = async () => {
      const payload = { action: 'fetch', device_identifier: deviceInfo.deviceIdentifier };
      const deviceAuth = await signSecureDevicePayload('voice_command_fetch', deviceInfo.deviceIdentifier, payload);
      const { data, error } = await supabase.functions.invoke('device-voice-commands', { body: { ...payload, device_auth: deviceAuth } });
      if (error) throw error;
      if (data?.error || !data?.success) throw new Error(data?.error || 'Voice command fetch failed');
      return (data.commands ?? []) as DeviceVoiceCommand[];
    };

    const fetchCommands = async () => {
      if (cancelled || processingRef.current || !navigator.onLine) return;
      processingRef.current = true;
      try {
        // Keep draining while messages are being settled, so a long queue plays without waiting for the next poll.
        for (let batch = 0; batch < MAX_BATCHES && !cancelled; batch += 1) {
          const commands = await fetchBatch();
          if (!commands.length) break;
          const settled = await processVoiceCommands(commands, {
            ack: ackCommand,
            isCancelled: () => cancelled,
            onReceived: (command) => window.dispatchEvent(new CustomEvent('mxpatrol:voice-feedback', {
              detail: {
                id: command.id,
                status: 'received',
                deviceIdentifier: deviceInfo.deviceIdentifier,
                capturedAt: command.issued_at || new Date().toISOString(),
                durationMs: command.duration_ms ?? null,
                message: 'CONTROL ROOM MESSAGE',
                audioUrl: command.audio_url,
              },
            })),
          });
          if (!settled) break;
        }
      } catch (error) {
        // Connectivity problems leave every message queued on the server for the next poll.
        console.warn('[DeviceVoiceCommand] fetch/playback failed', error);
      } finally {
        processingRef.current = false;
      }
    };

    void fetchCommands();
    const poll = () => void fetchCommands();
    const interval = window.setInterval(poll, POLL_MS);
    const visible = () => { if (document.visibilityState === 'visible') poll(); };
    window.addEventListener('online', poll);
    window.addEventListener(VOICE_POLL_EVENT, poll);
    document.addEventListener('visibilitychange', visible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('online', poll);
      window.removeEventListener(VOICE_POLL_EVENT, poll);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);

  return null;
}
