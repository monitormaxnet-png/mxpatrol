// @vitest-environment node
import {describe,expect,it} from 'vitest';
import * as pdfLib from 'pdf-lib';
import {appendReportPhotographs} from '../../supabase/functions/_shared/whatsapp/report-evidence';
import {buildMxPdfReportBlob} from './mxPdfReports';
const input={type:'incident' as const,companyName:'TEST Company',siteName:'TEST Site',periodLabel:'Today',incidentEvidence:{incident:{photos:[{storage_path:'company/site/photo.png',signed_url:'https://evidence.test/photo.png'}]}}};
describe('Incident evidence',()=>{
  it('embeds authorized PNG evidence in the downloadable PDF',async()=>{
    const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8WQAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
    const result=await appendReportPhotographs(buildMxPdfReportBlob(input),input,pdfLib,async()=>new Response(png));
    const pdf=await pdfLib.PDFDocument.load(await result.arrayBuffer());
    expect(pdf.getPageCount()).toBe(3);
    const resources=pdf.getPages()[2].node.Resources();
    expect(resources?.has(pdfLib.PDFName.of('XObject'))).toBe(true);
  });
  it('retains a readable evidence page if protected evidence is unavailable',async()=>{
    const result=await appendReportPhotographs(buildMxPdfReportBlob(input),input,pdfLib,async()=>new Response('',{status:403}));
    const pdf=await pdfLib.PDFDocument.load(await result.arrayBuffer());expect(pdf.getPageCount()).toBe(3);
  });
});