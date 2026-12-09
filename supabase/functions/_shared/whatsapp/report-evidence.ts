import type { MxPdfReportInput } from './pdf.ts';
import { formatReportDateTime } from './pdf.ts';

// Inject the platform's PDF library; fetching uses only RLS-authorized signed evidence URLs.
export async function appendReportPhotographs(blob: Blob, input: MxPdfReportInput, pdfLib: any, fetcher: typeof fetch = fetch): Promise<Blob> {
  if (input.type !== 'incident') return blob;
  const photos = Object.entries(input.incidentEvidence ?? {}).flatMap(([incidentId, evidence]) => (evidence.photos ?? []).map(photo => ({incidentId, photo})));
  if (!photos.length) return blob;
  const pdf = await pdfLib.PDFDocument.load(await blob.arrayBuffer());
  const font = await pdf.embedFont(pdfLib.StandardFonts.Helvetica);
  let page: any, slot = 0, size = blob.size;
  for (const {incidentId, photo} of photos) {
    if (slot % 2 === 0) {
      page = pdf.addPage([842,595]);
      page.drawText('TTECH SOLUTIONS | MX PATROL - Incident Photographs', {x:28,y:565,size:12,font});
    }
    const x = slot % 2 === 0 ? 28 : 432;
    const label = `${incidentId} / ${photo.filename ?? photo.storage_path.split('/').pop() ?? 'Photo'}`;
    page.drawText(label.slice(0,65), {x,y:535,size:8,font});
    page.drawText(formatReportDateTime(photo.captured_at ?? photo.created_at), {x,y:520,size:8,font});
    try {
      if (!photo.signed_url) throw new Error('Evidence access unavailable');
      const response = await fetcher(photo.signed_url, {signal:AbortSignal.timeout(15000)});
      if (!response.ok) throw new Error('Evidence access unavailable');
      const bytes = new Uint8Array(await response.arrayBuffer());
      size += bytes.length;
      if (size > 50 * 1024 * 1024) throw new Error('Report exceeds 50 MB; choose one site or a shorter period');
      const image = bytes[0] === 137 && bytes[1] === 80 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const scale = Math.min(380/image.width,450/image.height);
      page.drawImage(image,{x,y:60+(450-image.height*scale)/2,width:image.width*scale,height:image.height*scale});
    } catch(error) {
      if(error instanceof Error && error.message.startsWith('Report exceeds')) throw error;
      page.drawText('Photo unavailable for embedding; evidence reference retained.', {x,y:480,size:8,font});
    }
    slot++;
  }
  // Every page, including appended evidence, gets the actual document-wide page count.
  const pages = pdf.getPages();
  for (let i=0;i<pages.length;i++) {
    pages[i].drawRectangle({x:730,y:10,width:112,height:25,color:pdfLib.rgb(1,1,1)});
    pages[i].drawText(`Page ${i+1} of ${pages.length}`,{x:742,y:20,size:8,font});
  }
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart],{type:'application/pdf'});
}