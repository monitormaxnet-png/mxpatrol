// One canonical, edge-deployable reporting engine for dashboard and WhatsApp.
import * as pdfLib from 'pdf-lib';
import { appendReportPhotographs } from '../../supabase/functions/_shared/whatsapp/report-evidence';
export * from '../../supabase/functions/_shared/whatsapp/pdf';
import { buildMxPdfReportBlob, buildMxPdfReportResult, MX_PATROL_REPORT_LOGO_SRC } from '../../supabase/functions/_shared/whatsapp/pdf';
import type { MxPdfReportInput } from '../../supabase/functions/_shared/whatsapp/pdf';
type PdfReportLogo = { width: number; height: number; hex: string };
function bytesToHex(bytes: Uint8Array) { return Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('')+'>'; }
function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function loadReportLogoForPdf(): Promise<PdfReportLogo | null> {
  if (typeof window === "undefined" || typeof Image === "undefined" || typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return resolve(null);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      const bytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.92));
      resolve({ width: canvas.width, height: canvas.height, hex: bytesToHex(bytes) });
    };
    image.onerror = () => resolve(null);
    image.src = MX_PATROL_REPORT_LOGO_SRC;
  });
}

export async function downloadMxPdfReport(input: MxPdfReportInput, filename = buildMxPdfReportResult(input).filename): Promise<void> {
  const pdfBlob = await appendReportPhotographs(buildMxPdfReportBlob(input, await loadReportLogoForPdf()), input, pdfLib);
  if (pdfBlob.type !== "application/pdf") throw new Error("PDF generation failed: expected application/pdf output.");
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.toLowerCase().endsWith(".pdf") ? filename : filename + ".pdf";
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

