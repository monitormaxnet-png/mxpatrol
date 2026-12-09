import type { Identity } from "./types.ts";
import { allowedSites } from "./identity.ts";
import { loadReportInput } from '../../_shared/whatsapp/report-data.ts';
import { reportFailure } from '../../_shared/whatsapp/report-errors.ts';
import { appendReportPhotographs } from '../../_shared/whatsapp/report-evidence.ts';
export { reportWindow } from '../../_shared/whatsapp/report-values.ts';
import { buildMxPdfReportBlob, buildMxPdfReportResult, type MxPdfReportInput, type MxPdfReportType } from "../../_shared/whatsapp/pdf.ts";

const ACTION_TYPES: Record<string, MxPdfReportType> = {
  "report:checkpoint_scans:matrix": "checkpoint_scan",
  "report:devices:activity": "device_scan",
  "report:patrols:summary": "patrol",
  "report:sos:summary": "sos",
  "report:incidents:summary": "incident",
  "report:data_logs:values": "datalog",
  "report:scan_investigations:summary": "scan_investigations",
};
export function pdfTypeForAction(action: string): MxPdfReportType | null { return ACTION_TYPES[action] ?? null; }

export async function generateWhatsAppPdf(client: any, identity: Identity, siteId: string | null, action: string, period: "today" | "yesterday" | "week") {
  const type = pdfTypeForAction(action);
  if (!type) throw new Error("Unsupported PDF report");
  if (type === "scan_investigations" && !identity.canManage) throw new Error("Management permission required");
  if (identity.role === 'supervisor' && !identity.allowed_site_ids.length) throw new Error('Supervisor site authorization required');
  const sites: Array<{ id: string; name: string }> = await allowedSites(client, identity);
  if (siteId && !sites.some((site) => site.id === siteId)) throw new Error("Site access denied");
  if (!sites.length) throw new Error("No authorized sites for this report");
  const ids = siteId ? [siteId] : sites.map((site) => site.id);
  const company = await client.from("companies").select("name").eq("id", identity.company_id).maybeSingle();
  if (company.error) throw new Error("Company lookup failed");
  const input = await loadReportInput(client, { type, companyId: identity.company_id, siteIds: ids, companyName: company.data?.name ?? 'MX Patrol', siteName: siteId ? sites.find(site => site.id === siteId)?.name ?? 'Site' : 'Authorized Sites', period });
  try {
    let blob = buildMxPdfReportBlob(input);
    if (type === 'incident' && Object.values(input.incidentEvidence ?? {}).some(evidence => evidence.photos?.length)) {
      // Load only for evidence reports; browser and Deno use the same image composition helper.
      const pdfLib = await import('https://esm.sh/pdf-lib@1.17.1');
      blob = await appendReportPhotographs(blob, input, pdfLib);
    }
    return { blob, filename: buildMxPdfReportResult(input).filename };
  }
  catch (error) { throw reportFailure('pdf', error); }
}