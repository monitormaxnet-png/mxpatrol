import { reportWindow, type ReportPeriod } from './report-values.ts';
import type { MxPdfReportInput, MxPdfReportType } from './pdf.ts';

// Callers supply authorized site IDs, never a user-entered scope. Browser clients retain RLS.
export async function loadReportInput(client: any, options: {
  companyId: string; siteIds: string[]; companyName: string; siteName: string;
  type: MxPdfReportType; period: ReportPeriod; now?: Date; templateId?: string; checkpointId?: string;
  // An explicit half-open range (from <= time < to) chosen on the dashboard; replaces the named period.
  range?: { from: string; to: string; label: string };
}): Promise<MxPdfReportInput> {
  const { companyId, siteIds, type } = options;
  if (!companyId || !siteIds.length) throw new Error('No authorized sites for this report');
  const window = options.range ?? reportWindow(options.period, options.now);
  const paged = async (table: string, select: string, timestamp?: string, key = 'id', extra?: (q: any) => any, siteScoped = true) => {
    const all: any[] = [];
    for (let offset = 0; ; offset += 500) {
      let q = client.from(table).select(select).eq('company_id', companyId);
      if (siteScoped) q = q.in('site_id', siteIds);
      if (timestamp) q = q.gte(timestamp, window.from).lt(timestamp, window.to).order(timestamp);
      if (extra) q = extra(q);
      const result = await q.order(key).range(offset, offset + 499);
      if (result.error) throw new Error(`Report data unavailable (${table})`);
      // Defense in depth for service-role callers: reject unexpected rows rather than leak them.
      const data = result.data ?? [];
      if (data.some((row: any) => row.company_id && row.company_id !== companyId || siteScoped && row.site_id && !siteIds.includes(row.site_id))) throw new Error('Report scope mismatch');
      all.push(...data);
      if (data.length < 500) return all;
      if (all.length >= 10000) throw new Error('Report exceeds 10,000 records; choose one site or a shorter period');
    }
  };
  const input: MxPdfReportInput = { type, companyName: options.companyName, siteName: options.siteName,
    periodLabel: window.label, periodFrom: window.from, periodTo: window.to, generatedAt: options.now };
  const [devices, profiles] = await Promise.all([
    paged('devices', 'id, company_id, site_id, device_identifier, device_name'),
    ['sos', 'incident', 'datalog'].includes(type) ? paged('profiles', 'id, company_id, full_name', undefined, 'id', undefined, false) : Promise.resolve([]),
  ]);
  const enrich = (row: any) => {
    const device = devices.find((d: any) => d.id === row.device_id || row.device_identifier && d.device_identifier === row.device_identifier);
    return { ...row, device_name: device?.device_name ?? row.device_name,
      resolver_name: profiles.find((p: any) => p.id === row.resolved_by)?.full_name ?? null,
      acknowledger_name: profiles.find((p: any) => p.id === row.acknowledged_by)?.full_name ?? null,
      guard_name: row.guards?.full_name ?? profiles.find((p: any) => p.id === row.submitted_by)?.full_name ?? null };
  };
  if (['checkpoint_scan', 'device_scan', 'scan_investigations'].includes(type)) {
    input.scans = (await paged('scan_logs', '*, checkpoints(name), sites(name), guards(full_name)', 'scanned_at')).map(enrich);
    input.checkpoints = await paged('checkpoints', 'id, company_id, site_id, name, status, sites(name)');
    if (type === 'checkpoint_scan') {
      const sessions = await paged('patrol_session_reports', '*', 'scheduled_start', 'session_id');
      input.scheduledCheckpoints = sessions.flatMap((s: any) => (s.checkpoints ?? []).map((c: any) => ({ ...c, site_id: s.site_id })));
    }
  } else if (type === 'patrol') {
    input.patrols = (await paged('patrol_session_reports', '*', 'scheduled_start', 'session_id', q => options.templateId && options.templateId !== 'all' ? q.eq('template_id', options.templateId) : q)).map(enrich);
  } else if (type === 'sos') {
    input.alerts = (await paged('alerts', '*, sites(name)', 'created_at', 'id', q => q.eq('type', 'panic_button'))).map(enrich);
  } else if (type === 'incident') {
    input.incidents = (await paged('incidents', '*, sites(name), guards(full_name)', 'created_at')).map(enrich);
    const media = await paged('incident_report_photos', '*');
    // Evidence a controller explicitly attached in the Control Room; media above is already limited to authorized sites.
    const links = await paged('evidence_reviews', 'company_id, media_id, incident_id', undefined, 'id', q => q.eq('decision', 'attached'), false);
    const alerts = await paged('alerts', 'id, company_id, site_id, device_identifier, sos_event_id, is_read, acknowledged_at, resolved_at', undefined, 'id', q => q.eq('type', 'panic_button'));
    input.incidentEvidence = {};
    for (const incident of input.incidents) {
      const alert = alerts.find((a: any) => incident.sos_event_id && a.sos_event_id === incident.sos_event_id && a.device_identifier === incident.device_identifier && a.site_id === incident.site_id);
      incident.linked_sos = alert ?? null;
      const paths = String(incident.description ?? '').split(/[\r\n]+/).map(line => line.split('|').pop()?.trim());
      const attached = media.filter((m: any) => links.some((l: any) => l.incident_id === incident.id && l.media_id === m.id) ||
        m.site_id === incident.site_id && m.device_identifier === incident.device_identifier &&
        (incident.sos_event_id && m.sos_event_id === incident.sos_event_id || paths.includes(m.storage_path)));
      const evidence = { photos: [] as any[], audio: [] as any[] };
      for (const m of attached) {
        if (!m.storage_path.startsWith(companyId + '/')) throw new Error('Evidence scope mismatch');
        const signed = await client.storage.from('incident-reports').createSignedUrl(m.storage_path, 1200);
        const row = { ...m, incident_id: incident.id, signed_url: signed.error ? null : signed.data?.signedUrl ?? null,
          access_note: signed.error ? 'Evidence access unavailable' : undefined };
        (m.media_type === 'audio' ? evidence.audio : evidence.photos).push(row);
      }
      input.incidentEvidence[incident.id] = evidence;
    }
  } else {
    input.datalogs = (await paged('data_log_submissions', '*, checkpoints(name, data_log_label), sites(name)', 'submitted_at', 'id', q => options.checkpointId && options.checkpointId !== 'all' ? q.eq('checkpoint_id', options.checkpointId) : q)).map(enrich);
    const formIds = [...new Set(input.datalogs.map(row => row.form_id).filter(Boolean))];
    if (formIds.length) {
      const fields = await paged('data_log_form_fields', 'id, company_id, form_id, label', undefined, 'id', q => q.in('form_id', formIds), false);
      for (const row of input.datalogs) {
        row.form_fields = fields.filter((field: any) => field.form_id === row.form_id);
        row.field_label = row.form_fields.map((field: any) => field.label).join(', ') || null;
      }
    }
  }
  return input;
}