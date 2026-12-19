import { describe, expect, it } from 'vitest';
import {
  clampVolumePercent, commandStatusForPlayback, isVoiceRetryDue, isCompanyVoiceAudioPath, isVoiceMessageExpired,
  resolveVoiceRecipients, resolveVoiceSender, VOICE_MESSAGE_MAX_AGE_MS,
} from '../../supabase/functions/_shared/voice-messages';

const devices = [
  { id: 'd1', site_id: 'site-a', device_identifier: 'rg-a', secure_mode_status: 'active' },
  { id: 'd2', site_id: 'site-b', device_identifier: 'rg-b', secure_mode_status: null },
  { id: 'd3', site_id: null, device_identifier: 'rg-none', secure_mode_status: null },
  { id: 'd4', site_id: 'site-a', device_identifier: 'rg-revoked', secure_mode_status: 'revoked' },
];
const admin = resolveVoiceSender({ platformRole: null, roles: ['admin'], supervisorSiteIds: [] })!;
const supervisorA = resolveVoiceSender({ platformRole: null, roles: ['supervisor'], supervisorSiteIds: ['site-a'] })!;

describe('who may send device voice messages', () => {
  it('rejects guards and role-less users', () => {
    expect(resolveVoiceSender({ platformRole: null, roles: ['guard'], supervisorSiteIds: [] })).toBeNull();
    expect(resolveVoiceSender({ platformRole: null, roles: [], supervisorSiteIds: [] })).toBeNull();
  });
  it('treats the platform owner and admins as company-wide', () => {
    expect(resolveVoiceSender({ platformRole: 'owner', roles: [], supervisorSiteIds: [] })?.role).toBe('owner');
    expect(admin.role).toBe('admin');
  });
});

describe('selected-device targeting', () => {
  it('reaches a selected device whatever site the dashboard shows, including one without a site', () => {
    const result = resolveVoiceRecipients({ sender: admin, mode: 'selected', siteId: null, identifiers: ['rg-b', 'rg-none'], devices });
    expect(result.ok && result.recipients.map((d) => d.id)).toEqual(['d2', 'd3']);
  });
  it('requires at least one device', () => {
    expect(resolveVoiceRecipients({ sender: admin, mode: 'selected', siteId: null, identifiers: [], devices })).toMatchObject({ ok: false, status: 400 });
  });
  it('rejects a device that is not a paired RG360 of the company', () => {
    expect(resolveVoiceRecipients({ sender: admin, mode: 'selected', siteId: null, identifiers: ['rg-a', 'other-company'], devices })).toMatchObject({ ok: false, status: 404 });
  });
  it('rejects a revoked device instead of silently skipping it', () => {
    expect(resolveVoiceRecipients({ sender: admin, mode: 'selected', siteId: null, identifiers: ['rg-revoked'], devices })).toMatchObject({ ok: false, status: 409 });
  });
  it('keeps a supervisor inside assigned sites', () => {
    expect(resolveVoiceRecipients({ sender: supervisorA, mode: 'selected', siteId: null, identifiers: ['rg-a'], devices })).toMatchObject({ ok: true });
    expect(resolveVoiceRecipients({ sender: supervisorA, mode: 'selected', siteId: null, identifiers: ['rg-a', 'rg-b'], devices })).toMatchObject({ ok: false, status: 403 });
    expect(resolveVoiceRecipients({ sender: supervisorA, mode: 'selected', siteId: null, identifiers: ['rg-none'], devices })).toMatchObject({ ok: false, status: 403 });
  });
  it('denies a supervisor with no assigned sites', () => {
    const unassigned = resolveVoiceSender({ platformRole: null, roles: ['supervisor'], supervisorSiteIds: [] })!;
    expect(resolveVoiceRecipients({ sender: unassigned, mode: 'selected', siteId: null, identifiers: ['rg-a'], devices })).toMatchObject({ ok: false, status: 403 });
  });
});

describe('site-wide broadcast', () => {
  it('requires an explicitly selected site', () => {
    expect(resolveVoiceRecipients({ sender: admin, mode: 'site', siteId: null, identifiers: [], devices })).toMatchObject({ ok: false, status: 400 });
  });
  it('reaches only eligible devices of that site', () => {
    const result = resolveVoiceRecipients({ sender: admin, mode: 'site', siteId: 'site-a', identifiers: [], devices });
    expect(result.ok && result.recipients.map((d) => d.id)).toEqual(['d1']);
  });
  it('refuses a supervisor broadcasting to an unassigned site', () => {
    expect(resolveVoiceRecipients({ sender: supervisorA, mode: 'site', siteId: 'site-b', identifiers: [], devices })).toMatchObject({ ok: false, status: 403 });
    expect(resolveVoiceRecipients({ sender: supervisorA, mode: 'site', siteId: 'site-a', identifiers: [], devices })).toMatchObject({ ok: true });
  });
});

describe('delivery rules', () => {
  it('counts a message as delivered only when playback finished', () => {
    expect(commandStatusForPlayback('played')).toBe('executed');
    expect(commandStatusForPlayback('retry')).toBe('sent');
    expect(commandStatusForPlayback('failed')).toBe('failed');
  });
  it('skips a message until its next attempt is due, so newer messages are not held back', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(isVoiceRetryDue(undefined, now)).toBe(true);
    expect(isVoiceRetryDue('2026-12-19T12:05:00Z', now)).toBe(false);
    expect(isVoiceRetryDue('2026-12-19T11:59:00Z', now)).toBe(true);
  });
  it('keeps the minimum volume between 0 and 100 and defaults to 70', () => {
    expect(clampVolumePercent(undefined)).toBe(70);
    expect(clampVolumePercent(140)).toBe(100);
    expect(clampVolumePercent(-5)).toBe(0);
    expect(clampVolumePercent(85)).toBe(85);
  });
  it('only signs audio stored under the device company', () => {
    expect(isCompanyVoiceAudioPath('co-1/control-room/audio/x.webm', 'co-1')).toBe(true);
    expect(isCompanyVoiceAudioPath('co-2/control-room/audio/x.webm', 'co-1')).toBe(false);
    expect(isCompanyVoiceAudioPath('co-1/control-room/audio/../../co-2/x.webm', 'co-1')).toBe(false);
  });
  it('expires a message that was never delivered within a day', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(isVoiceMessageExpired('2026-12-19T11:00:00Z', now)).toBe(false);
    expect(isVoiceMessageExpired(new Date(now - VOICE_MESSAGE_MAX_AGE_MS - 1).toISOString(), now)).toBe(true);
  });
});
