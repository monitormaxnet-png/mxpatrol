package com.monitormaxnet.mxpatrol.voice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Keeps the RG360 reachable by the control room while the screen is locked or the app is in the
 * background, and plays incoming voice messages one at a time on the media (STREAM_MUSIC) channel.
 * A message is reported as played only when MediaPlayer finishes it.
 */
public class VoicePlaybackService extends Service implements AudioManager.OnAudioFocusChangeListener {
    public interface Listener {
        void onPlaybackResult(String commandId, String status, String reason, boolean retryable);
        void onPollTick();
    }

    private static final String TAG = "MXVoicePlayback";
    private static final String CHANNEL_ID = "mxpatrol_voice_link";
    private static final int NOTIFICATION_ID = 5044;
    private static final String EXTRA_URL = "audioUrl";
    private static final String EXTRA_COMMAND_ID = "commandId";
    private static final String EXTRA_MIN_VOLUME = "minVolumePercent";
    private static final String PREFS = "mxpatrol_voice_playback";
    private static final String PREF_PLAYED = "played_command_ids";
    private static final int PLAYED_HISTORY = 100;
    private static final long POLL_TICK_MS = 30_000L;
    private static final long PREPARE_TIMEOUT_MS = 45_000L;
    private static final long PLAYBACK_GRACE_MS = 60_000L;
    private static final String AUDIO_HOST_SUFFIX = ".supabase.co";
    private static final String PREF_BACKEND_HOST = "backend_host";
    private static final String AUDIO_PATH_PREFIX = "/storage/v1/object/sign/incident-reports/";
    private static final String COMMAND_ID_PATTERN = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

    private static volatile Listener listener;
    private static volatile VoicePlaybackService instance;

    private static final class Item {
        final String url;
        final String commandId;
        final int minVolumePercent;
        Item(String url, String commandId, int minVolumePercent) {
            this.url = url;
            this.commandId = commandId;
            this.minVolumePercent = minVolumePercent;
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Item> queue = new ArrayDeque<>();
    private Item current;
    private MediaPlayer player;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean focusHeld = false;
    private boolean pausedForFocus = false;
    private int volumeBeforeRaise = -1;
    private int volumeRaisedTo = -1;
    private PowerManager.WakeLock wakeLock;
    private Runnable watchdog;
    private final Runnable pollTick = new Runnable() {
        @Override
        public void run() {
            Listener target = listener;
            if (target != null) target.onPollTick();
            handler.postDelayed(this, POLL_TICK_MS);
        }
    };

    public static void setListener(Listener next) {
        listener = next;
    }

    /** True for a signed https link to the control room audio store; anything else is refused. */
    public static boolean isTrustedAudioUrl(Context context, String audioUrl) {
        if (audioUrl == null) return false;
        String backendHost = context.getSharedPreferences(PREFS, MODE_PRIVATE).getString(PREF_BACKEND_HOST, null);
        if (backendHost == null) return false;
        try {
            Uri uri = Uri.parse(audioUrl);
            String host = uri.getHost();
            String path = uri.getPath();
            return "https".equalsIgnoreCase(uri.getScheme())
                && host != null && host.equalsIgnoreCase(backendHost)
                && uri.getQueryParameter("token") != null && !uri.getQueryParameter("token").isEmpty()
                && path != null && path.startsWith(AUDIO_PATH_PREFIX) && !path.contains("..")
                && uri.getUserInfo() == null;
        } catch (Exception error) {
            return false;
        }
    }

    public static boolean isValidCommandId(String commandId) {
        return commandId != null && commandId.matches(COMMAND_ID_PATTERN);
    }

    /** Starts the persistent link. Must be called while the app is visible (Android 12+ rule). */
    public static void startLink(Context context, String backendHost) {
        // The app's own backend is fixed the first time the link starts; audio from any other host is refused.
        SharedPreferences preferences = context.getSharedPreferences(PREFS, MODE_PRIVATE);
        if (preferences.getString(PREF_BACKEND_HOST, null) == null && backendHost != null
            && backendHost.toLowerCase().endsWith(AUDIO_HOST_SUFFIX) && backendHost.matches("[A-Za-z0-9.-]+")) {
            preferences.edit().putString(PREF_BACKEND_HOST, backendHost.toLowerCase()).apply();
        }
        if (instance != null) return;
        startWith(context, new Intent(context, VoicePlaybackService.class));
    }

    public static void enqueue(Context context, String audioUrl, String commandId, int minVolumePercent) {
        if (!isValidCommandId(commandId)) return;
        if (!isTrustedAudioUrl(context, audioUrl)) {
            notifyResult(commandId, "failed", "untrusted_audio_url", false);
            return;
        }
        final Item item = new Item(audioUrl, commandId, Math.max(0, Math.min(100, minVolumePercent)));
        final VoicePlaybackService running = instance;
        if (running != null) {
            running.handler.post(() -> running.accept(item));
            return;
        }
        Intent intent = new Intent(context, VoicePlaybackService.class);
        intent.putExtra(EXTRA_URL, item.url);
        intent.putExtra(EXTRA_COMMAND_ID, item.commandId);
        intent.putExtra(EXTRA_MIN_VOLUME, item.minVolumePercent);
        if (!startWith(context, intent)) notifyResult(commandId, "failed", "voice_service_unavailable", true);
    }

    private static boolean startWith(Context context, Intent intent) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent);
            else context.startService(intent);
            return true;
        } catch (Exception error) {
            Log.w(TAG, "Voice link service could not start", error);
            return false;
        }
    }

    private static void notifyResult(String commandId, String status, String reason, boolean retryable) {
        Listener target = listener;
        if (target != null) target.onPlaybackResult(commandId, status, reason, retryable);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        enterForeground();
        try {
            PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
            if (power != null) {
                // Held for the life of the link so polling and playback continue with the screen locked.
                wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mxpatrol:voice-link");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } catch (Exception error) {
            Log.w(TAG, "Voice link wake lock unavailable", error);
        }
        handler.postDelayed(pollTick, POLL_TICK_MS);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        enterForeground();
        if (intent != null && intent.hasExtra(EXTRA_COMMAND_ID)) {
            accept(new Item(intent.getStringExtra(EXTRA_URL), intent.getStringExtra(EXTRA_COMMAND_ID), intent.getIntExtra(EXTRA_MIN_VOLUME, 0)));
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        Item interrupted = current;
        current = null;
        releasePlayer();
        if (interrupted != null) notifyResult(interrupted.commandId, "failed", "voice_service_stopped", true);
        for (Item item : queue) notifyResult(item.commandId, "failed", "voice_service_stopped", true);
        queue.clear();
        restoreVolume();
        abandonFocus();
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) {}
        instance = null;
        super.onDestroy();
    }

    private void enterForeground() {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            Notification.Builder builder;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (manager != null) {
                    NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Control room voice link", NotificationManager.IMPORTANCE_LOW);
                    channel.setSound(null, null);
                    manager.createNotificationChannel(channel);
                }
                builder = new Notification.Builder(this, CHANNEL_ID);
            } else {
                builder = new Notification.Builder(this);
            }
            Notification notification = builder
                .setContentTitle("MX PATROL")
                .setContentText("Control room voice link active")
                .setSmallIcon(android.R.drawable.ic_lock_silent_mode_off)
                .setOngoing(true)
                .build();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception error) {
            // Without foreground status the link still works while the app is open.
            Log.w(TAG, "Voice link could not enter the foreground", error);
        }
    }

    private void accept(Item item) {
        if (!isValidCommandId(item.commandId) || !isTrustedAudioUrl(this, item.url)) {
            notifyResult(item.commandId, "failed", "untrusted_audio_url", false);
            return;
        }
        if (wasPlayed(item.commandId)) {
            // Played earlier; only the confirmation to the web layer was lost.
            notifyResult(item.commandId, "played", "already_played", false);
            return;
        }
        if (current != null && current.commandId.equals(item.commandId)) return;
        for (Item queued : queue) if (queued.commandId.equals(item.commandId)) return;
        queue.add(item);
        playNext();
    }

    private void playNext() {
        if (current != null) return;
        final Item item = queue.poll();
        if (item == null) {
            restoreVolume();
            abandonFocus();
            return;
        }
        current = item;
        pausedForFocus = false;
        if (!requestFocus()) {
            finish(item, "failed", "audio_focus_denied", true);
            return;
        }
        raiseVolume(item.minVolumePercent);
        final MediaPlayer next = new MediaPlayer();
        player = next;
        try {
            next.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .setLegacyStreamType(AudioManager.STREAM_MUSIC)
                .build());
            next.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            next.setOnPreparedListener(mp -> {
                if (mp != player || current != item) return;
                try {
                    if (!pausedForFocus) mp.start();
                    armWatchdog(item, Math.max(0, mp.getDuration()) + PLAYBACK_GRACE_MS, "playback_timeout");
                } catch (Exception error) {
                    finish(item, "failed", "playback_start_failed", true);
                }
            });
            next.setOnCompletionListener(mp -> finish(item, "played", null, false));
            next.setOnErrorListener((mp, what, extra) -> {
                boolean badFile = extra == MediaPlayer.MEDIA_ERROR_UNSUPPORTED || extra == MediaPlayer.MEDIA_ERROR_MALFORMED;
                finish(item, "failed", "media_error_" + what + "_" + extra, !badFile);
                return true;
            });
            next.setDataSource(item.url);
            next.prepareAsync();
            armWatchdog(item, PREPARE_TIMEOUT_MS, "audio_download_timeout");
        } catch (Exception error) {
            Log.w(TAG, "Voice message could not be prepared", error);
            finish(item, "failed", "player_setup_failed", true);
        }
    }

    private void armWatchdog(final Item item, long delayMs, final String reason) {
        if (watchdog != null) handler.removeCallbacks(watchdog);
        watchdog = () -> finish(item, "failed", reason, true);
        handler.postDelayed(watchdog, delayMs);
    }

    private void finish(Item item, String status, String reason, boolean retryable) {
        if (current != item) return;
        current = null;
        if (watchdog != null) {
            handler.removeCallbacks(watchdog);
            watchdog = null;
        }
        releasePlayer();
        if ("played".equals(status)) rememberPlayed(item.commandId);
        Log.i(TAG, "VoicePlayback " + status + (reason != null ? " " + reason : ""));
        notifyResult(item.commandId, status, reason, retryable);
        handler.post(this::playNext);
    }

    private void releasePlayer() {
        MediaPlayer finished = player;
        player = null;
        if (finished == null) return;
        try { finished.reset(); } catch (Exception ignored) {}
        try { finished.release(); } catch (Exception ignored) {}
    }

    private boolean requestFocus() {
        if (audioManager == null) return true;
        if (focusHeld) return true;
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (focusRequest == null) {
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .setOnAudioFocusChangeListener(this, handler)
                    .build();
            }
            result = audioManager.requestAudioFocus(focusRequest);
        } else {
            result = audioManager.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
        }
        focusHeld = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        return focusHeld;
    }

    private void abandonFocus() {
        if (audioManager == null || !focusHeld) return;
        focusHeld = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
            } else {
                audioManager.abandonAudioFocus(this);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onAudioFocusChange(int change) {
        final Item item = current;
        if (change == AudioManager.AUDIOFOCUS_LOSS) {
            // Another app (or a guard recording) took the speaker: stop and let the message retry.
            focusHeld = false;
            if (item != null) finish(item, "failed", "audio_focus_lost", true);
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            pausedForFocus = true;
            try { if (player != null && player.isPlaying()) player.pause(); } catch (Exception ignored) {}
        } else if (change == AudioManager.AUDIOFOCUS_GAIN && pausedForFocus) {
            pausedForFocus = false;
            try { if (player != null && item != null) player.start(); } catch (Exception ignored) {}
        }
    }

    private void raiseVolume(int minVolumePercent) {
        if (audioManager == null || minVolumePercent <= 0) return;
        try {
            int max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int now = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            int target = Math.min(max, (int) Math.ceil(max * (minVolumePercent / 100.0)));
            if (now >= target) return;
            if (volumeBeforeRaise < 0) volumeBeforeRaise = now;
            volumeRaisedTo = target;
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
        } catch (Exception error) {
            Log.w(TAG, "Minimum playback volume could not be applied", error);
        }
    }

    /** Puts the guard's own volume back, unless the guard changed it during the message. */
    private void restoreVolume() {
        if (audioManager == null || volumeBeforeRaise < 0) return;
        try {
            if (audioManager.getStreamVolume(AudioManager.STREAM_MUSIC) == volumeRaisedTo) {
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, volumeBeforeRaise, 0);
            }
        } catch (Exception ignored) {}
        volumeBeforeRaise = -1;
        volumeRaisedTo = -1;
    }

    private List<String> playedIds() {
        SharedPreferences preferences = getSharedPreferences(PREFS, MODE_PRIVATE);
        String stored = preferences.getString(PREF_PLAYED, "");
        return stored == null || stored.isEmpty() ? new ArrayList<>() : new ArrayList<>(Arrays.asList(stored.split(",")));
    }

    private boolean wasPlayed(String commandId) {
        return playedIds().contains(commandId);
    }

    private void rememberPlayed(String commandId) {
        List<String> ids = playedIds();
        ids.remove(commandId);
        ids.add(commandId);
        while (ids.size() > PLAYED_HISTORY) ids.remove(0);
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PREF_PLAYED, android.text.TextUtils.join(",", ids)).apply();
    }
}
