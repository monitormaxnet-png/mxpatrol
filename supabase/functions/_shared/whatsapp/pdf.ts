import { REPORT_TIMEZONE, friendlyName, elapsedSeconds, recordedData, reportSosStatus } from './report-values.ts';
import { MX_PATROL_REPORT_BRANDING, MX_PATROL_REPORT_TAGLINE, TTECH_MX_PATROL_LOGO_SRC } from './report-branding.ts';
export type MxPdfReportType = "checkpoint_scan" | "device_scan" | "patrol" | "sos" | "incident" | "datalog" | "scan_investigations";

export type MxPdfEvidencePhoto = {
  id?: string;
  incident_id?: string | null;
  storage_path: string;
  signed_url?: string | null;
  filename?: string | null;
  device_identifier?: string | null;
  captured_at?: string | null;
  created_at?: string | null;
};

export type MxPdfEvidenceAudio = {
  id?: string;
  incident_id?: string | null;
  storage_path?: string | null;
  signed_url?: string | null;
  filename?: string | null;
  device_identifier?: string | null;
  captured_at?: string | null;
  created_at?: string | null;
  duration_seconds?: number | null;
};

export type MxPdfIncidentEvidence = {
  photos?: MxPdfEvidencePhoto[];
  audio?: MxPdfEvidenceAudio[];
};

export type MxPdfReportInput = {
  type: MxPdfReportType;
  companyName: string;
  siteName: string;
  periodLabel: string;
  generatedAt?: Date;
  periodFrom?: string;
  periodTo?: string;
  scheduledCheckpoints?: any[];
  scans?: any[];
  patrols?: any[];
  alerts?: any[];
  incidents?: any[];
  datalogs?: any[];
  checkpoints?: any[];
  incidentEvidence?: Record<string, MxPdfIncidentEvidence>;
};

export const MX_PDF_REPORT_TYPES: Array<{ type: MxPdfReportType; label: string; action: string }> = [
  { type: "checkpoint_scan", label: "Checkpoint Scan Report", action: "report:checkpoint_scan" },
  { type: "device_scan", label: "Device Scan Report", action: "report:device_scan" },
  { type: "patrol", label: "Patrol Report", action: "report:patrol" },
  { type: "sos", label: "SOS Report", action: "report:sos" },
  { type: "incident", label: "Incident Report", action: "report:incident" },
  { type: "datalog", label: "Datalog Report", action: "report:datalog" },
];

export const MX_MANAGEMENT_PDF_REPORT_TYPES: Array<{ type: MxPdfReportType; label: string; action: string }> = [
  ...MX_PDF_REPORT_TYPES,
  { type: "scan_investigations", label: "Scan Investigations", action: "report:scan_investigations" },
];

const TZ = REPORT_TIMEZONE;
export const MX_PATROL_REPORT_LOGO_SRC = TTECH_MX_PATROL_LOGO_SRC;


const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char] ?? char));

export function formatReportDateTime(value?: string | Date | null): string {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: TZ,
  }).format(date).replace(",", " -");
}

function reportTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: TZ }).format(date);
}

function reportDate(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: TZ }).format(date);
}

function compactScanCellTime(value?: string | null, oneDay = false): string {
  if (!value) return "-";
  const time = reportTime(value);
  if (oneDay) return time;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return time;
  const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: TZ }).format(date).replace(/\s/g, " ");
  return day + " " + time;
}

function isOneDayReportPeriod(periodLabel?: string | null): boolean {
  const label = String(periodLabel ?? "").toLowerCase();
  return label === "today" || label === "yesterday" || /^\d{1,2}\s+[a-z]{3,}\s+\d{4}$/.test(label);
}
function timeBucket(value?: string | null): string {
  const time = reportTime(value);
  return time === "-" ? "Unknown" : `${time.slice(0, 2)}:00`;
}

function checkpointName(row: any): string {
  return friendlyName(row?.checkpoints?.name ?? row?.checkpoint_name_snapshot ?? row?.checkpoint_name ?? "Unassigned checkpoint");
}
const STANDARD_REPORT_EXCLUDED_SCAN_STATUSES = new Set([
  "unregistered",
  "pending_registration",
  "pending",
  "ignored",
  "dismissed",
  "rejected",
  "failed",
  "unknown",
]);

export function isRegisteredCheckpointScan(row: any): boolean {
  const status = String(row?.tag_status ?? "").trim().toLowerCase();
  if (status && STANDARD_REPORT_EXCLUDED_SCAN_STATUSES.has(status)) return false;
  return Boolean(row?.checkpoint_id);
}

function registeredCheckpointScans(scans: any[]): any[] {
  return scans.filter(isRegisteredCheckpointScan);
}

function registeredDatalogEntries(datalogs: any[]): any[] {
  return datalogs.filter((row) => Boolean(row?.checkpoint_id));
}

function deviceName(row: any): string {
  return row?.device_name ?? row?.devices?.device_name ?? row?.device_identifier ?? row?.devices?.device_identifier ?? row?.device_id ?? "Unknown device";
}

function incidentId(row: any): string {
  const raw = String(row?.incident_number ?? row?.incident_id ?? row?.id ?? "").trim();
  return raw ? (raw.startsWith("INC-") ? raw : `INC-${raw.slice(0, 8).toUpperCase()}`) : "INC-UNKNOWN";
}


function scanUid(row: any): string {
  return String(row?.tag_uid ?? row?.scanned_uid ?? row?.checkpoints?.nfc_tag_id ?? "-");
}

function scanResult(row: any): string {
  const parts = [row?.tag_status, row?.patrol_match_status, row?.patrol_validation_status, row?.data_log_status]
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== "")
    .map(statusText);
  return parts.length ? parts.join(" / ") : "Recorded";
}

function scanGps(row: any): string {
  if (row?.gps_lat == null || row?.gps_lng == null) return "-";
  const accuracy = row?.gps_accuracy == null ? "" : " (+/-" + row.gps_accuracy + "m)";
  return String(row.gps_lat) + ", " + String(row.gps_lng) + accuracy;
}

function scanSyncLabel(row: any): string {
  if (row?.is_offline_sync) return row?.created_at ? "Synced " + formatReportDateTime(row.created_at) : "Synced later";
  return "Online";
}

function scanPatrolContext(row: any): string {
  const session = row?.patrol_sessions;
  const sessionRoute = Array.isArray(session?.patrol_routes) ? session.patrol_routes[0] : session?.patrol_routes;
  const sessionTemplate = Array.isArray(session?.patrol_templates) ? session.patrol_templates[0] : session?.patrol_templates;
  const route = Array.isArray(row?.patrol_routes) ? row.patrol_routes[0] : row?.patrol_routes;
  const schedule = Array.isArray(row?.patrol_schedules) ? row.patrol_schedules[0] : row?.patrol_schedules;
  const template = Array.isArray(row?.patrol_templates) ? row.patrol_templates[0] : row?.patrol_templates;
  const labels = [
    session?.id ? "Session " + String(session.id).slice(0, 8) : null,
    sessionRoute?.name ?? route?.name ?? null,
    schedule?.name ? "Schedule " + schedule.name : null,
    sessionTemplate?.name ?? template?.name ?? null,
  ].filter(Boolean);
  return labels.length ? labels.join(" / ") : "No patrol context";
}

function datalogValue(row: any): string {
  const submission = Array.isArray(row?.data_log_submissions) ? row.data_log_submissions[0] : row?.data_log_submissions;
  return String(row?.datalog_value ?? submission?.datalog_value ?? row?.data_log_status ?? "-");
}

function scanInvestigationSummary(scans: any[]): string {
  const unregistered = scans.filter((row) => String(row?.tag_status ?? "").toLowerCase().includes("unregistered") || String(row?.tag_status ?? "").toLowerCase().includes("unknown")).length;
  const patrolExceptions = scans.filter((row) => {
    const status = String(row?.patrol_match_status ?? row?.patrol_validation_status ?? "").toLowerCase();
    return status && !["matched", "valid", "accepted", "scheduled", "registered"].includes(status);
  }).length;
  const offline = scans.filter((row) => row?.is_offline_sync).length;
  return "Unregistered/unknown: " + unregistered + " | Patrol exceptions: " + patrolExceptions + " | Offline synced: " + offline;
}

function filenameFromPath(path?: string | null): string {
  if (!path) return "Evidence file";
  return path.split("/").filter(Boolean).pop() ?? path;
}

function incidentEvidenceFor(input: MxPdfReportInput, row: any): Required<MxPdfIncidentEvidence> {
  const key = String(row?.id ?? row?.incident_id ?? incidentId(row));
  const evidence = input.incidentEvidence?.[key] ?? input.incidentEvidence?.[incidentId(row)] ?? {};
  return { photos: evidence.photos ?? [], audio: evidence.audio ?? [] };
}

function durationLabel(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "-";
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function evidenceCounts(input: MxPdfReportInput, row: any) {
  const evidence = incidentEvidenceFor(input, row);
  return { photos: evidence.photos.length, audio: evidence.audio.length };
}
function siteName(row: any): string {
  return friendlyName(row?.sites?.name ?? row?.site_name ?? row?.checkpoints?.sites?.name ?? "Unassigned site");
}

function statusText(value: unknown): string {
  return String(value ?? "-").replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

const DEFAULT_CHECKPOINT_SCAN_TIME_COLUMNS = ["00:00", "01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00"];

function checkpointOptionName(checkpoint: any): string {
  return friendlyName(checkpoint?.name ?? checkpoint?.checkpoint_name ?? checkpoint?.checkpoint_name_snapshot ?? "Checkpoint");
}

export function cleanIncidentDescription(row: any): string {
  const raw = String(row?.description ?? row?.title ?? '');
  const cleaned = raw
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '')
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?\b/g, '')
    .replace(/\b(held|hold(?: duration)?|button held)\s*(for)?\s*:?\s*\d+(\.\d+)?\s*(ms|s|sec|secs|seconds)\b/gi, '')
    .replace(/\b(hardware|hw|key ?code|keycode|device[_ ]?id|imei|serial|uid|mac|source[_ ]?code)\s*[:=#]?\s*[A-Za-z0-9_:.-]+/gi, '')
    .replace(/\b(company|site|event|incident|alert|sos)[_ ]?id\s*[:=#]?\s*\S+/gi, '')
    .replace(/\b[\w-]+\/[\w./-]+\.(jpe?g|png|webm|m4a|mp3|aac|wav|ogg)\b/gi, '')
    .replace(/\b0x[0-9a-f]+\b/gi, '')
    .replace(/[\[\(]\s*[,;|]?\s*[\]\)]/g, '')
    .replace(/\s*[,;|]\s*(?=[,;|.]|$)/g, '')
    .replace(/\s{2,}/g, ' ').replace(/\s+([.,;])/g, '$1').trim().replace(/^[,;:|.\s-]+|[,;:|\s-]+$/g, '');
  return cleaned || friendlyName(row?.title ?? 'Incident reported');
}

export function buildCheckpointScanMatrix(scans: any[], checkpoints: any[] = [], options: { oneDay?: boolean } = {}) {
  scans = registeredCheckpointScans(scans);
  const checkpointNames = new Set<string>();
  checkpoints.forEach((checkpoint) => checkpointNames.add(checkpointOptionName(checkpoint)));
  scans.forEach((scan) => checkpointNames.add(checkpointName(scan)));
  const scannedColumns = Array.from(new Set(scans.map((scan) => timeBucket(scan.scanned_at)))).sort();
  const columns = options.oneDay ? DEFAULT_CHECKPOINT_SCAN_TIME_COLUMNS : scannedColumns.length ? scannedColumns : DEFAULT_CHECKPOINT_SCAN_TIME_COLUMNS;
  const rows = Array.from(checkpointNames).sort().map((checkpoint) => {
    const cells = columns.map((column) => scans
      .filter((scan) => checkpointName(scan) === checkpoint && timeBucket(scan.scanned_at) === column)
      .map((scan) => compactScanCellTime(scan.scanned_at, options.oneDay)));
    return { label: checkpoint, cells };
  });
  return { columns, rows };
}

export function buildDeviceScanMatrix(scans: any[], checkpoints: any[] = [], options: { oneDay?: boolean } = {}) {
  scans = registeredCheckpointScans(scans);
  const devices = Array.from(new Set(scans.map(deviceName))).sort();
  const configuredCheckpointNames = checkpoints.map(checkpointOptionName).filter(Boolean);
  const scannedCheckpointNames = scans.map(checkpointName);
  const columns = Array.from(new Set([...configuredCheckpointNames, ...scannedCheckpointNames])).sort();
  const rows = devices.map((device) => {
    const cells = columns.map((checkpoint) => scans
      .filter((scan) => deviceName(scan) === device && checkpointName(scan) === checkpoint)
      .map((scan) => compactScanCellTime(scan.scanned_at, options.oneDay)));
    return { label: device, cells };
  });
  return { columns, rows };
}

function table(headers: string[], rows: string[][]): string {
  const head = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("");
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((cell) => `<td>${cell || "-"}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}">No records match this report.</td></tr>`;
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function matrixTable(firstHeader: string, columns: string[], rows: Array<{ label: string; cells: string[][] }>): string {
  return table([firstHeader, ...columns], rows.map((row) => [escapeHtml(row.label), ...row.cells.map((values) => values.length ? values.map(escapeHtml).join("<br>") : "-")]));
}

function patrolReportStatus(row: any): string {
  const status = String(row?.status ?? "").toLowerCase();
  if (status.includes("missed")) return "Missed";
  if (status.includes("incomplete")) return "Incomplete";
  if (status.includes("late") || status.includes("delayed")) return "Late";
  if (status.includes("complete")) return "Completed";
  return statusText(row?.status);
}

function completedCheckpointCount(row: any): number {
  return Number(row?.checkpoint_completed ?? row?.completed_checkpoints ?? row?.completed_required_count ?? 0);
}

function expectedCheckpointCount(row: any): number {
  return Number(row?.checkpoint_total ?? row?.expected_checkpoints ?? row?.total_required_count ?? 0);
}

function missedCheckpointCount(row: any): number {
  const explicit = row?.missed_checkpoint_count ?? row?.missed_checkpoints;
  if (explicit !== undefined && explicit !== null) return Number(explicit) || 0;
  if (Array.isArray(row.checkpoints)) return row.checkpoints.filter((c: any) => c.status === "missed" && c.required !== false).length;
  if (!["missed", "incomplete"].includes(String(row.status))) return 0;
  return Math.max(expectedCheckpointCount(row) - completedCheckpointCount(row), 0);
}

function checkpointProgressLabel(row: any): string {
  return completedCheckpointCount(row) + " / " + expectedCheckpointCount(row);
}

function lateDuration(row: any): string {
  if (!row?.scheduled_start || !row?.actual_start) return "-";
  const diff = new Date(row.actual_start).getTime() - new Date(row.scheduled_start).getTime();
  if (!Number.isFinite(diff) || diff <= 0) return "-";
  const minutes = Math.round(diff / 60000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function contentFor(input: MxPdfReportInput): { title: string; subtitle: string; html: string; totals: string } {
  const model = reportTableModel(input);
  return { title: model.title, subtitle: model.subtitle, totals: model.totals,
    // Checkpoint Scan cells without a scan stay blank on screen, exactly as in the PDF.
    html: table([model.firstHeader, ...model.headers], model.rows.map(row => row.map(cell => {
      const html = escapeHtml(cell).replace(/\n/g, '<br>');
      return input.type === 'checkpoint_scan' && !html ? '&nbsp;' : html;
    }))) };
}

function buildIncidentEvidenceHtml(input: MxPdfReportInput): string {
  if (input.type !== "incident") return "";
  const incidents = input.incidents ?? [];
  const cards: string[] = [];
  const audioRows: string[][] = [];

  incidents.forEach((incident, incidentIndex) => {
    const id = incidentId(incident);
    const evidence = incidentEvidenceFor(input, incident);
    evidence.photos.forEach((photo, photoIndex) => {
      const captured = photo.captured_at ?? photo.created_at ?? incident.created_at;
      cards.push(`<article class="photo-card">${photo.signed_url ? `<img src="${escapeHtml(photo.signed_url)}" alt="Evidence photo ${photoIndex + 1} for ${escapeHtml(id)}">` : `<div class="photo-empty">Photo</div>`}<h4>Photo ${photoIndex + 1}</h4><p>${escapeHtml(formatReportDateTime(captured))}</p><p><b>Incident:</b> ${escapeHtml(id)}</p><p><b>Device:</b> ${escapeHtml(photo.device_identifier ?? deviceName(incident))}</p><p class="file-name">${escapeHtml(photo.filename ?? filenameFromPath(photo.storage_path))}</p></article>`);
    });
    evidence.audio.forEach((audio, audioIndex) => {
      const captured = audio.captured_at ?? audio.created_at ?? incident.created_at;
      audioRows.push([
        String(audioRows.length + 1),
        escapeHtml(formatReportDateTime(captured)),
        escapeHtml(id),
        escapeHtml(audio.device_identifier ?? deviceName(incident)),
        escapeHtml(durationLabel(audio.duration_seconds)),
        escapeHtml(audio.filename ?? filenameFromPath(audio.storage_path)),
      ]);
    });
    if (evidence.photos.length === 0 && evidence.audio.length === 0) {
      audioRows.push([String(audioRows.length + 1), escapeHtml(formatReportDateTime(incident.created_at)), escapeHtml(id), escapeHtml(deviceName(incident)), "-", "No attached audio"]);
    }
    if (incidentIndex < incidents.length - 1 && evidence.photos.length) cards.push('<div class="incident-divider"></div>');
  });

  const totalPhotos = cards.filter((card) => card.includes("photo-card")).length;
  const totalAudio = audioRows.filter((row) => row[5] !== "No attached audio").length;
  return `<section class="evidence-section"><div class="section-title"><div><h2>Attached Evidence</h2><p>Photos and audio recordings linked to this incident report</p></div><span>${totalPhotos} Photo(s) &middot; ${totalAudio} Audio Recording(s)</span></div><h3>Photos</h3>${totalPhotos ? `<div class="photo-grid">${cards.join("")}</div>` : `<p class="empty-evidence">No attached photos for this report.</p>`}<h3>Audio Recordings</h3>${table(["#", "Date & Time", "Incident", "Device", "Duration", "Filename"], audioRows)}</section>`;
}
export function buildMxPdfReportHtml(input: MxPdfReportInput): string {
  const generatedAt = input.generatedAt ?? new Date();
  const content = contentFor(input);
  const evidenceHtml = buildIncidentEvidenceHtml(input);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(content.title)}</title><style>
    @page { size: A4 landscape; margin: 11mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #08254a; font-family: Arial, Helvetica, sans-serif; background: #fff; overflow: auto; }
    .page { min-height: 186mm; width: 100%; min-width: 0; display: flex; flex-direction: column; }
    header { display: grid; grid-template-columns: 1fr 1.2fr; gap: 24px; align-items: start; border-bottom: 3px solid #0d477d; padding-bottom: 12px; }
    .brand { display: flex; align-items: center; min-height: 72px; }
    .brand-logo { width: 172px; max-height: 76px; object-fit: contain; object-position: left center; }
    .meta { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; font-size: 11px; }
    .meta b { color: #0a2f5f; }
    .title { margin: 20px 0 12px; display: flex; justify-content: space-between; gap: 20px; }
    .title h2 { margin: 0; color: #0a2f5f; font-size: 24px; }
    .title p { margin: 3px 0 0; font-size: 14px; color: #064989; }
    table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: 10px; }
    th { position: sticky; top: 0; z-index: 3; min-width: 0; background: #0a376a; color: #fff; padding: 8px 6px; text-align: left; border: 1px solid #7ea4c7; }
    td { min-width: 0; padding: 7px 6px; border: 1px solid #c8d8e8; vertical-align: top; color: #102a43; overflow-wrap: anywhere; word-break: normal; }
    th:first-child, td:first-child { position: sticky; left: 0; width: 16%; z-index: 2; }
    th:first-child { z-index: 4; }
    td:first-child { background: #fff; font-weight: 700; color: #08254a; }
    tbody tr:nth-child(even) td { background: #f6fbff; }
    tbody tr:nth-child(even) td:first-child { background: #f6fbff; }
    .totals { margin-top: 14px; padding: 10px 14px; background: #eef6fd; border-radius: 4px; font-weight: 800; color: #0a2f5f; }
    .evidence-section { margin-top: 18px; }
    .section-title { display: flex; justify-content: space-between; gap: 18px; align-items: center; margin-bottom: 14px; padding: 10px 12px; background: #eef6fd; border-radius: 4px; }
    .section-title h2 { margin: 0; color: #0a2f5f; font-size: 22px; }
    .section-title p { margin: 3px 0 0; color: #064989; font-size: 12px; }
    .section-title span { font-size: 12px; font-weight: 800; color: #0a2f5f; white-space: nowrap; }
    .evidence-section h3 { margin: 14px 0 8px; color: #0a2f5f; font-size: 16px; }
    .photo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .photo-card { break-inside: avoid; border: 1px solid #c8d8e8; border-radius: 4px; padding: 8px; background: #fff; }
    .photo-card img, .photo-empty { width: 100%; height: 118px; object-fit: contain; border-radius: 3px; background: #eef6fd; display: grid; place-items: center; color: #6d87a3; font-weight: 800; }
    .photo-card h4 { margin: 8px 0 4px; color: #0a2f5f; }
    .photo-card p { margin: 2px 0; font-size: 10px; color: #102a43; }
    .file-name { overflow-wrap: anywhere; color: #42627f !important; }
    .empty-evidence { padding: 12px; border: 1px dashed #aac3dc; color: #42627f; }
    .incident-divider { display: none; }
    footer { margin-top: auto; display: flex; justify-content: space-between; align-items: end; padding-top: 16px; color: #0a2f5f; font-size: 11px; font-weight: 700; }
    .footer-brand { display: flex; align-items: center; gap: 12px; }
    .footer-brand img { width: 96px; height: auto; object-fit: contain; }
    .wave { height: 28px; margin-top: 10px; background: linear-gradient(160deg, transparent 0 45%, rgba(80, 169, 229, 0.22) 46% 100%); }
    thead { display: table-header-group; } tr { break-inside: avoid; }
    @media print { th, td { position: static !important; } body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  </style></head><body><main class="page"><header><div class="brand"><img class="brand-logo" src="${MX_PATROL_REPORT_LOGO_SRC}" alt="${MX_PATROL_REPORT_BRANDING.logoAlt}" /></div><div class="meta"><b>Company:</b><span>${escapeHtml(input.companyName)}</span><b>Site:</b><span>${escapeHtml(input.siteName)}</span><b>Report Type:</b><span>${escapeHtml(content.title)}</span><b>Report Period:</b><span>${escapeHtml(reportPeriodLabel(input))}</span><b>Generated On:</b><span>${escapeHtml(formatReportDateTime(generatedAt))}</span></div></header><section class="title"><div><h2>${escapeHtml(content.title)}</h2><p>${escapeHtml(content.subtitle)}</p></div><div>People | Sites | Security | Safer Tomorrow</div></section>${content.html}<div class="totals">${escapeHtml(content.totals)}</div>${evidenceHtml}<div class="wave"></div><footer><span class="footer-brand"><img src="${MX_PATROL_REPORT_LOGO_SRC}" alt="${MX_PATROL_REPORT_BRANDING.logoAlt}" /><span>${escapeHtml(MX_PATROL_REPORT_TAGLINE)}</span></span><span>Botswana local time (UTC+2)</span></footer></main></body></html>`;
}

function pdfEscape(value: unknown): string {
  return String(value ?? "").split("").map((char) => {
    const code = char.charCodeAt(0);
    if (char === "\\" || char === "(" || char === ")") return "\\" + char;
    if (code === 10 || code === 13) return " ";
    return char;
  }).join("");
}

type PdfTableModel = { title: string; subtitle: string; totals: string; orientation: "portrait" | "landscape"; firstHeader: string; headers: string[]; rows: string[][]; evidence?: string[][]; compactWide?: boolean };
type PdfReportLogo = { width: number; height: number; hex: string };

function reportFilename(input: MxPdfReportInput): string {
  const type = input.type.split("_").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("-");
  const period = input.periodLabel.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "Report";
  return "MX-Patrol-" + type + "-Report-" + period + ".pdf";
}

export function reportPeriodLabel(input: MxPdfReportInput): string {
  return input.periodFrom && input.periodTo ? `${input.periodLabel}: ${formatReportDateTime(input.periodFrom)} to ${formatReportDateTime(input.periodTo)} (UTC+2)` : input.periodLabel;
}
export function responseDuration(row: any): number | null {
  return elapsedSeconds(row.event_occurred_at ?? row.created_at, row.acknowledged_at);
}
function elapsedLabel(value: number | null): string {
  if (value == null) return '-';
  return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`;
}
export function reportTableModel(input: MxPdfReportInput): PdfTableModel {
  const scans = input.type === 'scan_investigations' ? input.scans ?? [] : registeredCheckpointScans(input.scans ?? []);
  const patrols = input.patrols ?? [];
  const sos = (input.alerts ?? []).filter(row => row.type === 'panic_button' || String(row.title ?? '').toLowerCase().includes('sos'));
  const incidents = input.incidents ?? [];
  const datalogs = registeredDatalogEntries(input.datalogs ?? []);
  const base = { orientation: 'landscape' as const, subtitle: 'Botswana local time (UTC+2)' };
  if (input.type === 'checkpoint_scan') {
    const matrix = buildDatedCheckpointMatrix(input);
    return { ...base, title: 'Checkpoint Scan Report', subtitle: 'Checkpoint scans by time', totals: `Total Checkpoints: ${new Set(matrix.rows.filter(row => !row.label.startsWith(DATE_ROW)).map(row => row.label)).size}`, firstHeader: 'Checkpoint', headers: matrix.columns,
      rows: matrix.rows.map(row => [row.label, ...row.cells.map(c => c.length ? c.join('\n') : '')]), compactWide: true };
  }
  if (input.type === 'device_scan') {
    const matrix = buildDeviceScanMatrix(scans, input.checkpoints ?? [], { oneDay: isOneDayReportPeriod(input.periodLabel) });
    return { ...base, title: 'Device Scan Report', totals: `Total Devices: ${matrix.rows.length} | Recorded Scans: ${scans.length}`, firstHeader: 'Device', headers: matrix.columns, rows: matrix.rows.map(r => [r.label, ...r.cells.map(c => c.join('\n') || '-')]) };
  }
  if (input.type === 'patrol') {
    const counts = ['Completed', 'Late', 'Incomplete', 'Missed'].map(status => `${status}: ${patrols.filter(r => patrolReportStatus(r) === status).length}`).join(' | ');
    return { ...base, title: 'Patrol Report', totals: `Total Patrols: ${patrols.length} | ${counts}`, firstHeader: 'Patrol', headers: ['Site', 'Device', 'Date', 'Scheduled Time', 'Actual Start', 'Completion Time', 'Status', 'Checkpoints', 'Missed Checkpoints', 'Late Time'], rows: patrols.map(row => [friendlyName(row.patrol_name ?? row.schedule_name ?? row.route_name ?? row.template_name ?? row.patrol_routes?.name ?? row.patrol_templates?.name ?? 'Patrol'), siteName(row), deviceName(row), reportDate(row.scheduled_start), reportTime(row.scheduled_start), reportTime(row.actual_start), reportTime(row.actual_end ?? row.finalized_at ?? row.completed_at), patrolReportStatus(row), checkpointProgressLabel(row), String(missedCheckpointCount(row)), lateDuration(row)]) };
  }
  if (input.type === 'sos') {
    const responses = sos.map(responseDuration).filter((n): n is number => n != null);
    return { ...base, title: 'SOS Report', totals: `Total SOS: ${sos.length} | Triggered: ${sos.filter(r => reportSosStatus(r) === 'Triggered').length} | Acknowledged: ${sos.filter(r => reportSosStatus(r) === 'Acknowledged').length} | Resolved: ${sos.filter(r => reportSosStatus(r) === 'Resolved').length} | Average response: ${elapsedLabel(responses.length ? Math.round(responses.reduce((a,b) => a+b,0) / responses.length) : null)}`, firstHeader: 'Triggered Date & Time', headers: ['Device', 'Site', 'Status', 'Acknowledged Date & Time', 'Response Duration', 'Resolved Date & Time', 'Resolution Duration', 'Resolved By', 'Resolution Notes'], rows: sos.map(row => [formatReportDateTime(row.event_occurred_at ?? row.created_at), deviceName(row), siteName(row), reportSosStatus(row), formatReportDateTime(row.acknowledged_at), elapsedLabel(responseDuration(row)), formatReportDateTime(row.resolved_at), elapsedLabel(elapsedSeconds(row.event_occurred_at ?? row.created_at, row.resolved_at)), row.resolver_name ?? 'Not recorded', row.resolution_note ?? '-']) };
  }
  if (input.type === 'incident') {
    const evidence: string[][] = [];
    incidents.forEach(row => {
      const files = incidentEvidenceFor(input, row);
      files.photos.forEach((photo, i) => evidence.push([incidentId(row), 'Photo ' + (i+1), photo.filename ?? filenameFromPath(photo.storage_path), formatReportDateTime(photo.captured_at ?? photo.created_at)]));
      files.audio.forEach((audio, i) => evidence.push([incidentId(row), 'Audio ' + (i+1), audio.filename ?? filenameFromPath(audio.storage_path), durationLabel(audio.duration_seconds)]));
    });
    return { ...base, title: 'Incident Report', totals: `Total Incidents: ${incidents.length} | Open: ${incidents.filter(r => !r.resolved).length} | Resolved: ${incidents.filter(r => r.resolved).length} | Critical: ${incidents.filter(r => /critical/i.test(String(r.severity ?? ''))).length}`, firstHeader: 'Incident ID', headers: ['Date & Time', 'Site', 'Device', 'Type', 'Priority', 'Description', 'Status', 'SOS Status', 'Photos', 'Audio'], rows: incidents.map(row => { const counts = evidenceCounts(input,row); return [incidentId(row), formatReportDateTime(row.event_occurred_at ?? row.created_at), siteName(row), deviceName(row), row.sos_event_id || /sos panic/i.test(row.title ?? '') ? 'SOS Panic' : friendlyName(row.incident_type ?? row.type ?? 'Incident'), friendlyName(row.severity ?? 'Normal'), cleanIncidentDescription(row), row.resolved ? 'Resolved' : 'Open', row.linked_sos ? reportSosStatus(row.linked_sos) : row.sos_event_id ? 'Not available' : '-', String(counts.photos), String(counts.audio)]; }), evidence };
  }
  if (input.type === 'scan_investigations') {
    return { ...base, title: 'Scan Investigations', subtitle: 'Forensic scan log audit', totals: `Total Scan Rows: ${scans.length} | ${scanInvestigationSummary(scans)}`, firstHeader: 'Scan #', headers: ['Date & Time', 'Device', 'Site', 'Checkpoint', 'UID', 'Result', 'Offline'], rows: scans.map((row,i) => [String(i+1), formatReportDateTime(row.scanned_at), deviceName(row), siteName(row), checkpointName(row), scanUid(row), scanResult(row), row.is_offline_sync ? 'Yes' : 'No']), evidence: scans.map((row,i) => ['Scan #' + (i+1), 'Forensic Fields', String(row.id ?? '-'), ['UID: '+scanUid(row), 'Tag: '+statusText(row.tag_status), 'Patrol: '+scanPatrolContext(row), 'GPS: '+scanGps(row), 'Datalog: '+datalogValue(row), 'Client scan: '+String(row.client_scan_id ?? '-'), 'Created: '+formatReportDateTime(row.created_at), row.manual_scan_reason ? 'Manual reason: '+row.manual_scan_reason : null].filter(Boolean).join('\n')]) };
  }
  return { ...base, title: 'Datalog Report', totals: `Recorded Submissions: ${datalogs.length}`, firstHeader: 'Date & Time', headers: ['Site', 'Checkpoint', 'Device', 'Field Name', 'Verified Guard', 'Recorded Data'], rows: datalogs.map(row => [formatReportDateTime(row.submitted_at), siteName(row), checkpointName(row), deviceName(row), row.checkpoints?.data_log_label ?? row.field_label ?? 'Not configured', row.guard_name ?? 'Not recorded', recordedData(row)]) };
}
export const DATE_ROW = 'Date: ';
export function buildDatedCheckpointMatrix(input: MxPdfReportInput) {
  const scans = registeredCheckpointScans(input.scans ?? []);
  const scheduled = (input.scheduledCheckpoints ?? []).filter(c => c.required !== false);
  const dayKey = (value: string) => new Date(new Date(value).getTime()+7200000).toISOString().slice(0,10);
  const days = new Set<string>();
  if (input.periodFrom && input.periodTo) {
    for (let t = new Date(input.periodFrom).getTime(); t < new Date(input.periodTo).getTime(); t += 86400000) days.add(dayKey(new Date(t).toISOString()));
  }
  scans.forEach(s => days.add(dayKey(s.scanned_at)));
  scheduled.filter(c => c.scheduled_at).forEach(c => days.add(dayKey(c.scheduled_at)));
  if (!days.size) return buildCheckpointScanMatrix(scans, input.checkpoints ?? [], { oneDay: isOneDayReportPeriod(input.periodLabel) });
  const checkpoints = new Map<string, any>();
  (input.checkpoints ?? []).forEach(c => checkpoints.set(c.id ?? checkpointOptionName(c), c));
  scans.forEach(s => { const key = s.checkpoint_id; if (!checkpoints.has(key)) checkpoints.set(key, {id: key, name: checkpointName(s), site_id: s.site_id}); });
  const rows: Array<{label: string; cells: string[][]}> = [];
  for (const day of [...days].sort()) {
  if (days.size > 1) rows.push({ label: DATE_ROW + reportDate(day + 'T12:00:00Z'), cells: DEFAULT_CHECKPOINT_SCAN_TIME_COLUMNS.map(() => []) });
  for (const [id, checkpoint] of checkpoints) {
    const label = checkpointOptionName(checkpoint);
    const repeated = [...checkpoints.values()].filter(c => checkpointOptionName(c) === label).length > 1;
    const display = repeated ? `${checkpoint.sites?.name ?? checkpoint.site_name ?? 'Site'} / ${label}` : label;
    const cells = DEFAULT_CHECKPOINT_SCAN_TIME_COLUMNS.map(() => [] as string[]);
    scans.filter(s => s.checkpoint_id === id && dayKey(s.scanned_at) === day).forEach(s => cells[Number(reportTime(s.scanned_at).slice(0,2))].push(reportTime(s.scanned_at)));
    rows.push({ label: display, cells });
  }
  }
  return { columns: DEFAULT_CHECKPOINT_SCAN_TIME_COLUMNS, rows };
}

function wrapPdfText(value: unknown, maxChars: number): string[] {
  const source = String(value ?? "-").replace(/\r/g, "").split("\n");
  const lines: string[] = [];
  source.forEach((part) => {
    const words = part.split(/\s+/).filter(Boolean);
    let line = "";
    words.forEach((word) => {
      if (!line) line = word;
      else if ((line + " " + word).length <= maxChars) line += " " + word;
      else { lines.push(line); line = word; }
      while (line.length > maxChars) { lines.push(line.slice(0, maxChars)); line = line.slice(maxChars); }
    });
    lines.push(line || "-");
  });
  return lines;
}

function pdfByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("") + ">";
}

function pdfBlobFromString(pdf: string): Blob {
  if (!pdf.startsWith("%PDF-")) throw new Error("PDF generation failed: invalid PDF header.");
  return new Blob([new TextEncoder().encode(pdf)], { type: "application/pdf" });
}

function ensurePdfFilename(filename: string): string {
  return filename.toLowerCase().endsWith(".pdf") ? filename : filename.replace(/\.[^.]+$/, "") + ".pdf";
}

function pdfTextAt(x: number, y: number, text: string, size = 8, bold = false): string {
  return "BT /" + (bold ? "F2" : "F1") + " " + size + " Tf " + x.toFixed(1) + " " + y.toFixed(1) + " Td (" + pdfEscape(text) + ") Tj ET\n";
}

function pdfRect(x: number, y: number, w: number, h: number, fill = false): string {
  return x.toFixed(1) + " " + y.toFixed(1) + " " + w.toFixed(1) + " " + h.toFixed(1) + " re " + (fill ? "f" : "S") + "\n";
}

function tableChunks(model: PdfTableModel, maxDataColumns: number) {
  const chunks: Array<{ headers: string[]; rows: string[][] }> = [];
  const dataHeaders = model.headers.length ? model.headers : [];
  if (model.compactWide) return [{ headers: [model.firstHeader, ...dataHeaders], rows: model.rows }];
  if (dataHeaders.length <= maxDataColumns) return [{ headers: [model.firstHeader, ...dataHeaders], rows: model.rows }];
  for (let i = 0; i < dataHeaders.length; i += maxDataColumns) {
    const headers = [model.firstHeader, ...dataHeaders.slice(i, i + maxDataColumns)];
    const rows = model.rows.map((row) => [row[0], ...row.slice(i + 1, i + 1 + maxDataColumns)]);
    chunks.push({ headers, rows });
  }
  return chunks;
}

function buildTablePages(input: MxPdfReportInput, logo?: PdfReportLogo | null): { width: number; height: number; streams: string[] } {
  const model = reportTableModel(input);
  const width = model.orientation === 'landscape' ? 842 : 595;
  const height = model.orientation === 'landscape' ? 595 : 842;
  const margin = 28, usableWidth = width - margin * 2, bottom = 48;
  const streams: string[] = [];
  const addPage = () => {
    let stream = pdfTextAt(margin, height-30, 'TTECH SOLUTIONS | MX PATROL', 12, true);
    if (logo) stream += `q 100 0 0 32 ${width-135} ${height-50} cm /ImLogo Do Q\n`;
    stream += pdfTextAt(margin,height-50,model.title,14,true);
    const meta = ['Company: '+input.companyName+' | Site: '+friendlyName(input.siteName), 'Report Period: '+reportPeriodLabel(input), 'Generated: '+formatReportDateTime(input.generatedAt ?? new Date())];
    let y = height-66;
    for (const text of meta) for (const line of wrapPdfText(text,130)) { stream += pdfTextAt(margin,y,line,8); y -= 10; }
    return {stream,y:y-14};
  };
  const renderTable = (headers: string[], rows: string[][]) => {
    let page = addPage();
    const firstWidth = headers.length === 25 ? 114 : 115;
    const weight = (h: string) => h === 'Description' ? 3.2 : ['Photos','Audio','Priority','Status','SOS Status'].includes(h) ? 0.6 : 1;
    const totalWeight = headers.slice(1).reduce((sum,h) => sum + weight(h), 0) || 1;
    const widths = headers.map((h,i) => i === 0 ? firstWidth : (usableWidth-firstWidth)*weight(h)/totalWeight);
    const compact = headers.length === 25;
    const font = compact ? 5.5 : 8, pad = compact ? 2 : 4, cw = compact ? 0.5 : 0.6, lh = compact ? 7 : 10;
    const headerLines = headers.map((h,i) => wrapPdfText(h,Math.max(4,Math.floor((widths[i]-pad*2)/(font*cw)))));
    const headerHeight = Math.max(...headerLines.map(h => h.length))*9+10;
    const drawHeader = () => {
      let x = margin;
      headers.forEach((_,i) => {
        page.stream += '0.04 0.22 0.42 rg\n'+pdfRect(x,page.y-headerHeight,widths[i],headerHeight,true)+'1 1 1 rg\n';
        headerLines[i].forEach((line,j) => {page.stream += pdfTextAt(x+pad,page.y-11-j*9,line,font,true);});
        x += widths[i];
      });
      page.stream += '0 0 0 rg 0.65 0.72 0.80 RG\n';
      page.y -= headerHeight;
    };
    const nextPage = () => { streams.push(page.stream); page = addPage(); drawHeader(); };
    drawHeader();
    const effectiveRows = rows.length ? rows : [['No records match this report.', ...headers.slice(1).map(() => '-')]];
    for (const row of effectiveRows) {
      if (compact && String(row[0]).startsWith(DATE_ROW)) {
        if (page.y-bottom-14 < lh*2+8) nextPage();
        page.stream += '0.93 0.96 0.99 rg\n'+pdfRect(margin,page.y-12,usableWidth,12,true)+'0 0 0 rg\n'+pdfRect(margin,page.y-12,usableWidth,12)+pdfTextAt(margin+pad,page.y-9,row[0],7,true);
        page.y -= 12; continue;
      }
      const lines = headers.map((_,i) => compact && i > 0 && !String(row[i] ?? '').trim() ? [''] : wrapPdfText(row[i] ?? '-', Math.max(4,Math.floor((widths[i]-pad*2)/(font*cw)))));
      let offset = 0, count = Math.max(...lines.map(l => l.length));
      while (offset < count) {
        let available = Math.floor((page.y-bottom-10)/lh);
        if (available < 1) { nextPage(); available = Math.floor((page.y-bottom-10)/lh); }
        // Ordinary rows stay together; oversized rows continue, without dropping lines.
        if (offset === 0 && count > available && count <= Math.floor((height-170-bottom-headerHeight)/lh)) { nextPage(); available = Math.floor((page.y-bottom-10)/lh); }
        const take = Math.min(count-offset,available), rowHeight = take*lh+(compact ? 5 : 10);
        let x = margin;
        lines.forEach((cell,i) => {
          page.stream += pdfRect(x,page.y-rowHeight,widths[i],rowHeight);
          const part = cell.slice(offset,offset+take);
          // Repeat the identifying column on continuation pages.
          const visible = i === 0 && offset > 0 && !part.length ? cell.slice(0,1) : part;
          visible.forEach((line,j) => {page.stream += (line ? pdfTextAt(x+pad,page.y-(compact?8:12)-j*lh,line,font,i===0) : '');});
          x += widths[i];
        });
        page.y -= rowHeight; offset += take;
        if (offset < count) nextPage();
      }
    }
    for (const line of wrapPdfText(model.totals,130)) {
      if (page.y-14 < bottom) nextPage();
      page.stream += pdfTextAt(margin,page.y-14,line,8,true); page.y -= 14;
    }
    streams.push(page.stream);
  };
  for (const chunk of tableChunks(model,model.compactWide ? 24 : 10)) renderTable(chunk.headers,chunk.rows);
  if (model.evidence?.length) renderTable(['Incident','Evidence','File','Time / Duration'],model.evidence);
  return {width,height,streams:streams.map((stream,i) => stream+pdfTextAt(margin,20,MX_PATROL_REPORT_TAGLINE,8)+pdfTextAt(width-100,20,`Page ${i+1} of ${streams.length}`,8))};
}

export function buildMxPdfReportBlob(input: MxPdfReportInput, logo?: PdfReportLogo | null): Blob {
  const pages = buildTablePages(input, logo);
  const objects: string[] = [];
  const pageObjectIds = pages.streams.map((_, index) => 3 + index * 2);
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push("<< /Type /Pages /Kids [" + pageObjectIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pages.streams.length + " >>");
  pages.streams.forEach((stream, index) => {
    const pageId = pageObjectIds[index];
    const contentId = pageId + 1;
    const font1Id = pageObjectIds.length * 2 + 3;
    const font2Id = pageObjectIds.length * 2 + 4;
    const imageId = logo ? pageObjectIds.length * 2 + 5 : null;
    const xObject = imageId ? " /XObject << /ImLogo " + imageId + " 0 R >>" : "";
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pages.width + " " + pages.height + "] /Resources << /Font << /F1 " + font1Id + " 0 R /F2 " + font2Id + " 0 R >>" + xObject + " >> /Contents " + contentId + " 0 R >>");
    objects.push("<< /Length " + pdfByteLength(stream) + " >>\nstream\n" + stream + "\nendstream");
  });
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  if (logo) objects.push("<< /Type /XObject /Subtype /Image /Width " + logo.width + " /Height " + logo.height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length " + logo.hex.length + " >>\nstream\n" + logo.hex + "\nendstream");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(pdfByteLength(pdf)); pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n"; });
  const xref = pdfByteLength(pdf);
  pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  offsets.slice(1).forEach((offset) => { pdf += String(offset).padStart(10, "0") + " 00000 n \n"; });
  pdf += "trailer << /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return pdfBlobFromString(pdf);
}

export function buildMxPdfReportResult(input: MxPdfReportInput) {
  return { input, html: buildMxPdfReportHtml(input), filename: reportFilename(input) };
}

export function reportTypeFromAction(action: string): MxPdfReportType | null {
  if (action === "report:scan_investigations" || action.includes("scan_investigation")) return "scan_investigations";
  if (action === "report:checkpoint_scan" || action.includes("checkpoint_scan") || action.includes("checkpoint_scans") || action.includes("checkpoint_activity")) return "checkpoint_scan";
  if (action === "report:device_scan" || action.includes("device_scan") || action.includes("devices")) return "device_scan";
  if (action === "report:patrol" || action.includes("patrol")) return "patrol";
  if (action === "report:sos" || action.includes("sos")) return "sos";
  if (action === "report:incident" || action.includes("incident")) return "incident";
  if (action === "report:datalog" || action.includes("data_log") || action.includes("datalog")) return "datalog";
  return null;
}
