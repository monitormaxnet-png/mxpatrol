// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { elapsedSeconds, reportWindow, reportSosStatus, recordedData } from '../../supabase/functions/_shared/whatsapp/report-values';
import { reportTableModel, buildDatedCheckpointMatrix, responseDuration, buildMxPdfReportBlob } from './mxPdfReports';
import { loadReportInput } from '../../supabase/functions/_shared/whatsapp/report-data';
import { generateWhatsAppPdf } from '../../supabase/functions/whatsapp-webhook/lib/pdf-reports';
import { reportFailure, reportFailureMessage } from '../../supabase/functions/_shared/whatsapp/report-errors';
import type { Identity } from '../../supabase/functions/whatsapp-webhook/lib/types';

const now = new Date('2026-12-09T06:12:00Z');
const base = { companyName: 'TEST Company', siteName: 'TEST Site', periodLabel: 'Today', generatedAt: now };
const options = { companyId: 'company-a', siteIds: ['site-a'], companyName: 'TEST Company', siteName: 'TEST Site', type: 'patrol' as const, period: 'today' as const, now };
function mockClient(records: Record<string, any[]> = {}, failTable?: string) {
  const calls: any[] = [];
  return { calls, from(table: string) {
    const filters: any[] = []; let start = 0, end = 499;
    const q: any = {};
    for (const method of ['select', 'eq', 'in', 'gte', 'lt', 'order']) q[method] = (...args: any[]) => { calls.push({ table, method, args }); filters.push({ method, args }); return q; };
    q.range = (a: number,b: number) => {start=a;end=b;return q;};
    const result = () => ({ data: (records[table] ?? []).filter(row => filters.every(({method,args}) => method === 'eq' ? row[args[0]] === args[1] : method === 'in' ? args[1].includes(row[args[0]]) : method === 'gte' ? row[args[0]] >= args[1] : method === 'lt' ? row[args[0]] < args[1] : true)).slice(start,end+1), error: table === failTable ? {message:'failure'} : null });
    q.then = (resolve: any) => resolve(result());
    q.maybeSingle = async () => ({ data: records[table]?.[0] ?? {name:'TEST Company'}, error:null });
    return q;
  }, storage: { from: () => ({ createSignedUrl: async (path: string) => ({data:{signedUrl:'https://evidence.test/'+path},error:null}) }) } };
}
describe('Audited reporting rules', () => {
  it('incident descriptions drop UUIDs, hold durations and raw timestamps', async () => {
    const { cleanIncidentDescription } = await import('../../supabase/functions/_shared/whatsapp/pdf');
    expect(cleanIncidentDescription({description:'SOS panic alert triggered from RG360 at Tlokweng. event_id: 3f2a1b4c-1111-2222-3333-444455556666 held for 3.2s at 2026-12-06T05:59:08Z'})).toBe('SOS panic alert triggered from RG360 at Tlokweng.');
  });
  it('uses Botswana midnight for Today', () => expect(reportWindow('today',now).from).toBe('2026-12-08T22:00:00.000Z'));
  it('Yesterday ends at exclusive Botswana midnight', () => expect(reportWindow('yesterday',now)).toMatchObject({from:'2026-12-07T22:00:00.000Z',to:'2026-12-08T22:00:00.000Z'}));
  it('Last 7 Days includes exactly seven calendar days', () => expect(reportWindow('week',now).from).toBe('2026-12-02T22:00:00.000Z'));
  it('Last 30 Days includes exactly thirty calendar days', () => expect(reportWindow('30d',now).from).toBe('2026-11-09T22:00:00.000Z'));
  it('acknowledgement is not resolution', () => expect(reportSosStatus({is_read:false,acknowledged_at:'2026-12-09T06:13:00Z'})).toBe('Acknowledged'));
  it('response uses the actual trigger and acknowledgement, never updated_at', () => {
    expect(responseDuration({event_occurred_at:'2026-12-09T06:10:00Z',created_at:'2026-12-09T06:12:00Z',acknowledged_at:'2026-12-09T06:13:15Z'})).toBe(195);
    expect(responseDuration({created_at:now.toISOString(),updated_at:now.toISOString()})).toBeNull();
  });
  it('never fabricates negative elapsed times', () => expect(elapsedSeconds('2026-12-09T06:13:00Z',now.toISOString())).toBeNull());
  it('checkpoint scan report never shows missed status indicators', () => {
    const matrix = buildDatedCheckpointMatrix({...base,type:'checkpoint_scan',periodFrom:'2026-12-07T22:00:00Z',periodTo:'2026-12-09T06:12:00Z',checkpoints:[{id:'gate',name:'Main Gate'}],scans:[],scheduledCheckpoints:[{checkpoint_id:'gate',required:true,status:'missed',scheduled_at:'2026-12-08T06:00:00Z'}]});
    expect(matrix.rows.map(r => r.label)).toEqual(['Date: 08 Dec 2026','Main Gate','Date: 09 Dec 2026','Main Gate']);
    expect(matrix.rows.flatMap(r => r.cells.flat())).toEqual([]);
    expect(matrix.columns).toHaveLength(24);
  });
  it('preserves every timestamp in the same hour', () => {
    const matrix = buildDatedCheckpointMatrix({...base,type:'checkpoint_scan',scans:[{checkpoint_id:'gate',scanned_at:'2026-12-09T06:01:02Z',checkpoints:{name:'Gate'}},{checkpoint_id:'gate',scanned_at:'2026-12-09T06:01:03Z',checkpoints:{name:'Gate'}}]});
    expect(matrix.rows[0].cells[8]).toEqual(['08:01:02','08:01:03']);
  });
  it('does not mark pending checkpoints missed', () => {
    const model=reportTableModel({...base,type:'patrol',patrols:[{status:'in_progress',checkpoint_total:4,checkpoint_completed:1}]});
    expect(model.rows[0][9]).toBe('0');
  });
  it('keeps each terminal patrol in one status', () => {
    const model=reportTableModel({...base,type:'patrol',patrols:['completed','completed_late','incomplete','missed'].map(status=>({status}))});
    expect(model.rows.map(row=>row[7])).toEqual(['Completed','Late','Incomplete','Missed']);
  });
  it('uses configured form labels and preserves zero values', () => {
    expect(recordedData({datalog_value:0})).toBe('0');
    expect(recordedData({responses_json:{field1:42},form_fields:[{id:'field1',label:'Fuel Level'}]})).toBe('Fuel Level: 42');
  });
  it('never closes a linked incident during report generation', () => {
    const incident={id:'incident',resolved:false,sos_event_id:'event',linked_sos:{resolved_at:now.toISOString()}};
    const model=reportTableModel({...base,type:'incident',incidents:[incident]});
    expect(model.rows[0][7]).toBe('Open'); expect(model.rows[0][8]).toBe('Resolved'); expect(incident.resolved).toBe(false);
  });
  it('uses session_id and paginates the whole patrol period without another company or site', async () => {
    const db=mockClient({patrol_session_reports:[...Array.from({length:501},(_,i)=>({session_id:String(i),company_id:'company-a',site_id:'site-a',scheduled_start:now.toISOString().replace('06:12','06:11')})),{session_id:'other',company_id:'company-b',site_id:'site-b',scheduled_start:now.toISOString()}]});
    const input=await loadReportInput(db,options);
    expect(input.patrols).toHaveLength(501);
    expect(db.calls.filter(c=>c.table==='patrol_session_reports' && c.method==='order').map(c=>c.args[0])).toContain('session_id');
    expect(db.calls.filter(c=>c.table==='patrol_session_reports' && c.method==='order').map(c=>c.args[0])).not.toContain('id');
  });
  it('fails rather than creating an empty PDF on retrieval errors', async () => await expect(loadReportInput(mockClient({},'patrol_session_reports'),options)).rejects.toThrow('Report data unavailable'));
  it('denies an empty authorized site list', async () => await expect(loadReportInput(mockClient(),{...options,siteIds:[]})).rejects.toThrow('No authorized sites'));
  it('denies supervisor WhatsApp reports without explicit site authorization', async () => {
    const identity={role:'supervisor',canManage:true,allowed_site_ids:[],company_id:'company-a'} as Identity;
    await expect(generateWhatsAppPdf(mockClient(),identity,null,'report:patrols:summary','today')).rejects.toThrow('Supervisor site authorization');
  });
  it('only attaches explicitly linked same-device, same-site evidence', async () => {
    const incident={id:'incident',company_id:'company-a',site_id:'site-a',device_identifier:'device-a',sos_event_id:'event',created_at:'2026-12-09T06:00:00Z'};
    const media={company_id:'company-a',site_id:'site-a',device_identifier:'device-a',sos_event_id:'event',storage_path:'company-a/site-a/audio.m4a',media_type:'audio'};
    const input=await loadReportInput(mockClient({incidents:[incident],incident_report_photos:[media,{...media,device_identifier:'device-b'},{...media,site_id:'site-b'}]}),{...options,type:'incident'});
    expect(input.incidentEvidence?.incident.audio).toHaveLength(1); expect(input.incidentEvidence?.incident.photos).toHaveLength(0);
  });
  it('includes photos and recordings a controller attached, from any device at an authorized site', async () => {
    const incident={id:'incident',company_id:'company-a',site_id:'site-a',device_identifier:'device-a',created_at:'2026-12-09T06:00:00Z'};
    const media=(id:string,extra:any={})=>({id,company_id:'company-a',site_id:'site-a',device_identifier:'device-b',storage_path:'company-a/site-a/'+id+'.jpg',media_type:'photo',...extra});
    const link=(media_id:string,incident_id='incident')=>({company_id:'company-a',media_id,incident_id,decision:'attached'});
    const input=await loadReportInput(mockClient({incidents:[incident],incident_report_photos:[media('p1'),media('p2'),media('a1',{media_type:'audio'}),media('unlinked'),media('reviewed')],
      evidence_reviews:[link('p1'),link('p2'),link('a1'),link('unlinked','other-incident'),{company_id:'company-a',media_id:'reviewed',incident_id:null,decision:'reviewed'}]}),{...options,type:'incident'});
    expect(input.incidentEvidence?.incident.photos.map((p:any)=>p.id)).toEqual(['p1','p2']);
    expect(input.incidentEvidence?.incident.audio.map((a:any)=>a.id)).toEqual(['a1']);
  });
  it('distinguishes data, PDF, upload and delivery failures without exposing provider details', () => {
    const messages=['data','pdf','upload','delivery'].map(stage=>reportFailureMessage(reportFailure(stage as any,new Error('private details'))));
    expect(new Set(messages).size).toBe(4); expect(messages.some(m=>m.includes('private details'))).toBe(false);
  });
  it('builds all seven empty PDF categories for all supported periods', async () => {
    for(const type of ['checkpoint_scan','device_scan','patrol','sos','incident','datalog','scan_investigations'] as const) for(const period of ['today','yesterday','week','7d','30d'] as const) {
      const window=reportWindow(period,now);
      const blob=buildMxPdfReportBlob({...base,type,periodLabel:window.label,periodFrom:window.from,periodTo:window.to});
      expect(blob.type).toBe('application/pdf'); expect(blob.size).toBeGreaterThan(500);
    }
  });
  it('preserves the last recorded value after an oversized row spans multiple pages', async () => {
    const recorded = Array.from({length:1500},(_,i)=>`Reading${i}`).join(' ');
    const pdf = await buildMxPdfReportBlob({...base,type:'datalog',datalogs:[{checkpoint_id:'gate',datalog_value:recorded}]}).text();
    expect(pdf).toContain('Reading1499');
    const pages = Number(pdf.match(/\/Count (\d+)/)?.[1]);
    expect(pages).toBeGreaterThan(1);
  });
});