import { supabase } from '@/integrations/supabase/client';
import { loadReportInput } from '../../supabase/functions/_shared/whatsapp/report-data';
import type { MxPdfReportType } from './mxPdfReports';
import type { ReportPeriod } from '../../supabase/functions/_shared/whatsapp/report-values';

// RLS remains the access boundary; no service credentials or elevated endpoint.
export async function loadBrowserReportInput(options: {
  companyId: string; siteId?: string | null; companyName: string; siteName: string;
  type: MxPdfReportType; period: ReportPeriod; templateId?: string; checkpointId?: string;
}) {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('Sign in to generate reports');
  const [profile, roles, owner] = await Promise.all([
    supabase.from('profiles').select('company_id').eq('id', user.id).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', user.id),
    supabase.from('platform_admins').select('role').eq('user_id', user.id),
  ]);
  if (profile.error || roles.error || owner.error) throw new Error('Report authorization unavailable');
  const isOwner = owner.data?.some(row => row.role === 'owner');
  if (profile.data?.company_id !== options.companyId && !isOwner) throw new Error('Company access denied');
  const isAdmin = roles.data?.some(row => row.role === 'admin');
  const isSupervisor = roles.data?.some(row => row.role === 'supervisor');
  // No authoritative supervisor assignment source exists in the current dashboard schema.
  if (isSupervisor && !isAdmin && !isOwner) throw new Error('Supervisor reports require verified site authorization');
  if (options.type === 'scan_investigations' && !isAdmin && !isOwner) throw new Error('Management permission required');
  const sites = await supabase.from('sites').select('id').eq('company_id', options.companyId);
  if (sites.error) throw new Error('Site authorization unavailable');
  const ids = (sites.data ?? []).map(row => row.id);
  if (options.siteId && options.siteId !== 'all' && !ids.includes(options.siteId)) throw new Error('Site access denied');
  return loadReportInput(supabase, { ...options, siteIds: options.siteId && options.siteId !== 'all' ? [options.siteId] : ids });
}