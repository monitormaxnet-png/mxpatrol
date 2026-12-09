import { beforeEach, describe, expect, it, vi } from 'vitest';
const setup=vi.hoisted(()=>({company:'company-a',roles:['admin'],owner:false,sites:['site-a'],signedIn:true,calls:[] as string[]}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
  auth:{getUser:async()=>({data:{user:setup.signedIn?{id:'user-a'}:null},error:null})},
  from:(table:string)=>{setup.calls.push(table);const q:any={};for(const method of ['select','eq','in','gte','lt','order','range'])q[method]=()=>q;
    const data=table==='profiles'?[{id:'user-a',company_id:setup.company}]:table==='user_roles'?setup.roles.map(role=>({role})):table==='platform_admins'?(setup.owner?[{role:'owner'}]:[]):table==='sites'?setup.sites.map(id=>({id})):[];
    q.then=(resolve:any)=>resolve({data,error:null});q.maybeSingle=async()=>({data:data[0],error:null});return q;}
}}));
import {loadBrowserReportInput} from './reportData';
const options={companyId:'company-a',siteId:'site-a',companyName:'TEST Company',siteName:'TEST Site',type:'patrol' as const,period:'today' as const};
beforeEach(()=>{Object.assign(setup,{company:'company-a',roles:['admin'],owner:false,sites:['site-a'],signedIn:true,calls:[]});});
describe('Report authorization',()=>{
  it('rejects unsigned-out report requests before fetching operational data',async()=>{setup.signedIn=false;await expect(loadBrowserReportInput(options)).rejects.toThrow('Sign in');expect(setup.calls).toEqual([]);});
  it('denies another company even to a tenant administrator',async()=>{await expect(loadBrowserReportInput({...options,companyId:'company-b'})).rejects.toThrow('Company access denied');expect(setup.calls).not.toContain('patrol_session_reports');});
  it('denies a site not returned by authorized site reads',async()=>{await expect(loadBrowserReportInput({...options,siteId:'site-b'})).rejects.toThrow('Site access denied');expect(setup.calls).not.toContain('patrol_session_reports');});
  it('keeps investigations unavailable to guards',async()=>{setup.roles=['guard'];await expect(loadBrowserReportInput({...options,type:'scan_investigations'})).rejects.toThrow('Management permission');expect(setup.calls).not.toContain('scan_logs');});
  it('fails closed for supervisors without authoritative site assignments',async()=>{setup.roles=['supervisor'];await expect(loadBrowserReportInput(options)).rejects.toThrow('Supervisor reports');expect(setup.calls).not.toContain('patrol_session_reports');});
  it('allows an authorized administrator to generate an empty patrol report',async()=>{const input=await loadBrowserReportInput(options);expect(input.patrols).toEqual([]);expect(setup.calls).toContain('patrol_session_reports');});
});