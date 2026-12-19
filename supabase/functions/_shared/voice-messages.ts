// Rules shared by the control room voice services: who may reach which RG360,
// the owner-set minimum playback volume, and when an undelivered message is stale.

export const DEFAULT_MIN_VOLUME_PERCENT = 70;
export const VOICE_MESSAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const VOICE_AUDIO_BUCKET = "incident-reports";
export const VOICE_FETCH_BATCH = 5;

export type VoiceSenderRole = "owner" | "admin" | "supervisor";
export type VoiceSender = { role: VoiceSenderRole; allowedSiteIds: string[] };
export type VoiceDevice = { id: string; site_id: string | null; device_identifier: string | null; secure_mode_status?: string | null };
export type VoiceRecipientResult<T extends VoiceDevice> =
  | { ok: true; recipients: T[] }
  | { ok: false; status: number; error: string };

export function clampVolumePercent(value: unknown, fallback = DEFAULT_MIN_VOLUME_PERCENT): number {
  const parsed = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

/** Platform owners and company admins reach every company device; a supervisor only reaches assigned sites. */
export function resolveVoiceSender(input: { platformRole: string | null; roles: string[]; supervisorSiteIds: string[] }): VoiceSender | null {
  if (input.platformRole === "owner") return { role: "owner", allowedSiteIds: [] };
  if (input.roles.includes("admin")) return { role: "admin", allowedSiteIds: [] };
  if (input.roles.includes("supervisor")) return { role: "supervisor", allowedSiteIds: Array.from(new Set(input.supervisorSiteIds)) };
  return null;
}

const blocked = (device: VoiceDevice) => ["revoked", "disabled"].includes(String(device.secure_mode_status ?? ""));

/**
 * `devices` must already be limited to the sender's company and to paired guard devices.
 * Selected devices are matched by identifier whatever site the dashboard is showing;
 * a site broadcast needs an explicit site the sender is authorized for.
 */
export function resolveVoiceRecipients<T extends VoiceDevice>(input: {
  sender: VoiceSender;
  mode: "selected" | "site";
  siteId: string | null;
  identifiers: string[];
  devices: T[];
}): VoiceRecipientResult<T> {
  const { sender, mode, siteId, devices } = input;
  const supervisor = sender.role === "supervisor";
  if (supervisor && !sender.allowedSiteIds.length) return { ok: false, status: 403, error: "Supervisor site authorization required" };
  const siteAllowed = (id: string | null) => !supervisor || (id !== null && sender.allowedSiteIds.includes(id));

  if (mode === "site") {
    if (!siteId) return { ok: false, status: 400, error: "Choose a site for a site-wide broadcast" };
    if (!siteAllowed(siteId)) return { ok: false, status: 403, error: "You are not authorized for this site" };
    const recipients = devices.filter((device) => device.site_id === siteId && !blocked(device));
    if (!recipients.length) return { ok: false, status: 404, error: "No eligible paired RG360 devices found at this site" };
    return { ok: true, recipients };
  }

  const identifiers = Array.from(new Set(input.identifiers.map((value) => String(value).trim()).filter(Boolean)));
  if (!identifiers.length) return { ok: false, status: 400, error: "Choose at least one device or use site broadcast" };
  const matched = devices.filter((device) => device.device_identifier !== null && identifiers.includes(device.device_identifier));
  if (matched.length !== identifiers.length) return { ok: false, status: 404, error: "A selected device is not a paired RG360 in your company" };
  if (matched.some((device) => !siteAllowed(device.site_id))) return { ok: false, status: 403, error: "A selected device is outside your assigned sites" };
  const recipients = matched.filter((device) => !blocked(device));
  if (recipients.length !== matched.length) return { ok: false, status: 409, error: "A selected device is disabled or revoked" };
  return { ok: true, recipients };
}

export function voiceAudioPathPrefix(companyId: string) {
  return `${companyId}/control-room/audio/`;
}

export function isCompanyVoiceAudioPath(path: string, companyId: string) {
  return path.startsWith(voiceAudioPathPrefix(companyId)) && !path.includes("..");
}

export function isVoiceMessageExpired(issuedAt: string | null | undefined, nowMs: number, maxAgeMs = VOICE_MESSAGE_MAX_AGE_MS) {
  const issued = issuedAt ? Date.parse(issuedAt) : Number.NaN;
  return Number.isFinite(issued) && nowMs - issued > maxAgeMs;
}

/** A message the device asked to retry later is skipped until that time, so it never blocks newer ones. */
export function isVoiceRetryDue(nextAttemptAt: unknown, nowMs: number) {
  const next = typeof nextAttemptAt === "string" ? Date.parse(nextAttemptAt) : Number.NaN;
  return !Number.isFinite(next) || next <= nowMs;
}

export type DevicePlaybackStatus = "played" | "failed" | "skipped" | "retry";

/** A message counts as delivered only when the device reports that playback finished. */
export function commandStatusForPlayback(status: DevicePlaybackStatus): "executed" | "failed" | "sent" {
  if (status === "played") return "executed";
  if (status === "retry") return "sent";
  return "failed";
}
