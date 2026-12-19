package com.monitormaxnet.mxpatrol;

import android.Manifest;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.ImageFormat;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.AudioManager;
import android.media.Image;
import android.media.MediaRecorder;
import android.media.ImageReader;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;
import android.util.Size;
import android.util.SparseLongArray;
import android.view.KeyEvent;
import android.view.Surface;
import android.view.TextureView;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.graphics.Color;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebStorage;

import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import java.io.File;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Arrays;

import com.getcapacitor.BridgeActivity;
import com.monitormaxnet.mxpatrol.secure.SecureDevicePlugin;
import com.monitormaxnet.mxpatrol.voice.VoicePlaybackService;

import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String HARDWARE_KEY_EVENT = "mxpatrolHardwareKey";
    private static final String HARDWARE_KEY_SCHEMA = "mxpatrol.hardwareKey.v1";
    private static final String INCIDENT_PHOTO_EVENT = "mxpatrolIncidentPhoto";
    private static final String INCIDENT_PHOTO_SCHEMA = "mxpatrol.incidentPhoto.v1";
    private static final String VOICE_RECORDING_EVENT = "mxpatrolVoiceRecording";
    private static final String VOICE_RECORDING_SCHEMA = "mxpatrol.voiceRecording.v1";
    private static final String VOICE_PLAYBACK_EVENT = "mxpatrolVoicePlaybackResult";
    private static final String VOICE_PLAYBACK_SCHEMA = "mxpatrol.voicePlayback.v1";
    private static final String VOICE_POLL_EVENT = "mxpatrolVoicePoll";
    private static final String WEBVIEW_CACHE_CLEAR_KEY = "webview_cache_cleared_20260619_single_bundle";
    private static final String TAG = "MXHardwareKey";
    private static final int INCIDENT_PHOTO_PERMISSION_REQUEST = 5042;
    private static final int VOICE_RECORDING_PERMISSION_REQUEST = 5043;
    private static final int INCIDENT_PHOTO_HOLD_MS = 500;
    private static final int INCIDENT_PHOTO_KEY_CODE = KeyEvent.KEYCODE_VOLUME_UP;
    private static final int INCIDENT_PHOTO_SCAN_CODE = 115;
    private static final int VOICE_RECORDING_KEY_CODE = KeyEvent.KEYCODE_VOLUME_DOWN;
    private static final int VOICE_RECORDING_MAX_MS = 60_000;
    private static final int VOICE_RECORDING_DELETE_GRACE_MS = 2 * 60_000;
    private static final int VOICE_RECORDING_MIN_MS = 1_000;
    private final SparseLongArray keyDownTimes = new SparseLongArray();
    private final Handler voiceHandler = new Handler(Looper.getMainLooper());
    private boolean incidentPhotoCaptureInProgress = false;
    private boolean pendingIncidentPhotoAfterPermission = false;
    // Visible preview overlay: Volume Up opens it, the guard captures or cancels manually.
    private FrameLayout incidentPreviewOverlay = null;
    private Runnable incidentCaptureAction = null;
    private Runnable incidentCancelAction = null;
    private boolean voiceRecordingInProgress = false;
    private boolean pendingVoiceRecordingAfterPermission = false;
    private boolean voiceKeyHeld = false;
    private boolean sosRecordingActive = false;
    private String sosEventId = null;
    private long lastSosRecordingAt = -10000L;
    private long voiceRecordingStartedAtMs = 0L;
    private MediaRecorder voiceRecorder = null;
    private File voiceRecordingFile = null;
    private Runnable voiceRecordingTimeout = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        clearLegacyWebViewCacheOnce();
        super.onCreate(savedInstanceState);

        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().clearCache(true);
            bridge.getWebView().addJavascriptInterface(new VoiceRecordingBridge(), "MxPatrolNative");
            voiceHandler.postDelayed(this::emitPendingVoiceRecordings, 5_000);
            VoicePlaybackService.setListener(voicePlaybackListener);
        }
    }

    @Override
    public void onDestroy() {
        VoicePlaybackService.setListener(null);
        super.onDestroy();
    }

    // Control room messages are played by VoicePlaybackService; results and poll ticks are passed to the web layer.
    private final VoicePlaybackService.Listener voicePlaybackListener = new VoicePlaybackService.Listener() {
        @Override
        public void onPlaybackResult(String commandId, String status, String reason, boolean retryable) {
            try {
                JSONObject detail = new JSONObject();
                detail.put("schema", VOICE_PLAYBACK_SCHEMA);
                detail.put("commandId", commandId);
                detail.put("status", status);
                detail.put("retryable", retryable);
                if (reason != null) detail.put("reason", reason);
                dispatchWebEvent(VOICE_PLAYBACK_EVENT, detail.toString());
            } catch (JSONException ignored) {
                // All values are primitives, so serialization should not fail.
            }
        }

        @Override
        public void onPollTick() {
            dispatchWebEvent(VOICE_POLL_EVENT, "{}");
        }
    };

    private void dispatchWebEvent(String eventName, String detailJson) {
        if (bridge == null || bridge.getWebView() == null) return;
        bridge.getWebView().post(() -> {
            if (bridge == null || bridge.getWebView() == null) return;
            bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: " + detailJson + " }))",
                null
            );
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        final int keyCode = event.getKeyCode();

        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            keyDownTimes.put(keyCode, SystemClock.elapsedRealtime());
            emitHardwareKey(event, 0, "down", null);
            if (isVoiceRecordingKey(event)) {
                voiceKeyHeld = true;
                startVoiceRecording();
                return true;
            }
        } else if (event.getAction() == KeyEvent.ACTION_DOWN && isVoiceRecordingKey(event)) {
            return true;
        } else if (event.getAction() == KeyEvent.ACTION_UP) {
            final long startedAt = keyDownTimes.get(keyCode, SystemClock.elapsedRealtime());
            final long durationMs = SystemClock.elapsedRealtime() - startedAt;
            keyDownTimes.delete(keyCode);
            final String emergencyEventId = keyCode == 1079 && event.getScanCode() == 3 && durationMs >= 3000 && !event.isCanceled() ? java.util.UUID.randomUUID().toString() : null;
            emitHardwareKey(event, durationMs, "up", emergencyEventId);
            if (keyCode == 1079 && event.getScanCode() == 3 && durationMs >= 3000 && !event.isCanceled() && !voiceRecordingInProgress && !pendingVoiceRecordingAfterPermission && SystemClock.elapsedRealtime() - lastSosRecordingAt >= 10000L) { lastSosRecordingAt = SystemClock.elapsedRealtime(); sosEventId = emergencyEventId; sosRecordingActive = true; voiceHandler.post(this::startVoiceRecording); }
            if (isVoiceRecordingKey(event)) {
                voiceKeyHeld = false;
                if (!sosRecordingActive) stopVoiceRecording("released");
                return true;
            }
            if (isIncidentPhotoKey(event, durationMs)) {
                if (incidentPreviewOverlay != null && incidentCaptureAction != null) {
                    Runnable capture = incidentCaptureAction;
                    incidentCaptureAction = null;
                    capture.run();
                } else {
                    triggerIncidentPhotoCapture();
                }
                return true;
            }
        }

        return super.dispatchKeyEvent(event);
    }
    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == INCIDENT_PHOTO_PERMISSION_REQUEST) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED && pendingIncidentPhotoAfterPermission) {
                pendingIncidentPhotoAfterPermission = false;
                triggerIncidentPhotoCapture();
            } else {
                pendingIncidentPhotoAfterPermission = false;
                emitIncidentPhotoError("camera_permission_denied");
            }
            return;
        }

        if (requestCode == VOICE_RECORDING_PERMISSION_REQUEST) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED && pendingVoiceRecordingAfterPermission && (voiceKeyHeld || sosRecordingActive)) {
                pendingVoiceRecordingAfterPermission = false;
                startVoiceRecording();
            } else {
                pendingVoiceRecordingAfterPermission = false;
                sosRecordingActive = false;
                emitVoiceRecordingError("microphone_permission_denied");
            }
        }
    }

    @Override
    public void onPause() {
        if (incidentCancelAction != null) { Runnable r = incidentCancelAction; incidentCancelAction = null; r.run(); }
        else if (incidentPreviewOverlay != null && !incidentPhotoCaptureInProgress) removeIncidentPreviewOverlay();
        stopVoiceRecording("interrupted");
        super.onPause();
    }
    private boolean isVoiceRecordingKey(KeyEvent event) {
        return event.getKeyCode() == VOICE_RECORDING_KEY_CODE;
    }

    private boolean isIncidentPhotoKey(KeyEvent event, long durationMs) {
        return event.getKeyCode() == INCIDENT_PHOTO_KEY_CODE
            && event.getScanCode() == INCIDENT_PHOTO_SCAN_CODE
            && durationMs >= INCIDENT_PHOTO_HOLD_MS;
    }

    private void triggerIncidentPhotoCapture() {
        if (incidentPhotoCaptureInProgress) return;

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            pendingIncidentPhotoAfterPermission = true;
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, INCIDENT_PHOTO_PERMISSION_REQUEST);
            emitIncidentPhotoError("camera_permission_requested");
            return;
        }

        incidentPhotoCaptureInProgress = true;
        showIncidentPreviewOverlay();
    }

    private void showIncidentPreviewOverlay() {
        runOnUiThread(() -> {
            FrameLayout overlay = new FrameLayout(this);
            overlay.setBackgroundColor(Color.BLACK);
            overlay.setClickable(true);
            TextureView textureView = new TextureView(this);
            overlay.addView(textureView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            LinearLayout controls = new LinearLayout(this);
            controls.setOrientation(LinearLayout.HORIZONTAL);
            controls.setGravity(Gravity.CENTER);
            controls.setPadding(24, 24, 24, 48);
            Button cancel = new Button(this);
            cancel.setText("CANCEL");
            Button capture = new Button(this);
            capture.setText("CAPTURE");
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            lp.setMargins(16, 0, 16, 0);
            controls.addView(cancel, lp);
            controls.addView(capture, lp);
            FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
            overlay.addView(controls, cp);

            capture.setOnClickListener(v -> { Runnable r = incidentCaptureAction; incidentCaptureAction = null; if (r != null) r.run(); });
            cancel.setOnClickListener(v -> { Runnable r = incidentCancelAction; incidentCancelAction = null; if (r != null) r.run(); else removeIncidentPreviewOverlay(); });

            textureView.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
                @Override public void onSurfaceTextureAvailable(@NonNull SurfaceTexture texture, int w, int h) { openIncidentPhotoCamera(texture); }
                @Override public void onSurfaceTextureSizeChanged(@NonNull SurfaceTexture texture, int w, int h) {}
                @Override public boolean onSurfaceTextureDestroyed(@NonNull SurfaceTexture texture) { return true; }
                @Override public void onSurfaceTextureUpdated(@NonNull SurfaceTexture texture) {}
            });

            addContentView(overlay, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            incidentPreviewOverlay = overlay;
        });
    }

    private void removeIncidentPreviewOverlay() {
        runOnUiThread(() -> {
            FrameLayout overlay = incidentPreviewOverlay;
            incidentPreviewOverlay = null;
            incidentCaptureAction = null;
            incidentCancelAction = null;
            if (overlay != null && overlay.getParent() instanceof ViewGroup) {
                ((ViewGroup) overlay.getParent()).removeView(overlay);
            }
        });
    }

    private void openIncidentPhotoCamera(SurfaceTexture previewTexture) {
        HandlerThread thread = new HandlerThread("mxpatrol-incident-photo");
        thread.start();
        Handler handler = new Handler(thread.getLooper());

        try {
            CameraManager cameraManager = (CameraManager) getSystemService(CAMERA_SERVICE);
            String cameraId = findBackCameraId(cameraManager);
            if (cameraId == null) {
                incidentPhotoCaptureInProgress = false;
                thread.quitSafely();
                emitIncidentPhotoError("no_camera_available");
                return;
            }

            CameraCharacteristics characteristics = cameraManager.getCameraCharacteristics(cameraId);
            Size size = chooseJpegSize(characteristics);
            ImageReader reader = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.JPEG, 1);

            reader.setOnImageAvailableListener((imageReader) -> {
                Image image = null;
                try {
                    image = imageReader.acquireLatestImage();
                    if (image == null) {
                        emitIncidentPhotoError("empty_image");
                        return;
                    }
                    ByteBuffer buffer = image.getPlanes()[0].getBuffer();
                    byte[] bytes = new byte[buffer.remaining()];
                    buffer.get(bytes);
                    String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
                    emitIncidentPhotoCaptured(base64);
                } catch (Exception error) {
                    Log.w(TAG, "Incident photo read failed", error);
                    emitIncidentPhotoError("image_read_failed");
                } finally {
                    if (image != null) image.close();
                    imageReader.close();
                    incidentPhotoCaptureInProgress = false;
                    thread.quitSafely();
                }
            }, handler);

            cameraManager.openCamera(cameraId, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(@NonNull CameraDevice camera) {
                    previewTexture.setDefaultBufferSize(640, 480);
                    Surface previewSurface = new Surface(previewTexture);

                    try {
                        camera.createCaptureSession(Arrays.asList(previewSurface, reader.getSurface()), new CameraCaptureSession.StateCallback() {
                            @Override
                            public void onConfigured(@NonNull CameraCaptureSession session) {
                                try {
                                    CaptureRequest.Builder previewBuilder = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                    previewBuilder.addTarget(previewSurface);
                                    applyIncidentPhotoCaptureSettings(previewBuilder);
                                    session.setRepeatingRequest(previewBuilder.build(), null, handler);

                                    incidentCancelAction = () -> handler.post(() -> {
                                        closeIncidentPhotoCamera(session, camera, previewSurface, previewTexture);
                                        reader.close();
                                        incidentPhotoCaptureInProgress = false;
                                        thread.quitSafely();
                                        emitIncidentPhotoError("cancelled");
                                    });
                                    incidentCaptureAction = () -> handler.post(() -> {
                                        incidentCancelAction = null;
                                        try {
                                            CaptureRequest.Builder stillBuilder = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
                                            stillBuilder.addTarget(reader.getSurface());
                                            applyIncidentPhotoCaptureSettings(stillBuilder);
                                            session.stopRepeating();
                                            session.capture(stillBuilder.build(), new CameraCaptureSession.CaptureCallback() {
                                                @Override
                                                public void onCaptureCompleted(@NonNull CameraCaptureSession session, @NonNull CaptureRequest request, @NonNull android.hardware.camera2.TotalCaptureResult result) {
                                                    closeIncidentPhotoCamera(session, camera, previewSurface, previewTexture);
                                                }

                                                @Override
                                                public void onCaptureFailed(@NonNull CameraCaptureSession session, @NonNull CaptureRequest request, @NonNull android.hardware.camera2.CaptureFailure failure) {
                                                    Log.w(TAG, "Incident photo capture failed: " + failure.getReason());
                                                    closeIncidentPhotoCamera(session, camera, previewSurface, previewTexture);
                                                    reader.close();
                                                    incidentPhotoCaptureInProgress = false;
                                                    thread.quitSafely();
                                                    emitIncidentPhotoError("capture_failed");
                                                }
                                            }, handler);
                                        } catch (CameraAccessException error) {
                                            Log.w(TAG, "Incident photo capture failed", error);
                                            closeIncidentPhotoCamera(session, camera, previewSurface, previewTexture);
                                            reader.close();
                                            incidentPhotoCaptureInProgress = false;
                                            thread.quitSafely();
                                            emitIncidentPhotoError("capture_failed");
                                        }
                                    });
                                } catch (CameraAccessException error) {
                                    Log.w(TAG, "Incident photo preview failed", error);
                                    closeIncidentPhotoCamera(session, camera, previewSurface, previewTexture);
                                    reader.close();
                                    incidentPhotoCaptureInProgress = false;
                                    thread.quitSafely();
                                    emitIncidentPhotoError("preview_failed");
                                }
                            }

                            @Override
                            public void onConfigureFailed(@NonNull CameraCaptureSession session) {
                                closeIncidentPhotoCamera(session, camera, previewSurface, previewTexture);
                                reader.close();
                                incidentPhotoCaptureInProgress = false;
                                thread.quitSafely();
                                emitIncidentPhotoError("camera_config_failed");
                            }
                        }, handler);
                    } catch (CameraAccessException error) {
                        Log.w(TAG, "Incident photo session failed", error);
                        camera.close();
                        previewSurface.release();
                        previewTexture.release();
                        reader.close();
                        incidentPhotoCaptureInProgress = false;
                        thread.quitSafely();
                        emitIncidentPhotoError("camera_session_failed");
                    }
                }

                @Override
                public void onDisconnected(@NonNull CameraDevice camera) {
                    camera.close();
                    reader.close();
                    incidentPhotoCaptureInProgress = false;
                    thread.quitSafely();
                    emitIncidentPhotoError("camera_disconnected");
                }

                @Override
                public void onError(@NonNull CameraDevice camera, int error) {
                    camera.close();
                    reader.close();
                    incidentPhotoCaptureInProgress = false;
                    thread.quitSafely();
                    emitIncidentPhotoError("camera_error_" + error);
                }
            }, handler);
        } catch (SecurityException error) {
            incidentPhotoCaptureInProgress = false;
            thread.quitSafely();
            emitIncidentPhotoError("camera_permission_missing");
        } catch (Exception error) {
            Log.w(TAG, "Incident photo capture setup failed", error);
            incidentPhotoCaptureInProgress = false;
            thread.quitSafely();
            emitIncidentPhotoError("capture_setup_failed");
        }
    }


    private void startVoiceRecording() {
        if (voiceRecordingInProgress) return;

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingVoiceRecordingAfterPermission = true;
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.RECORD_AUDIO}, VOICE_RECORDING_PERMISSION_REQUEST);
            emitVoiceRecordingError("microphone_permission_requested");
            return;
        }

        try {
            AudioManager audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audioManager != null) {
                audioManager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE);
            }

            File directory = new File(getCacheDir(), "voice-recordings");
            if (!directory.exists() && !directory.mkdirs()) throw new IOException("voice_cache_unavailable");
            // The SOS reference is kept in the filename so a recording recovered after a restart stays linked to its emergency.
            voiceRecordingFile = File.createTempFile("mxpatrol-voice-" + (sosRecordingActive && sosEventId != null ? sosEventId : "none") + "-", ".m4a", directory);

            MediaRecorder recorder = new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioEncodingBitRate(32_000);
            recorder.setAudioSamplingRate(16_000);
            recorder.setOutputFile(voiceRecordingFile.getAbsolutePath());
            recorder.prepare();
            recorder.start();

            voiceRecorder = recorder;
            voiceRecordingStartedAtMs = System.currentTimeMillis();
            voiceRecordingInProgress = true;
            emitVoiceRecordingStatus("started", null, 0, null);

            voiceRecordingTimeout = () -> stopVoiceRecording("max_duration");
            voiceHandler.postDelayed(voiceRecordingTimeout, VOICE_RECORDING_MAX_MS);
        } catch (Exception error) {
            Log.w(TAG, "Voice recording start failed", error);
            cleanupVoiceRecording();
            emitVoiceRecordingError("recording_start_failed");
        }
    }

    private void stopVoiceRecording(String reason) {
        if (!voiceRecordingInProgress && voiceRecorder == null) return;

        long durationMs = Math.max(0, System.currentTimeMillis() - voiceRecordingStartedAtMs);
        File completedFile = voiceRecordingFile;
        final String completedSosEventId = sosRecordingActive ? sosEventId : null;
        MediaRecorder recorder = voiceRecorder;
        voiceRecorder = null;
        voiceRecordingFile = null;
        voiceRecordingInProgress = false;
        sosRecordingActive = false;

        if (voiceRecordingTimeout != null) {
            voiceHandler.removeCallbacks(voiceRecordingTimeout);
            voiceRecordingTimeout = null;
        }

        try {
            if (recorder != null) {
                recorder.stop();
                recorder.release();
            }

            AudioManager audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audioManager != null) audioManager.abandonAudioFocus(null);

            if (completedFile == null || !completedFile.exists() || completedFile.length() == 0) {
                emitVoiceRecordingError("empty_recording");
                return;
            }

            byte[] bytes = readVoiceRecordingBytes(completedFile);
            String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
            // The file is kept until the web layer confirms it was uploaded or durably queued (ackVoiceRecording).
            emitVoiceRecordingStatus("stopped", base64, durationMs, reason, completedSosEventId, completedFile.getName());
        } catch (Exception error) {
            Log.w(TAG, "Voice recording stop failed", error);
            boolean tooShort = durationMs < VOICE_RECORDING_MIN_MS;
            emitVoiceRecordingError(tooShort ? "too_short" : "recording_stop_failed");
            // Keep an interrupted SOS recording with data for recovery; discard only empty or too-short clips.
            if (tooShort || completedFile == null || completedFile.length() == 0) deleteVoiceRecordingFile(completedFile);
        }

    }

    private void cleanupVoiceRecording() {
        voiceRecordingInProgress = false;
        sosRecordingActive = false;
        if (voiceRecordingTimeout != null) {
            voiceHandler.removeCallbacks(voiceRecordingTimeout);
            voiceRecordingTimeout = null;
        }
        try { if (voiceRecorder != null) voiceRecorder.release(); } catch (Exception ignored) {}
        voiceRecorder = null;
        if (voiceRecordingFile != null && voiceRecordingFile.exists() && !voiceRecordingFile.delete()) {
            Log.w(TAG, "Failed to delete voice temp file: " + voiceRecordingFile.getAbsolutePath());
        }
        voiceRecordingFile = null;
        AudioManager audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (audioManager != null) audioManager.abandonAudioFocus(null);
    }

    private byte[] readVoiceRecordingBytes(File file) throws IOException {
        try (FileInputStream input = new FileInputStream(file); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        }
    }

    private void scheduleVoiceRecordingDelete(File file) {
        if (file == null) return;
        voiceHandler.postDelayed(() -> {
            if (file.exists() && !file.delete()) {
                Log.w(TAG, "Failed to delete voice temp file: " + file.getAbsolutePath());
            }
        }, VOICE_RECORDING_DELETE_GRACE_MS);
    }

    /** Called by the web layer once a recording is uploaded or saved in its offline queue. */
    public class VoiceRecordingBridge {
        @JavascriptInterface
        public void ackVoiceRecording(String nativeFile) {
            if (nativeFile == null || !nativeFile.matches("mxpatrol-voice-[A-Za-z0-9-]+\\.m4a")) return;
            File file = new File(new File(getCacheDir(), "voice-recordings"), nativeFile);
            voiceHandler.post(() -> deleteVoiceRecordingFile(file));
        }

        /** Keeps the device listening for control room messages with the screen locked. */
        @JavascriptInterface
        public void startVoiceLink(String backendHost) {
            voiceHandler.post(() -> VoicePlaybackService.startLink(getApplicationContext(), backendHost));
        }

        /** Queues a control room message; the result arrives as a mxpatrolVoicePlaybackResult event. */
        @JavascriptInterface
        public void playVoiceMessage(String audioUrl, String commandId, int minVolumePercent) {
            voiceHandler.post(() -> VoicePlaybackService.enqueue(getApplicationContext(), audioUrl, commandId, minVolumePercent));
        }
    }

    private void deleteVoiceRecordingFile(File file) {
        if (file != null && file.exists() && !file.delete()) {
            Log.w(TAG, "Failed to delete voice temp file: " + file.getAbsolutePath());
            scheduleVoiceRecordingDelete(file);
        }
    }

    private void emitPendingVoiceRecordings() {
        File directory = new File(getCacheDir(), "voice-recordings");
        File[] files = directory.listFiles((dir, name) -> name != null && name.endsWith(".m4a"));
        if (files == null || files.length == 0) return;
        Arrays.sort(files, (left, right) -> Long.compare(left.lastModified(), right.lastModified()));
        for (File file : files) {
            if (!file.exists() || file.length() <= 0) continue;
            try {
                byte[] bytes = readVoiceRecordingBytes(file);
                String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
                long ageMs = Math.max(0, System.currentTimeMillis() - file.lastModified());
                String name = file.getName();
                String recoveredSosId = null;
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("^mxpatrol-voice-([0-9a-fA-F-]{36})-").matcher(name);
                if (m.find()) recoveredSosId = m.group(1);
                // Not deleted here: removed only after the web layer acknowledges durable storage.
                emitVoiceRecordingStatus("stopped", base64, Math.min(ageMs, VOICE_RECORDING_MAX_MS), "recovered", recoveredSosId, name);
            } catch (Exception error) {
                Log.w(TAG, "Failed to recover pending voice recording", error);
            }
        }
    }
    private void emitVoiceRecordingError(String reason) {
        emitVoiceRecordingStatus("error", null, 0, reason);
    }

    private void emitVoiceRecordingStatus(String status, String audioBase64, long durationMs, String reason) {
        emitVoiceRecordingStatus(status, audioBase64, durationMs, reason, null);
    }

    private void emitVoiceRecordingStatus(String status, String audioBase64, long durationMs, String reason, String eventId) {
        emitVoiceRecordingStatus(status, audioBase64, durationMs, reason, eventId, null);
    }

    private void emitVoiceRecordingStatus(String status, String audioBase64, long durationMs, String reason, String eventId, String nativeFile) {
        if (bridge == null || bridge.getWebView() == null) return;
        try {
            JSONObject detail = new JSONObject();
            detail.put("schema", VOICE_RECORDING_SCHEMA);
            if (eventId != null) detail.put("sosEventId", eventId);
            if (nativeFile != null) detail.put("nativeFile", nativeFile);
            detail.put("status", status);
            detail.put("capturedAtMs", System.currentTimeMillis());
            detail.put("durationMs", Math.min(durationMs, VOICE_RECORDING_MAX_MS));
            detail.put("contentType", "audio/mp4");
            detail.put("filename", "rg360-voice-" + System.currentTimeMillis() + ".m4a");
            if (audioBase64 != null) detail.put("audioBase64", audioBase64);
            if (reason != null) detail.put("reason", reason);
            final String payload = detail.toString();
            Log.i(TAG, "VoiceRecording " + status + (reason != null ? " " + reason : ""));
            bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + VOICE_RECORDING_EVENT + "', { detail: " + payload + " }))",
                null
            ));
        } catch (JSONException ignored) {
            // All values are primitives, so serialization should not fail.
        }
    }
    private void applyIncidentPhotoCaptureSettings(CaptureRequest.Builder builder) {
        builder.set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO);
        builder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
        builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
        builder.set(CaptureRequest.CONTROL_AWB_MODE, CaptureRequest.CONTROL_AWB_MODE_AUTO);
    }

    private void closeIncidentPhotoCamera(CameraCaptureSession session, CameraDevice camera, Surface previewSurface, SurfaceTexture previewTexture) {
        try { session.close(); } catch (Exception ignored) {}
        try { camera.close(); } catch (Exception ignored) {}
        try { previewSurface.release(); } catch (Exception ignored) {}
        // The TextureView owns previewTexture and releases it when the overlay is removed.
        removeIncidentPreviewOverlay();
    }

    private String findBackCameraId(CameraManager cameraManager) throws CameraAccessException {
        String fallback = null;
        for (String cameraId : cameraManager.getCameraIdList()) {
            if (fallback == null) fallback = cameraId;
            CameraCharacteristics characteristics = cameraManager.getCameraCharacteristics(cameraId);
            Integer facing = characteristics.get(CameraCharacteristics.LENS_FACING);
            if (facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) return cameraId;
        }
        return fallback;
    }

    private Size chooseJpegSize(CameraCharacteristics characteristics) {
        StreamConfigurationMap map = characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        Size fallback = new Size(1280, 960);
        if (map == null) return fallback;

        Size[] sizes = map.getOutputSizes(ImageFormat.JPEG);
        if (sizes == null || sizes.length == 0) return fallback;

        Size best = null;
        Size smallest = sizes[0];
        for (Size size : sizes) {
            if ((long) size.getWidth() * size.getHeight() < (long) smallest.getWidth() * smallest.getHeight()) smallest = size;
            if (size.getWidth() <= 1280 && size.getHeight() <= 960) {
                if (best == null || (long) size.getWidth() * size.getHeight() > (long) best.getWidth() * best.getHeight()) {
                    best = size;
                }
            }
        }
        return best != null ? best : smallest;
    }

    private void emitIncidentPhotoCaptured(String photoBase64) {
        emitIncidentPhoto("captured", photoBase64, null);
    }

    private void emitIncidentPhotoError(String reason) {
        removeIncidentPreviewOverlay();
        emitIncidentPhoto("error", null, reason);
    }

    private void emitIncidentPhoto(String status, String photoBase64, String reason) {
        if (bridge == null || bridge.getWebView() == null) return;
        try {
            JSONObject detail = new JSONObject();
            detail.put("schema", INCIDENT_PHOTO_SCHEMA);
            detail.put("status", status);
            detail.put("capturedAtMs", System.currentTimeMillis());
            if (photoBase64 != null) detail.put("photoBase64", photoBase64);
            if (reason != null) detail.put("reason", reason);
            final String payload = detail.toString();
            Log.i(TAG, "IncidentPhoto " + status + (reason != null ? " " + reason : ""));
            bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + INCIDENT_PHOTO_EVENT + "', { detail: " + payload + " }))",
                null
            ));
        } catch (JSONException ignored) {
            // All values are primitives, so serialization should not fail.
        }
    }

    private void clearLegacyWebViewCacheOnce() {
        SharedPreferences preferences = getSharedPreferences("mxpatrol", MODE_PRIVATE);
        if (preferences.getBoolean(WEBVIEW_CACHE_CLEAR_KEY, false)) return;

        try {
            WebStorage.getInstance().deleteAllData();
            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.removeAllCookies(null);
            cookieManager.flush();
            deleteDatabase("webview.db");
            deleteDatabase("webviewCache.db");
            deleteRecursively(new File(getApplicationInfo().dataDir, "app_webview"));
            deleteRecursively(getCacheDir());
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
                deleteRecursively(getCodeCacheDir());
            }
        } catch (Exception error) {
            Log.w(TAG, "Failed to clear legacy WebView cache", error);
        } finally {
            preferences.edit().putBoolean(WEBVIEW_CACHE_CLEAR_KEY, true).apply();
        }
    }

    private void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;

        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }

        if (!file.delete() && file.exists()) {
            Log.w(TAG, "Failed to delete WebView cache path: " + file.getAbsolutePath());
        }
    }

    private void emitHardwareKey(KeyEvent event, long durationMs, String action, String emergencyEventId) {
        if (bridge == null) return;

        try {
            final int keyCode = event.getKeyCode();

            JSONObject key = new JSONObject();
            key.put("code", keyCode);
            key.put("name", KeyEvent.keyCodeToString(keyCode));
            key.put("scanCode", event.getScanCode());

            JSONObject device = new JSONObject();
            device.put("id", event.getDeviceId());
            device.put("source", event.getSource());

            JSONObject timing = new JSONObject();
            timing.put("durationMs", Math.max(0, durationMs));
            timing.put("eventTimeMs", event.getEventTime());
            timing.put("downTimeMs", event.getDownTime());
            timing.put("emittedAtMs", System.currentTimeMillis());

            JSONObject detail = new JSONObject();
            detail.put("schema", HARDWARE_KEY_SCHEMA);
            if (emergencyEventId != null) detail.put("sosEventId", emergencyEventId);
            detail.put("keyCode", keyCode);
            detail.put("keyName", KeyEvent.keyCodeToString(keyCode));
            detail.put("durationMs", Math.max(0, durationMs));
            detail.put("sosCandidate", isSosCandidate(keyCode));
            detail.put("action", action);
            detail.put("key", key);
            detail.put("device", device);
            detail.put("timing", timing);
            detail.put("repeatCount", event.getRepeatCount());
            detail.put("metaState", event.getMetaState());
            final String payload = detail.toString();
            Log.i(TAG, payload);
            bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + HARDWARE_KEY_EVENT + "', { detail: " + payload + " }))",
                null
            ));
        } catch (JSONException ignored) {
            // All values are primitives, so serialization should not fail.
        }
    }

    private boolean isSosCandidate(int keyCode) {
        return keyCode == 1079
            || (keyCode >= KeyEvent.KEYCODE_F1 && keyCode <= KeyEvent.KEYCODE_F4)
            || (keyCode >= KeyEvent.KEYCODE_BUTTON_1 && keyCode <= KeyEvent.KEYCODE_BUTTON_4)
            || (keyCode >= 285 && keyCode <= 288);
    }
}
