import { Suspense, lazy, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowLeft, ArrowRight, Bell, Bot, CalendarDays, Camera, CheckCircle2, ChevronDown, Clock3, Cpu, FileText, Loader2, Lock, MapPin, Maximize2, Mic, Minimize2, Pause, Play, Route, Send, ScanLine, Shield, ShieldAlert, ShieldCheck, Smartphone, Users, X } from 'lucide-react';
import { TTechMxPatrolLogo } from '@/components/branding/TTechMxPatrolLogo';
import { MxPatrolVideoBackground } from '@/components/branding/MxPatrolVideoBackground';
import { useAuth } from '@/contexts/AuthContext';
import { useUserRole } from '@/hooks/useUserRole';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';
import { useSites } from '@/hooks/useSites';
import { useAlerts, useDevices, useIncidents, useScanLogs, useCheckpoints, useRealtimeSubscriptions } from '@/hooks/useDashboardData';
import { useReportJobs } from '@/hooks/useReports';
import { supabase } from '@/integrations/supabase/client';
import { LiveSecureDeviceManagementPanel } from '@/components/command-center/LiveSecureDeviceManagementPanel';
import GuardVoiceAutoPlayer from '@/components/command-center/GuardVoiceAutoPlayer';
import ControlRoomVoiceMessagePanel from '@/components/command-center/ControlRoomVoiceMessagePanel';
import { EvidenceActions, IncidentEvidence, RecordingEventCard, useEvidenceDecisions, type EvidenceIncidentOption } from '@/components/command-center/EvidenceReview';
import { evidenceStatus, pendingEvidenceCount, type EvidenceDecision } from '@/lib/evidenceReview';
import { DemoLocationDialog } from '@/components/checkpoints/DemoLocationDialog';
import { AssistantCheckpointEditor } from '@/components/checkpoints/AssistantCheckpointEditor';
import { DEMO_COMPANY_ID } from '@/lib/demoCheckpoints';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import PendingUnregisteredCheckpoints from '@/components/dashboard/PendingUnregisteredCheckpoints';
import {
  ASSISTANT_MENUS,
  assistantMenuItems,
  MANAGEMENT_HOME,
  USER_HOME,
  homeMenu,
  menuNode,
  resolveAssistantInput,
  type AssistantMode,
  type RouterState,
} from '@/lib/assistantMenus';
import {
  PATROL_STATUS_GROUPS,
  PATROL_STATUS_LABELS,
  patrolStatusSummaryLine,
  patrolSummaryTotals,
  summarizePatrolSessions,
  assistantDate,
  assistantTime,
  describePatrol,
  patrolStatusCounts,
  type AssistantPatrolRow,
  patrolHeadline,
  type PatrolStatusGroup,
} from '@/lib/assistantPatrolFormat';
import {
  advanceWorkflow,
  isWorkflowAction,
  startWorkflow,
  type WorkflowContext,
  type WorkflowOption,
  type WorkflowReply,
  type WorkflowState,
} from '@/lib/assistantWorkflows';
import { reportMenuItems } from '@/lib/assistantReportDefinitions';
import { buildMxPdfReportHtml, downloadMxPdfReport, reportTypeFromAction, type MxPdfReportInput } from '@/lib/mxPdfReports';
import { loadBrowserReportInput } from '@/lib/reportData';
import { resolveSosAlert } from '@/lib/resolveSosAlert';
import { setFeedbackSoundEnabled } from '@/lib/feedbackSound';
import { startSosSiren, stopSosSiren } from '@/lib/sosSirenManager';

import { PATROL_PERFORMANCE_BUCKETS, patrolPerformanceInRange, type PatrolPerformanceBucket } from '@/lib/patrolPerformance';
import { DASHBOARD_PERIOD_OPTIONS, formatOperationalInput, operationalDayStart, parseOperationalDateTime, resolveDashboardPeriod, withCarriedOver, withinPeriod, type DashboardPeriod } from '@/lib/dashboardPeriod';
import { newSirenAlerts, sosLifecycleStatus } from '@/lib/sosStatus';
import { useCompanyId } from '@/hooks/usePatrolScanData';
import { useOperationalDay } from '@/hooks/useOperationalDay';
const LiveMap = lazy(() => import('@/components/dashboard/LiveMap'));
const BulkRegistration = lazy(() => import('./BulkRegistration'));

type Message = { id: number; from: 'assistant' | 'user'; title?: string; menuKey?: string; activityType?: ActivityType; body: ReactNode };
type AdaptivePanelLayout = 'compact' | 'expanded';
type AssistantPanelLayout = AdaptivePanelLayout;
type MapPanelLayout = AdaptivePanelLayout;
type AssistantLayoutSource = 'auto' | 'manual';
const EXPANDED_WORKSPACE_ACTIONS = new Set([
  'attendance_biometric_management',
  'attendance_biometric_testing',
  'attendance_reviews',
  'attendance_reports',
  'saved_reports',
  'routes',
  'schedules',
  'pending_nfc',
  'view_companies',
  'view_sites',
  'view_whatsapp_numbers',
  'secure_devices',
]);
const EXPANDED_ACTION_PREFIXES = ['report:'];
function actionNeedsExpandedAssistant(action: string) {
  return EXPANDED_WORKSPACE_ACTIONS.has(action) || action.startsWith('attendance_') || EXPANDED_ACTION_PREFIXES.some((prefix) => action.startsWith(prefix));
}
type SessionRow = AssistantPatrolRow & { patrol_routes?: { id?: string | null; name: string } | null; patrol_templates?: { id?: string | null; name: string } | null; sites?: { name: string } | null };
type MissedCheckpointRow = {
  id: string;
  status: string | null;
  scheduled_at: string | null;
  scheduled_order: number | null;
  checkpoint_name_snapshot: string | null;
  checkpoints?: { name: string } | null;
  patrol_sessions?: { id: string; status: string | null; scheduled_start: string | null; site_id: string | null; patrol_routes?: { name: string } | null; sites?: { name: string } | null } | null;
};

type DashboardDevice = { id: string; status?: string | null; device_identifier?: string | null; device_name?: string | null; last_seen_at?: string | null; site_id?: string | null };
type DashboardAlert = { id: string; type?: string | null; is_read?: boolean | null; title?: string | null; message?: string | null; created_at?: string | null; site_id?: string | null; checkpoint_id?: string | null; resolved_at?: string | null; resolved_by?: string | null; resolved_source?: string | null; acknowledged_at?: string | null };
type DashboardIncident = { id: string; resolved?: boolean | null; severity?: string | null; title?: string | null; incident_type?: string | null; created_at?: string | null; site_id?: string | null };
type DashboardScan = { id: string; scanned_at?: string | null; tag_status?: string | null; device_identifier?: string | null; checkpoints?: { name?: string | null } | null; guards?: { full_name?: string | null } | null };
type DatalogSubmission = { id: string; submitted_at?: string | null; datalog_value?: string | null; responses_json?: any; site_id?: string | null; checkpoint_id?: string | null; scan_logs?: { device_identifier?: string | null; gps_lat?: number | null; gps_lng?: number | null } | null; sites?: { name?: string | null } | null; checkpoints?: { name?: string | null; data_log_label?: string | null } | null };
type IncidentPhotoActivity = { id: string; captured_at?: string | null; created_at?: string | null; company_id?: string | null; site_id?: string | null; device_identifier?: string | null; storage_path?: string | null; media_type?: string | null; gps_lat?: number | null; gps_lng?: number | null; gps_accuracy?: number | null; sites?: { name?: string | null } | null };
type RecordingActivity = { id: string; captured_at?: string | null; created_at?: string | null; company_id?: string | null; site_id?: string | null; device_identifier?: string | null; storage_path?: string | null; filename?: string | null; media_type?: string | null; duration_seconds?: number | null; gps_lat?: number | null; gps_lng?: number | null; gps_accuracy?: number | null; sites?: { name?: string | null } | null };
type ActivityType = 'scans' | 'photos' | 'datalog' | 'sos' | 'recordings';
type ActivityAckRow = { activity_type: ActivityType; acknowledged_at: string | null };
type LiveCheckpointRow = { id: string; session_id?: string | null; patrol_session_id?: string | null; status?: string | null; scheduled_at?: string | null; scheduled_order?: number | null; checkpoint_name_snapshot?: string | null; scanned_at?: string | null; checkpoints?: { name?: string | null } | null };
type AssistantCompany = { id: string; name: string; status?: string | null; site_count?: number; reference?: string | null };
type AssistantSite = { id: string; company_id: string; company_name?: string | null; name: string; address?: string | null; gps_lat?: number | null; gps_lng?: number | null; status?: string | null; created_at?: string | null };

const ACTIVITY_TYPES: ActivityType[] = ['scans', 'photos', 'datalog', 'sos', 'recordings'];
const isAudioEvidencePath = (path?: string | null) => /\.(m4a|mp3|wav|aac|ogg|webm)$/i.test(path ?? '');
const isImageEvidencePath = (path?: string | null) => /\.(jpe?g|png|webp|gif)$/i.test(path ?? '');

const PERIODS: Record<string, { label: string; from: () => Date; to: () => Date; range: string }> = {
  today: { label: 'Today', range: 'today', from: () => startOfDay(0), to: () => new Date() },
  yesterday: { label: 'Yesterday', range: '7d', from: () => startOfDay(1), to: () => startOfDay(0) },
  week: { label: 'This Week', range: '7d', from: () => startOfDay(7), to: () => new Date() },
};

// RLS-scoped fallback polling recovers missed events and refreshes tables not published
// to realtime (including datalogs and patrol sessions).
const DASHBOARD_POLL_MS = 30_000;

// Midnight in Botswana (Africa/Gaborone), whatever timezone the controller's browser uses.
function startOfDay(daysAgo: number) {
  return new Date(operationalDayStart(Date.now()) - daysAgo * 24 * 60 * 60 * 1000);
}
const MEDIA_COLUMNS = 'id, captured_at, created_at, company_id, site_id, device_identifier, storage_path, media_type, filename, duration_seconds, gps_lat, gps_lng, gps_accuracy, sites(name)';
const isAudioMedia = (row: { media_type?: string | null; storage_path?: string | null }) => row.media_type === 'audio' || isAudioEvidencePath(row.storage_path);
const withRecordingName = (row: RecordingActivity): RecordingActivity => ({ ...row, filename: row.filename ?? row.storage_path?.split('/').pop() ?? null });

function named(row: SessionRow): AssistantPatrolRow {
  return { ...row, patrol_id: row.patrol_routes?.id ?? row.patrol_templates?.id ?? null, patrol_name: row.patrol_routes?.name ?? row.patrol_templates?.name ?? 'Patrol', site_name: row.sites?.name ?? null };
}

export default function CommandCenter() {
  const navigate = useNavigate();
  const location = useLocation();
  const bulkRegistrationOpen = location.pathname === '/bulk-registration';
  const { user } = useAuth();
  const { canManage, role } = useUserRole();
  const { isPlatformOwner } = usePlatformAdmin();
  const { data: sites = [] } = useSites();
  const queryClient = useQueryClient();
  const [state, setState] = useState<RouterState>({ mode: 'user', activeMenu: USER_HOME, activeSiteId: null });
  const [bulkRegistrationVisited, setBulkRegistrationVisited] = useState(bulkRegistrationOpen);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [inlinePanel, setInlinePanel] = useState<ReactNode | null>(null);
  const [assistantLayout, setAssistantLayout] = useState<AssistantPanelLayout>('compact');
  const [assistantLayoutSource, setAssistantLayoutSource] = useState<AssistantLayoutSource>('auto');
  const [workspaceReturnMenu, setWorkspaceReturnMenu] = useState<string | null>(null);
  const [mapLayout, setMapLayout] = useState<MapPanelLayout>('compact');
  const [mapResizeSignal, setMapResizeSignal] = useState(0);
  const [mobileDashboardView, setMobileDashboardView] = useState<'assistant' | 'operations'>('assistant');
  const [pendingConfirm, setPendingConfirm] = useState<null | { label: string; run: () => Promise<void> }>(null);
  const [workflow, setWorkflow] = useState<WorkflowState | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const operationalToday = useOperationalDay();
  const periodParam = searchParams.get('period');
  const periodFromParam = searchParams.get('from');
  const periodToParam = searchParams.get('to');
  // Recomputed when the Botswana day changes, so "Today" resets at midnight without a reload.
  const period = useMemo(() => resolveDashboardPeriod(periodParam, Date.now(), { from: periodFromParam, to: periodToParam }), [periodParam, periodFromParam, periodToParam, operationalToday]);
  const viewingToday = period.key === 'today';
  const [customOpen, setCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState({ from: '', to: '' });
  const customDraftValid = (() => {
    const from = parseOperationalDateTime(customDraft.from);
    const to = parseOperationalDateTime(customDraft.to);
    return from !== null && to !== null && from <= to;
  })();
  const choosePeriod = (key: string) => {
    if (key === 'custom') {
      setCustomDraft({ from: formatOperationalInput(period.fromMs), to: formatOperationalInput(Math.min(period.toMs - 60_000, Date.now())) });
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('from');
      next.delete('to');
      if (key === 'today') next.delete('period'); else next.set('period', key);
      return next;
    }, { replace: true });
  };
  const applyCustomPeriod = () => {
    if (!customDraftValid) return;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('period', 'custom');
      next.set('from', customDraft.from);
      next.set('to', customDraft.to);
      return next;
    }, { replace: true });
  };
  const [resolvingSosId, setResolvingSosId] = useState<string | null>(null);
  const [acknowledgedSosIds, setAcknowledgedSosIds] = useState<Set<string>>(() => new Set());
  const [sosSoundArmed, setSosSoundArmed] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem('mxpatrol_sos_sound_armed') === 'true');
  const [sosSoundPrompt, setSosSoundPrompt] = useState(false);
  const seenSosIdsRef = useRef<Set<string>>(new Set());
  const sosInitialLoadRef = useRef(false);
  const sosSessionStartRef = useRef(Date.now());
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const forceNextScrollRef = useRef(false);

  useEffect(() => {
    if (bulkRegistrationOpen) setBulkRegistrationVisited(true);
    if (bulkRegistrationOpen && canManage) {
      setState((current) => current.mode === 'management' ? current : { ...current, mode: 'management', activeMenu: MANAGEMENT_HOME, history: [] });
    }
  }, [bulkRegistrationOpen, canManage]);

  const platformCompanies = useQuery({
    queryKey: ['assistant_platform_companies', isPlatformOwner],
    enabled: !!user && isPlatformOwner,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('management-actions', { body: { action: 'list_companies', input: {} } });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      return (((data as any)?.record?.rows ?? []) as AssistantCompany[]);
    },
  });

  const selectedCompany = (platformCompanies.data ?? []).find((company) => company.id === selectedCompanyId) ?? null;
  const selectedCompanyName = selectedCompany?.name ?? (isPlatformOwner ? 'No company selected' : 'Your company');

  const platformSites = useQuery({
    queryKey: ['assistant_company_sites', selectedCompanyId],
    enabled: !!user && canManage && isPlatformOwner && !!selectedCompanyId,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('management-actions', { body: { action: 'list_sites', input: { company_id: selectedCompanyId } } });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      return (((data as any)?.record?.rows ?? []) as AssistantSite[]);
    },
  });

  const ownerCompanySites = (platformSites.data ?? []) as AssistantSite[];
  const availableSites = (isPlatformOwner ? ownerCompanySites : sites) as AssistantSite[];
  const allSitesSelected = state.activeSiteId === 'all';
  const activeSite = allSitesSelected ? null : availableSites.find((site) => site.id === state.activeSiteId) ?? availableSites[0] ?? null;
  const selectedSiteId = allSitesSelected ? null : activeSite?.id ?? null;
  const selectedSite = allSitesSelected ? 'All Sites' : activeSite?.name ?? 'No site assigned';
  // A platform owner starts on their own company, so sites, reports and the map are scoped without an extra step.
  const { data: ownCompanyId } = useCompanyId();
  const defaultedCompanyRef = useRef(false);
  useEffect(() => {
    if (defaultedCompanyRef.current || !isPlatformOwner || selectedCompanyId || !ownCompanyId) return;
    defaultedCompanyRef.current = true;
    setSelectedCompanyId(ownCompanyId);
  }, [isPlatformOwner, selectedCompanyId, ownCompanyId]);
  const ownerScoped = isPlatformOwner && !!selectedCompanyId;
  const activityCompanyId = selectedCompanyId ?? activeSite?.company_id ?? availableSites[0]?.company_id ?? null;
  useRealtimeSubscriptions(activityCompanyId);
  const mode: AssistantMode = state.mode;
  const canManageDemo = canManage && isPlatformOwner && activityCompanyId === DEMO_COMPANY_ID && mode === 'management';
  // Conversation bodies retain mounted controls. Discard demo controls when scope changes.
  useEffect(() => {
    setMessages((rows) => rows.filter((row) => !row.activityType && row.title !== 'DEMO CHECKPOINT MANAGEMENT' && !row.title?.startsWith('CHECKPOINTS - ') && !row.title?.startsWith('EDIT CHECKPOINT - ')));
    setState((current) => current.activeMenu === 'management_demo_checkpoints'
      ? { ...current, activeMenu: 'management_checkpoints', history: [] } : current);
  }, [activityCompanyId, selectedSiteId, canManageDemo]);
  // The checkpoint editor writes, so it leaves the conversation with management access.
  useEffect(() => {
    if (mode === 'management' && canManage) return;
    setMessages((rows) => rows.some((row) => row.title?.startsWith('EDIT CHECKPOINT - ')) ? rows.filter((row) => !row.title?.startsWith('EDIT CHECKPOINT - ')) : rows);
  }, [mode, canManage]);


  const devices = useDevices(selectedSiteId ?? 'all');
  const alerts = useAlerts();
  const incidents = useIncidents();
  const scans = useScanLogs(selectedSiteId ?? 'all');
  const checkpoints = useCheckpoints(selectedSiteId ?? 'all');
  const reportJobs = useReportJobs();
  const scanCountToday = useQuery({
    queryKey: ['dashboard_scan_count_today', selectedCompanyId, selectedSiteId, period.fromIso, period.toIso],
    enabled: !!user && (!isPlatformOwner || !!selectedCompanyId),
    queryFn: async () => {
      let query = supabase
        .from('scan_logs')
        .select('id', { count: 'exact', head: true })
        .gte('scanned_at', period.fromIso)
        .lt('scanned_at', period.toIso);
      if (ownerScoped && selectedCompanyId) query = query.eq('company_id', selectedCompanyId);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    },
  });

  // Today's lists reuse the live dashboard data; other periods load their own scans and patrol sessions.
  const periodScans = useQuery({
    queryKey: ['dashboard_period_scans', selectedCompanyId, selectedSiteId, period.fromIso, period.toIso],
    enabled: !viewingToday && !!user && (!isPlatformOwner || !!selectedCompanyId),
    queryFn: async () => {
      let query = supabase
        .from('scan_logs')
        .select('*, sites(name), guards(full_name, badge_number), checkpoints(name)')
        .gte('scanned_at', period.fromIso)
        .lt('scanned_at', period.toIso)
        .order('scanned_at', { ascending: false })
        .limit(200);
      if (ownerScoped && selectedCompanyId) query = query.eq('company_id', selectedCompanyId);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as DashboardScan[];
    },
  });

  const configOptions = useQuery({
    queryKey: ['assistant_workflow_options', selectedSiteId],
    enabled: !!selectedSiteId && canManage,
    queryFn: async () => {
      const [routes, forms, profiles, roles] = await Promise.all([
        supabase.from('patrol_routes').select('id, name').eq('site_id', selectedSiteId!).eq('status', 'active').order('name'),
        supabase
          .from('data_log_forms')
          .select('id, name, site_id, data_log_form_fields(id)')
          .eq('is_active', true)
          .or(`site_id.is.null,site_id.eq.${selectedSiteId!}`)
          .order('name'),
        supabase.from('profiles').select('id, full_name, phone').order('full_name'),
        supabase.from('user_roles').select('user_id, role'),
      ]);
      if (routes.error) throw routes.error;
      if (forms.error) throw forms.error;
      if (profiles.error) throw profiles.error;
      if (roles.error) throw roles.error;
      const roleByUser = new Map((roles.data ?? []).map((row: any) => [String(row.user_id), String(row.role)]));
      const users = (profiles.data ?? []).map((row: any) => ({ id: String(row.id), name: String(row.full_name ?? row.phone ?? row.id), phone: row.phone ?? null, role: roleByUser.get(String(row.id)) ?? null }));
      return { routes: routes.data ?? [], forms: forms.data ?? [], users };
    },
  });

  const whatsappAuthorizations = useQuery({
    queryKey: ['assistant_whatsapp_authorizations', selectedSiteId],
    enabled: !!selectedSiteId && canManage,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('management-actions', {
        body: { action: 'list_whatsapp_authorizations', input: { site_id: selectedSiteId } },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      return (((data as any)?.record?.rows ?? []) as any[]);
    },
  });

  const patrols = useQuery({
    queryKey: ['assistant_patrol_sessions', selectedSiteId],
    enabled: !!selectedSiteId,
    refetchInterval: DASHBOARD_POLL_MS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('patrol_sessions')
        .select('id, status, scheduled_start, scheduled_end, actual_start, finalized_at, checkpoint_completed, checkpoint_total, site_id, patrol_routes(id,name), patrol_templates(id,name), sites(name)')
        .eq('site_id', selectedSiteId!)
        .order('scheduled_start', { ascending: false })
        .limit(100);
      if (error) throw error;
      return ((data ?? []) as unknown as SessionRow[]).map(named);
    },
  });

  const periodPatrols = useQuery({
    queryKey: ['dashboard_period_patrols', selectedCompanyId, selectedSiteId, period.fromIso, period.toIso],
    enabled: !viewingToday && !!user && (!!selectedSiteId || ownerScoped),
    refetchInterval: period.toMs > Date.now() ? DASHBOARD_POLL_MS : false,
    queryFn: async () => {
      let query = supabase
        .from('patrol_sessions')
        .select('id, status, scheduled_start, scheduled_end, actual_start, finalized_at, checkpoint_completed, checkpoint_total, site_id, patrol_routes(id,name), patrol_templates(id,name), sites(name)')
        .gte('scheduled_start', period.fromIso)
        .lt('scheduled_start', period.toIso)
        .order('scheduled_start', { ascending: false })
        .limit(1000);
      if (ownerScoped && selectedCompanyId) query = query.eq('company_id', selectedCompanyId);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { data, error } = await query;
      if (error) throw error;
      return ((data ?? []) as unknown as SessionRow[]).map(named);
    },
  });

  const missedCheckpoints = useQuery({
    queryKey: ['assistant_missed_checkpoints', selectedSiteId, operationalToday],
    enabled: !!selectedSiteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('patrol_session_checkpoints')
        .select('id, status, scheduled_at, scheduled_order, checkpoint_name_snapshot, checkpoints(name), patrol_sessions!inner(id, status, scheduled_start, site_id, patrol_routes(name), sites(name))')
        .in('status', ['missed', 'overdue'])
        .gte('scheduled_at', startOfDay(0).toISOString())
        .lte('scheduled_at', new Date().toISOString())
        .eq('patrol_sessions.site_id', selectedSiteId!)
        .order('scheduled_at', { ascending: false })
        .limit(25);
      if (error) throw error;
      return (data ?? []) as unknown as MissedCheckpointRow[];
    },
  });
  const dataLogSubmissions = useQuery({
    queryKey: ['assistant_data_log_submissions', selectedCompanyId, selectedSiteId, period.fromIso, period.toIso],
    enabled: !!user && (!isPlatformOwner || !!selectedCompanyId),
    refetchInterval: DASHBOARD_POLL_MS,
    queryFn: async () => {
      // The counter uses the exact total; the list shows the newest submissions of the period.
      let query = (supabase as any)
        .from('data_log_submissions')
        .select('id, submitted_at, datalog_value, responses_json, site_id, checkpoint_id, sites(name), checkpoints(name, data_log_label), scan_logs!data_log_submissions_scan_log_id_fkey(device_identifier, gps_lat, gps_lng)', { count: 'exact' })
        .gte('submitted_at', period.fromIso)
        .lt('submitted_at', period.toIso)
        .order('submitted_at', { ascending: false })
        .limit(100);
      if (ownerScoped && selectedCompanyId) query = query.eq('company_id', selectedCompanyId);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { data, error, count } = await query;
      if (error) throw error;
      const rows = (data ?? []) as DatalogSubmission[];
      return { rows, count: (count as number | null) ?? rows.length };
    },
  });

  const incidentPhotoActivity = useQuery({
    queryKey: ['dashboard_incident_photo_activity', activityCompanyId, selectedSiteId, period.fromIso, period.toIso],
    enabled: !!user && !!activityCompanyId,
    refetchInterval: DASHBOARD_POLL_MS,
    queryFn: async () => {
      const client = supabase as any;
      let query = client
        .from('incident_report_photos')
        .select(MEDIA_COLUMNS)
        .eq('company_id', activityCompanyId!)
        .gte('captured_at', period.fromIso)
        .lt('captured_at', period.toIso)
        .order('captured_at', { ascending: false })
        .limit(300);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { data, error } = await query;
      if (error) throw error;
      return ((data ?? []) as IncidentPhotoActivity[]).filter((row) => (row.media_type ?? 'photo') === 'photo' && !isAudioEvidencePath(row.storage_path));
    },
  });

  const recordingActivity = useQuery({
    queryKey: ['dashboard_recording_activity', activityCompanyId, selectedSiteId, period.fromIso, period.toIso],
    enabled: !!user && !!activityCompanyId,
    refetchInterval: DASHBOARD_POLL_MS,
    queryFn: async () => {
      const client = supabase as any;
      let query = client
        .from('incident_report_photos')
        .select(MEDIA_COLUMNS)
        .eq('company_id', activityCompanyId!)
        .gte('captured_at', period.fromIso)
        .lt('captured_at', period.toIso)
        .order('captured_at', { ascending: false })
        .limit(300);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { data, error } = await query;
      if (error) throw error;
      return ((data ?? []) as RecordingActivity[]).filter(isAudioMedia).map(withRecordingName);
    },
  });

  // Photos and recordings of any date that no controller has decided on yet. They stay listed whatever
  // period is selected. The key sits under 'evidence_reviews' so every decision and media event refreshes it.
  const pendingMedia = useQuery({
    queryKey: ['evidence_reviews', 'pending_media', activityCompanyId, selectedSiteId],
    enabled: !!user && !!activityCompanyId,
    queryFn: async () => {
      const client = supabase as any;
      let query = client
        .from('incident_report_photos')
        .select(MEDIA_COLUMNS + ', evidence_reviews(id)')
        .eq('company_id', activityCompanyId!)
        .is('evidence_reviews', null)
        .order('captured_at', { ascending: false })
        .limit(300);
      if (selectedSiteId) query = query.eq('site_id', selectedSiteId);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as RecordingActivity[];
    },
  });

  // SOS alerts raised in the selected period, plus every SOS alert that is still unresolved.
  const sosAlertRows = useQuery({
    queryKey: ['dashboard_sos_alerts', activityCompanyId, period.fromIso, period.toIso],
    enabled: !!user && !!activityCompanyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('alerts')
        .select('*, sites(name), checkpoints(name)')
        .eq('company_id', activityCompanyId!)
        .eq('type', 'panic_button')
        .or(`and(created_at.gte.${period.fromIso},created_at.lt.${period.toIso}),and(resolved_at.is.null,or(is_read.is.null,is_read.is.false))`)
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data ?? []) as unknown as DashboardAlert[];
    },
  });

  const evidenceDecisions = useEvidenceDecisions(activityCompanyId, period.fromIso, DASHBOARD_POLL_MS);

  const activityAcknowledgements = useQuery({
    queryKey: ['dashboard_activity_acknowledgements', user?.id, activityCompanyId, selectedSiteId],
    enabled: !!user?.id && !!activityCompanyId,
    queryFn: async () => {
      const client = supabase as any;
      let query = client
        .from('user_activity_acknowledgements')
        .select('activity_type, acknowledged_at')
        .eq('user_id', user!.id)
        .eq('company_id', activityCompanyId!)
        .in('activity_type', ACTIVITY_TYPES)
        .order('acknowledged_at', { ascending: false });
      query = selectedSiteId ? query.eq('site_id', selectedSiteId) : query.is('site_id', null);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as ActivityAckRow[];
    },
  });
  const ownerScopedData = useQuery({
    queryKey: ['assistant_owner_scoped_dashboard', selectedCompanyId, selectedSiteId],
    enabled: !!user && ownerScoped && !!selectedCompanyId,
    queryFn: async () => {
      const companyId = selectedCompanyId!;
      const siteId = selectedSiteId;
      const siteScoped = (query: any) => siteId ? query.eq('site_id', siteId) : query;
      const alertQuery = siteId
        ? supabase.from('alerts').select('*, sites(name), checkpoints(name), patrol_sessions(status, patrol_routes(name), patrol_templates(name))').eq('company_id', companyId).eq('site_id', siteId).order('created_at', { ascending: false }).limit(100)
        : supabase.from('alerts').select('*, sites(name), checkpoints(name), patrol_sessions(status, patrol_routes(name), patrol_templates(name))').eq('company_id', companyId).order('created_at', { ascending: false }).limit(100);
      const [deviceRows, alertRows, incidentRows, scanRows, checkpointRows, patrolRows, dataLogRows, routeRows, formRows] = await Promise.all([
        siteScoped(supabase.from('devices').select('*, sites(name)').eq('company_id', companyId)).order('last_seen_at', { ascending: false }).limit(100),
        alertQuery,
        siteScoped(supabase.from('incidents').select('*').eq('company_id', companyId)).order('created_at', { ascending: false }).limit(100),
        siteScoped(supabase.from('scan_logs').select('*, sites(name), guards(full_name, badge_number), checkpoints(name)').eq('company_id', companyId)).order('scanned_at', { ascending: false }).limit(200),
        siteScoped(supabase.from('checkpoints').select('*, sites(name)').eq('company_id', companyId)).order('sort_order').limit(200),
        siteScoped(supabase.from('patrol_sessions').select('id, status, scheduled_start, scheduled_end, actual_start, finalized_at, checkpoint_completed, checkpoint_total, site_id, patrol_routes(id,name), patrol_templates(id,name), sites(name)').eq('company_id', companyId)).order('scheduled_start', { ascending: false }).limit(100),
        siteScoped(supabase.from('data_log_submissions').select('id, submitted_at, datalog_value, responses_json, site_id, checkpoint_id, sites(name), checkpoints(name, data_log_label)').eq('company_id', companyId)).order('submitted_at', { ascending: false }).limit(100),
        siteScoped(supabase.from('patrol_routes').select('id, name').eq('company_id', companyId)).eq('status', 'active').order('name'),
        siteId ? supabase.from('data_log_forms').select('id, name, site_id, data_log_form_fields(id)').eq('company_id', companyId).eq('is_active', true).or(`site_id.is.null,site_id.eq.${siteId}`).order('name') : supabase.from('data_log_forms').select('id, name, site_id, data_log_form_fields(id)').eq('company_id', companyId).eq('is_active', true).order('name'),
      ]);
      const results = [deviceRows, alertRows, incidentRows, scanRows, checkpointRows, patrolRows, dataLogRows, routeRows, formRows];
      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;
      const siteCheckpointIds = new Set((checkpointRows.data ?? []).map((c) => c.id));
      const siteAlertsData = siteId ? (alertRows.data ?? []).filter((a) => a.site_id === siteId || (!!a.checkpoint_id && siteCheckpointIds.has(a.checkpoint_id))) : (alertRows.data ?? []);
      return {
        devices: deviceRows.data ?? [],
        alerts: siteAlertsData,
        incidents: incidentRows.data ?? [],
        scans: scanRows.data ?? [],
        checkpoints: checkpointRows.data ?? [],
        patrols: ((patrolRows.data ?? []) as unknown as SessionRow[]).map(named),
        dataLogs: dataLogRows.data ?? [],
        routes: routeRows.data ?? [],
        forms: formRows.data ?? [],
      };
    },
  });

  const ownerData = ownerScoped ? ownerScopedData.data : null;
  const siteDevices = (ownerData?.devices ?? devices.data ?? []) as DashboardDevice[];
  const siteCheckpointIdSet = new Set(((checkpoints.data ?? []) as any[]).map((cp) => cp.id));
  const alertInSite = (row: DashboardAlert) => {
    if (!selectedSiteId) return true;
    if (row.site_id) return row.site_id === selectedSiteId;
    if (row.checkpoint_id) return siteCheckpointIdSet.has(row.checkpoint_id);
    return false;
  };
  const siteAlerts = ownerData ? (ownerData.alerts as DashboardAlert[]) : ((alerts.data ?? []) as DashboardAlert[]).filter(alertInSite);
  const siteIncidents = ownerData ? (ownerData.incidents as DashboardIncident[]) : ((incidents.data ?? []) as DashboardIncident[]).filter((row) => !selectedSiteId || row.site_id === selectedSiteId);
  const sitePatrols = ownerData?.patrols ?? patrols.data ?? [];
  const siteScans = (ownerData?.scans ?? scans.data ?? []) as DashboardScan[];
  const siteCheckpoints = (ownerData?.checkpoints ?? checkpoints.data ?? []) as any[];
  const siteRoutes = (ownerData?.routes ?? configOptions.data?.routes ?? []) as any[];
  const siteForms = (ownerData?.forms ?? configOptions.data?.forms ?? []) as any[];
  const siteReportJobs = (reportJobs.data ?? []).filter((job) => !selectedSiteId || job.site_id === selectedSiteId || job.site_id === null);
  const siteDataLogs = (ownerData?.dataLogs ?? dataLogSubmissions.data?.rows ?? []) as DatalogSubmission[];
  const livePatrolRows = sitePatrols.filter((row) => ["active", "in_progress", "late_start", "awaiting_start"].includes(String(row.status)));
  const livePatrolIds = livePatrolRows.map((row) => row.id).filter(Boolean);
  const livePatrolCheckpoints = useQuery({
    queryKey: ["assistant_live_patrol_checkpoints", selectedSiteId, livePatrolIds.join("|")],
    enabled: livePatrolIds.length > 0,
    queryFn: async () => {
      // Cast the client: the generated types make this chained query
      // instantiate infinitely deep for TypeScript.
      const client = supabase as any;
      const { data, error } = await client
        .from("patrol_session_checkpoints")
        .select("id, session_id, status, scheduled_at, scheduled_order, checkpoint_name_snapshot, scanned_at, checkpoints(name)")
        .in("session_id", livePatrolIds)
        .in("status", ["pending", "scheduled", "due", "overdue"])
        .order("scheduled_at", { ascending: true })
        .order("scheduled_order", { ascending: true })
        .limit(100);
      if (error) throw error;
      return ((data ?? []) as LiveCheckpointRow[]).map((row) => ({ ...row, patrol_session_id: row.session_id ?? row.patrol_session_id ?? null }));
    },
  });
  const activeSosAlerts = useMemo(() => siteAlerts.filter((alert) => alert.type === 'panic_button' && !alert.is_read), [siteAlerts]);
  const unacknowledgedSosAlerts = useMemo(() => activeSosAlerts.filter((alert) => !(alert as { acknowledged_at?: string | null }).acknowledged_at && !acknowledgedSosIds.has(alert.id)), [acknowledgedSosIds, activeSosAlerts]);

  useEffect(() => {
    sosInitialLoadRef.current = false;
    seenSosIdsRef.current = new Set();
    setAcknowledgedSosIds(new Set());
    stopSosSiren();
  }, [selectedSiteId]);

  useEffect(() => {
    if (sosSoundArmed) return;
    const arm = () => {
      setFeedbackSoundEnabled(true);
      window.localStorage.setItem('mxpatrol_sos_sound_armed', 'true');
      setSosSoundArmed(true);
      setSosSoundPrompt(false);
    };
    window.addEventListener('pointerdown', arm, { once: true });
    window.addEventListener('keydown', arm, { once: true });
    return () => {
      window.removeEventListener('pointerdown', arm);
      window.removeEventListener('keydown', arm);
    };
  }, [sosSoundArmed]);

  const sosAlertsLoaded = ownerScoped ? ownerScopedData.isSuccess : alerts.isSuccess;
  useEffect(() => {
    // Wait for the first load, so alerts that were already open are never mistaken for new ones.
    if (!sosAlertsLoaded) return;
    const activeIds = activeSosAlerts.map((alert) => alert.id);
    if (!sosInitialLoadRef.current) {
      seenSosIdsRef.current = new Set(activeIds);
      sosInitialLoadRef.current = true;
      return;
    }
    const unseen = activeSosAlerts.filter((alert) => !seenSosIdsRef.current.has(alert.id));
    if (!unseen.length) return;
    // Only a genuinely new, unacknowledged SOS sounds; voice messages, refreshes and filter changes cannot.
    const nextNew = newSirenAlerts(unseen, seenSosIdsRef.current, sosSessionStartRef.current);
    for (const alert of unseen) seenSosIdsRef.current.add(alert.id);
    if (!nextNew.length) return;
    setAcknowledgedSosIds((prev) => {
      const next = new Set(prev);
      for (const alert of nextNew) next.delete(alert.id);
      return next;
    });
    if (!sosSoundArmed) setSosSoundPrompt(true);
    startSosSiren();
  }, [activeSosAlerts, sosSoundArmed, sosAlertsLoaded]);

  useEffect(() => {
    if (!unacknowledgedSosAlerts.length) stopSosSiren();
  }, [unacknowledgedSosAlerts.length]);


  useEffect(() => {
    if (!shouldAutoScrollRef.current && !forceNextScrollRef.current) return;
    messagesEndRef.current?.scrollIntoView({ block: 'end', behavior: forceNextScrollRef.current ? 'smooth' : 'auto' });
    forceNextScrollRef.current = false;
  }, [messages.length, pendingConfirm, inlinePanel, mode, selectedSite]);

  const handleConversationScroll = () => {
    const node = conversationRef.current;
    if (!node) return;
    const distanceFromBottom = node.scrollHeight - node.scrollTop - node.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 96;
  };

  const addAssistant = (title: string, body: ReactNode, menuKey?: string) => setMessages((rows) => [...rows, { id: Date.now() + rows.length, from: 'assistant', title, body, menuKey }]);
  const addUser = (body: string) => setMessages((rows) => [...rows, { id: Date.now() + rows.length, from: 'user', body }]);
  const pulseMapResize = () => window.setTimeout(() => setMapResizeSignal((value) => value + 1), 80);
  const setMapPanelLayout = (layout: MapPanelLayout) => {
    setMapLayout(layout);
    pulseMapResize();
  };
  const setAutomaticAssistantLayout = (layout: AssistantPanelLayout) => {
    setAssistantLayoutSource('auto');
    setAssistantLayout(layout);
  };
  const requestAssistantWorkspace = (layout: AssistantPanelLayout) => {
    if (assistantLayoutSource === 'manual') return;
    if (layout === 'expanded') setMapPanelLayout('compact');
    setAssistantLayout(layout);
  };
  const setMapWorkspace = (layout: MapPanelLayout) => {
    if (layout === 'expanded') setAutomaticAssistantLayout('compact');
    setMapPanelLayout(layout);
  };
  const toggleAssistantLayout = () => {
    setAssistantLayout((current) => {
      const next = current === 'expanded' ? 'compact' : 'expanded';
      if (next === 'expanded') setMapPanelLayout('compact');
      setAssistantLayoutSource(next === 'expanded' ? 'manual' : 'auto');
      return next;
    });
  };
  const toggleMapLayout = () => setMapWorkspace(mapLayout === 'expanded' ? 'compact' : 'expanded');

  const workflowContext: WorkflowContext = useMemo(() => ({
    siteId: selectedSiteId,
    siteName: selectedSite,
    canManage,
    checkpoints: siteCheckpoints.map((row: any) => ({ id: String(row.id), name: String(row.name) })),
    routes: siteRoutes.map((row: any) => ({ id: String(row.id), name: String(row.name) })),
    forms: siteForms
      .map((row: any) => ({
        id: String(row.id),
        name: String(row.name),
        field_count: Array.isArray(row.data_log_form_fields) ? row.data_log_form_fields.length : 0,
      }))
      .filter((form: { field_count: number }) => form.field_count > 0),
    users: configOptions.data?.users ?? [],
    companies: platformCompanies.data ?? [],
    selectedCompanyId: isPlatformOwner ? selectedCompanyId : null,
    selectedCompanyName,
    isPlatformOwner,
    whatsappAuthorizations: whatsappAuthorizations.data ?? [],
  }), [selectedSiteId, selectedSite, canManage, checkpoints.data, configOptions.data, whatsappAuthorizations.data, platformCompanies.data, selectedCompanyId, selectedCompanyName, isPlatformOwner]);

  /** Runs the canonical management service shared with the WhatsApp Management AI. */
  const runManagementAction = async (payload: { action: string; input: Record<string, unknown> }) => {
    const { data, error } = await supabase.functions.invoke('management-actions', { body: payload });
    if (error) {
      let detail = error.message;
      const context = (error as any)?.context;
      if (context && typeof context.text === 'function') {
        const raw = await context.text().catch(() => '');
        try { detail = JSON.parse(raw)?.error ?? detail; } catch { detail = raw || detail; }
      }
      throw new Error(detail);
    }
    if ((data as any)?.error) throw new Error((data as any).error);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['devices'] }),
      queryClient.invalidateQueries({ queryKey: ['incidents'] }),
      queryClient.invalidateQueries({ queryKey: ['checkpoints'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant_config'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant_workflow_options'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant_whatsapp_authorizations'] }),
      queryClient.invalidateQueries({ queryKey: ['alerts'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant_owner_scoped_dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant_platform_companies'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant_company_sites'] }),
      queryClient.invalidateQueries({ queryKey: ['sites'] }),
    ]);
    return data as { summary: string; duplicate: boolean; record: Record<string, unknown> };
  };

  const showWorkflowReply = (reply: WorkflowReply) => {
    if (reply.kind === 'cancelled' || reply.kind === 'denied') {
      setWorkflow(null);
      if (reply.kind === 'cancelled') setAutomaticAssistantLayout('compact');
      return addAssistant(reply.title, <WorkflowBody lines={reply.lines} />);
    }
    if (reply.kind === 'confirm') {
      setWorkflow(reply.state);
      setPendingConfirm({
        label: 'Save this record to MX Patrol?',
        run: async () => {
          const result = await runManagementAction(reply.payload);
          setWorkflow(null);
          addAssistant(result.duplicate ? 'ALREADY SAVED' : 'SAVED', (
            <div>
              <p>{result.summary}</p>
              <p className='mt-2 text-slate-400'>Reference: {String(result.record?.reference ?? result.record?.id ?? '')}</p>
            </div>
          ));
        },
      });
      return addAssistant(reply.title, <WorkflowBody lines={reply.lines} />);
    }
    setWorkflow(reply.state);
    return addAssistant(reply.title, <WorkflowBody lines={reply.lines} options={reply.options} />);
  };
  const returnFromAssistantWorkspace = (key: string) => {
    setWorkflow(null);
    setPendingConfirm(null);
    setInlinePanel(null);
    setWorkspaceReturnMenu(null);
    setAutomaticAssistantLayout('compact');
    setState((prev) => ({ ...prev, activeMenu: key }));
    return showMenu(key);
  };

  const showMenu = (key: string) => {
    setWorkspaceReturnMenu(null);
    setAutomaticAssistantLayout('compact');
    const node = menuNode(key);
    if (key === 'management_demo_checkpoints' && !canManageDemo) return addAssistant('DEMO ACCESS REQUIRED', <p>Select MonitorMax in Management mode. Only platform owners can manage demonstration locations.</p>);
    if (key === 'user_patrol_status' || key === 'management_patrol_status') {
      return addAssistant(`PATROL STATUS TODAY - ${selectedSite}`, <PatrolStatusOverview site={selectedSite} rows={periodRows('today').sessions} node={node} loading={patrols.isLoading} />);
    }
    addAssistant(node.title, <MenuView site={selectedSite} node={node} isPlatformOwner={isPlatformOwner} canManageDemo={canManageDemo} />, key);
  };


  const rowsBetween = (from: number, to: number, sessions: AssistantPatrolRow[], scanRows: DashboardScan[]) => {
    const within = (iso: string | null | undefined) => {
      if (!iso) return false;
      const value = new Date(iso).getTime();
      return value >= from && value <= to;
    };
    return {
      sessions: sessions.filter((row) => within(row.scheduled_start)),
      scans: scanRows.filter((row: any) => within(row.scanned_at)),
      incidents: siteIncidents.filter((row: any) => within(row.created_at)),
      alerts: siteAlerts.filter((row: any) => within(row.created_at)),
      dataLogs: siteDataLogs.filter((row: any) => within(row.submitted_at ?? row.created_at)),
    };
  };
  const periodRows = (name: keyof typeof PERIODS) => rowsBetween(PERIODS[name].from().getTime(), PERIODS[name].to().getTime(), sitePatrols, siteScans);

  const runReportPeriod = (period: keyof typeof PERIODS) => {
    const rows = periodRows(period);
    const completed = rows.sessions.filter((row) => PATROL_STATUS_GROUPS.completed.includes(String(row.status) as never)).length;
    const missed = rows.sessions.filter((row) => row.status === 'missed').length;
    const missedCps = rows.sessions.reduce((total, row) => total + Math.max((row.checkpoint_total ?? 0) - (row.checkpoint_completed ?? 0), 0), 0);
    addAssistant(`${PERIODS[period].label.toUpperCase()} REPORT - ${selectedSite}`, (
      <div>
        <MetricGrid items={[['Patrols scheduled', rows.sessions.length], ['Completed', completed], ['Missed patrols', missed], ['Missed checkpoints', missedCps], ['Checkpoint scans', rows.scans.length], ['Incidents', rows.incidents.length], ['SOS alerts', rows.alerts.filter((row: any) => row.type === 'panic_button' && !row.is_read).length]]} />
        {rows.sessions.length ? <PatrolList rows={rows.sessions.slice(0, 6)} /> : <p className='mt-3'>No patrol sessions scheduled for this period at {selectedSite}.</p>}
      </div>
    ));
  };

  const handleAcknowledgeSos = (alert: DashboardAlert) => {
    setAcknowledgedSosIds((prev) => {
      const next = new Set(prev);
      next.add(alert.id);
      return next;
    });
    if (unacknowledgedSosAlerts.filter((row) => row.id !== alert.id).length === 0) stopSosSiren();
  };

  const handleEnableSosSound = () => {
    setFeedbackSoundEnabled(true);
    window.localStorage.setItem('mxpatrol_sos_sound_armed', 'true');
    setSosSoundArmed(true);
    setSosSoundPrompt(false);
    if (unacknowledgedSosAlerts.length) startSosSiren();
  };

  const handleResolveSos = async (alert: DashboardAlert) => {
    if (!canManage) throw new Error('Management access required');
    if (!window.confirm('Resolve this SOS alert? This closes the active SOS case but keeps it in reports/history.')) return;
    setResolvingSosId(alert.id);
    try {
      await resolveSosAlert(alert.id, selectedSiteId);
      handleAcknowledgeSos(alert);
      window.dispatchEvent(new CustomEvent('mxpatrol:sos-resolved', { detail: { id: alert.id } }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['alerts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard_sos_alerts'] }),
        queryClient.invalidateQueries({ queryKey: ['assistant_owner_scoped_dashboard'] }),
      ]);
    } finally {
      setResolvingSosId(null);
    }
  };

  const acknowledgeActivity = async (activityType: ActivityType) => {
    if (!user?.id || !activityCompanyId) return;
    const now = new Date().toISOString();
    const client = supabase as any;
    if (selectedSiteId) {
      const { error } = await client.from('user_activity_acknowledgements').upsert({
        user_id: user.id,
        company_id: activityCompanyId,
        site_id: selectedSiteId,
        activity_type: activityType,
        acknowledged_at: now,
        updated_at: now,
      }, { onConflict: 'user_id,company_id,site_id,activity_type' });
      if (error) throw error;
    } else {
      const existing = await client
        .from('user_activity_acknowledgements')
        .select('id')
        .eq('user_id', user.id)
        .eq('company_id', activityCompanyId)
        .eq('activity_type', activityType)
        .is('site_id', null)
        .order('acknowledged_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data?.id) {
        const { error } = await client
          .from('user_activity_acknowledgements')
          .update({ acknowledged_at: now, updated_at: now })
          .eq('id', existing.data.id);
        if (error) throw error;
      } else {
        const { error } = await client.from('user_activity_acknowledgements').insert({
          user_id: user.id,
          company_id: activityCompanyId,
          site_id: null,
          activity_type: activityType,
          acknowledged_at: now,
          updated_at: now,
        });
        if (error) throw error;
      }
    }
    await queryClient.invalidateQueries({ queryKey: ['dashboard_activity_acknowledgements'] });
  };

  const openActivityMetric = (activityType: ActivityType) => {
    const title = activityTitle(activityType, period.label) + ' - ' + selectedSite;
    setMessages((rows) => [...rows.filter((row) => row.activityType !== activityType), { id: Date.now(), from: 'assistant', title, activityType, body: null }]);
    if (activityType === 'sos') panelSosAlerts.filter((alert) => !alert.is_read).forEach(handleAcknowledgeSos);
    void acknowledgeActivity(activityType).catch((error) => addAssistant('ACKNOWLEDGEMENT FAILED', <p>{error instanceof Error ? error.message : 'Could not save activity acknowledgement.'}</p>));
  };
  const runAction = (action: string) => {    const expandedAction = actionNeedsExpandedAssistant(action);
    setWorkspaceReturnMenu(state.activeMenu);
    if (expandedAction) requestAssistantWorkspace('expanded');
    else if (assistantLayoutSource === 'auto') setAssistantLayout('compact');
    if (action === 'bulk_registration') { navigate('/bulk-registration'); return; }
    if (action === 'change_site') return addAssistant('CHANGE SITE', <SitePicker sites={availableSites} selectedId={selectedSiteId} onSelect={(site) => { setState((prev) => ({ ...prev, activeSiteId: site.id })); addAssistant('ACTIVE SITE UPDATED', <p>Now viewing <b>{site.name}</b>. All results are scoped to this site.</p>); }} />);
    if (action === 'dashboard_guidance') return addAssistant('DASHBOARD', <p>User Mode is for reports only. Use the Dashboard panels for live/current operations such as patrol status, devices, SOS, incidents, datalog, and live activity.</p>);
    if (action === 'live') return addAssistant('LIVE NOW - ' + selectedSite, <Summary devices={siteDevices} alerts={todayRows.alerts} incidents={openIncidents} patrols={operationPatrolRows} scans={todayRows.scans} />);
    if (action === 'attention') return addAssistant('ATTENTION TODAY - ' + selectedSite, <Attention devices={siteDevices} alerts={todayRows.alerts} patrols={todayPatrolRows} />);
    if (action === 'devices') return addAssistant('DEVICES - ' + selectedSite, <DeviceList devices={siteDevices} />);
    if (action === 'devices_offline') return addAssistant('OFFLINE DEVICES - ' + selectedSite, <DeviceList devices={siteDevices} offlineOnly />);
    if (action === 'incidents') return addAssistant('INCIDENTS - ' + selectedSite, <IncidentList rows={siteIncidents} />);
    if (action === 'incidents_open') return addAssistant('OPEN INCIDENTS - ' + selectedSite, <IncidentList rows={siteIncidents.filter((row: any) => !row.resolved)} />);
    if (action === 'incidents_high') return addAssistant('HIGH PRIORITY INCIDENTS - ' + selectedSite, <IncidentList rows={siteIncidents.filter((row: any) => ['high', 'critical'].includes(String(row.severity)))} />);
    if (action === 'incidents_resolved') return addAssistant('RESOLVED INCIDENTS - ' + selectedSite, <IncidentList rows={siteIncidents.filter((row: any) => row.resolved)} />);
    if (action.startsWith('demo_')) {
      if (!canManageDemo) return addAssistant('DEMO ACCESS REQUIRED', <p>Demonstration location management is restricted to MonitorMax platform owners.</p>);
      return addAssistant('DEMO CHECKPOINT MANAGEMENT', <DemoCheckpointManagement siteId={selectedSiteId} siteName={selectedSite} initialHistory={action === 'demo_location_history'} />);
    }
    if (action === 'checkpoints') return addAssistant('CHECKPOINTS - ' + selectedSite, <div className='space-y-3'>{canManageDemo && <DemoCheckpointManagement siteId={selectedSiteId} siteName={selectedSite} />}<CheckpointList rows={siteCheckpoints} /></div>);
    if (action === 'edit_checkpoint') {
      if (!canManage) return addAssistant('MANAGEMENT ACCESS REQUIRED', <p>Your account ({role}) does not have permission for management actions.</p>);
      return addAssistant('EDIT CHECKPOINT - ' + selectedSite, <AssistantCheckpointEditor companyId={activityCompanyId} siteId={selectedSiteId} siteName={selectedSite} sites={availableSites.map((site) => ({ id: site.id, name: site.name }))} />);
    }
    if (action === 'pending_nfc') return addAssistant('PENDING UNREGISTERED CHECKPOINTS - ' + selectedSite, <PendingUnregisteredCheckpoints siteId={selectedSiteId ?? 'all'} />);
    if (action === 'patrol_status') return showMenu(state.mode === 'management' ? 'management_patrol_status' : 'user_patrol_status');
    if (action === 'completed_patrols') return addAssistant('COMPLETED PATROLS - ' + selectedSite, <PatrolSessionSummary rows={periodRows('today').sessions} group='completed' site={selectedSite} />);
    if (action === 'incomplete_patrols') return addAssistant('INCOMPLETE PATROLS - ' + selectedSite, <PatrolSessionSummary rows={periodRows('today').sessions} group='incomplete' site={selectedSite} />);
    if (action === 'late_patrols') return addAssistant('LATE PATROLS - ' + selectedSite, <PatrolSessionSummary rows={periodRows('today').sessions} group='late' site={selectedSite} />);
    if (action === 'missed_patrols') return addAssistant('MISSED PATROLS - ' + selectedSite, <PatrolSessionSummary rows={periodRows('today').sessions} group='missed' site={selectedSite} />);
    if (action === 'late_sessions') return addAssistant('LATE SESSIONS - ' + selectedSite, <PatrolSessionDrilldown rows={periodRows('today').sessions} kind='late' />);
    if (action === 'missed_sessions') return addAssistant('MISSED SESSIONS - ' + selectedSite, <PatrolSessionDrilldown rows={periodRows('today').sessions} kind='missed' />);
    if (action === 'missed_checkpoints') return addAssistant('MISSED CHECKPOINTS TODAY - ' + selectedSite, <MissedCheckpointList rows={missedCheckpoints.data ?? []} loading={missedCheckpoints.isLoading} />);
    if (action === 'datalog_today') return addAssistant('DATALOG ' + period.label.toUpperCase() + ' - ' + selectedSite, <CurrentDatalogEntries rows={periodDataLogs} total={datalogCountValue} periodLabel={period.label} showDate={!viewingToday} deviceName={deviceLabel} />);
    if (action === 'view_companies') {
      if (!isPlatformOwner) return addAssistant('OWNER ACCESS REQUIRED', <p>Only MX Patrol platform owners can view all companies.</p>);
      return addAssistant('COMPANIES', <CompanyList rows={platformCompanies.data ?? []} loading={platformCompanies.isLoading} selectedId={selectedCompanyId} onSelect={(company) => { setSelectedCompanyId(company.id); setState((prev) => ({ ...prev, activeSiteId: null })); addAssistant('COMPANY CONTEXT UPDATED', <p>Now managing <b>{company.name}</b>. Choose <b>View Sites</b> or <b>Register Site</b> next.</p>); }} />);
    }
    if (action === 'view_sites') return addAssistant('SITES - ' + selectedCompanyName, <SitePicker sites={availableSites} selectedId={selectedSiteId} onSelect={(site) => { setState((prev) => ({ ...prev, activeSiteId: site.id })); addAssistant('ACTIVE SITE UPDATED', <p>Now viewing <b>{site.name}</b>. All results are scoped to this site.</p>); }} />);
    if (action === 'view_whatsapp_numbers') return addAssistant('WHATSAPP MANAGEMENT - ' + selectedSite, <WhatsAppAuthorizationPanel rows={whatsappAuthorizations.data ?? []} users={workflowContext.users} siteId={selectedSiteId} loading={whatsappAuthorizations.isLoading} onCreate={async (input) => {
      const result = await runManagementAction({ action: 'create_whatsapp_authorization', input: { ...input, site_id: selectedSiteId, created_via: 'web_command_center' } });
      return result.summary;
    }} onRevoke={async (authorizationId) => {
      const result = await runManagementAction({ action: 'revoke_whatsapp_authorization', input: { site_id: selectedSiteId, authorization_id: authorizationId } });
      return result.summary;
    }} />);
    if (action.startsWith('attendance_')) return addAssistant('AI FACIAL ATTENDANCE - ' + selectedSite, <AttendanceFoundationPanel action={action} site={selectedSite} siteId={selectedSiteId} companyId={activityCompanyId} />);
    if (action === 'routes' || action === 'schedules') return addAssistant(action === 'routes' ? 'PATROL ROUTES' : 'PATROL SCHEDULES', <ConfigList kind={action} siteId={selectedSiteId} />);
    if (action.startsWith('report:')) {
      const periodKey = action.slice(7) as keyof typeof PERIODS;
      if (PERIODS[periodKey]) return runReportPeriod(periodKey);
      if (action.startsWith('report:device_security:') && !isPlatformOwner) return addAssistant('OWNER ACCESS REQUIRED', <p>Only MX Patrol platform owners can access Device Security Reports.</p>);
      const reportType = reportTypeFromAction(action);
      if (!reportType) return addAssistant('REPORT UNAVAILABLE', <p>This report has been retired. Choose one of the six PDF reports from Reports.</p>);
      if (!activityCompanyId) return addAssistant('REPORT UNAVAILABLE', <p>No company is selected. Choose a company first, then request the report again.</p>);
      // The report covers the period chosen on the dashboard, never beyond the present moment.
      const reportRange = viewingToday ? undefined : { from: period.fromIso, to: new Date(Math.max(period.fromMs, Math.min(period.toMs, Date.now()))).toISOString(), label: period.label.replace(/\u2013/g, '-') };
      void loadBrowserReportInput({ companyId: activityCompanyId, siteId: selectedSiteId, type: reportType,
        companyName: selectedCompanyName, siteName: selectedSite, period: 'today', range: reportRange })
        .then(reportInput => addAssistant('REPORT GENERATED', <InlineReportPreview title={reportTitle(action)} input={reportInput} onBack={() => showMenu(mode === 'management' ? 'management_reports' : 'user_reports')} />))
        .catch(error => addAssistant('REPORT UNAVAILABLE', <p>{error instanceof Error ? error.message : 'Report generation failed.'}</p>));
      return;
    }
    if (action === 'saved_reports') return addAssistant('SAVED REPORTS - ' + selectedSite, <SavedReports jobs={siteReportJobs} loading={reportJobs.isLoading} />);
    if (action === 'generate_report') {
      setPendingConfirm({
        label: `Generate a daily patrol report for ${selectedSite}?`,
        run: async () => {
          const { data, error } = await supabase.functions.invoke('generate-report', {
            body: { report_type: 'daily', site_id: selectedSiteId, date_range: 'today' },
          });
          if (error) throw new Error(error.message);
          if ((data as any)?.error) throw new Error((data as any).error);
          await queryClient.invalidateQueries({ queryKey: ['report_jobs'] });
          await queryClient.invalidateQueries({ queryKey: ['ai_reports'] });
          addAssistant('REPORT GENERATED', <p>The patrol report for <b>{selectedSite}</b> is generated. Open <b>Saved Reports</b> to read it.</p>);
        },
      });
      return addAssistant('CONFIRM REPORT GENERATION', <p>This runs the MX Patrol report backend for <b>{selectedSite}</b>. Confirm below.</p>);
    }
    if (action === 'secure_devices') {
      if (!isPlatformOwner) {
        setInlinePanel(null);
        return addAssistant('OWNER ACCESS REQUIRED', <p>Only MX Patrol platform owners can access Secure Patrol Device Mode.</p>);
      }
      setInlinePanel(<LiveSecureDeviceManagementPanel selectedSite={selectedSite} siteId={selectedSiteId} />);
      return addAssistant('SECURE PATROL DEVICES', <p>Secure device controls are open below. Every command requires confirmation and is queued by the backend.</p>);
    }
    if (isWorkflowAction(action)) {
      if (!canManage) return addAssistant('MANAGEMENT ACCESS REQUIRED', <p>Your account ({role}) does not have permission for management actions.</p>);
      return showWorkflowReply(startWorkflow(action, workflowContext));
    }
    return showMenu(state.activeMenu);
  };

  const submit = (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text) return;
    if (!raw) setInput('');
    forceNextScrollRef.current = true;
    shouldAutoScrollRef.current = true;    addUser(text);
    const isBackCommand = /^back$/i.test(text);

    if (isBackCommand && workspaceReturnMenu && !workflow && !pendingConfirm) {
      return returnFromAssistantWorkspace(workspaceReturnMenu);
    }

    if (isBackCommand && workflow) {
      return addAssistant('WORKFLOW IN PROGRESS', <p>This form has unsaved information. Type <b>cancel</b> to discard it, or continue answering the current prompt.</p>);
    }

    if (pendingConfirm && /^(yes|confirm|y)$/i.test(text)) {
      const job = pendingConfirm;
      setPendingConfirm(null);
      void job.run().catch((error) => addAssistant('ACTION FAILED', <p>{error instanceof Error ? error.message : 'Unknown error'}</p>));
      return;
    }
    if (pendingConfirm && /^(no|cancel)$/i.test(text)) {
      setPendingConfirm(null);
      setWorkflow(null);
      setAutomaticAssistantLayout('compact');
      addAssistant('CANCELLED', <p>Nothing was changed. No partial record was created.</p>);
      return;
    }

    if (workflow) {
      return showWorkflowReply(advanceWorkflow(workflow, text, workflowContext));
    }


    if (/^(open |view |show )?(live )?map$/i.test(text) || /^(track|tracking) (device|guard|patrol)/i.test(text)) {
      setMapWorkspace('expanded');
      addAssistant('LIVE MAP EXPANDED', <p>The Live Map is expanded. Use the map header control or press Escape to return it to compact mode.</p>);
      return;
    }

    const result = resolveAssistantInput(state, text, { canManage, isPlatformOwner, canManageDemo });
    setState(result.state);    if (result.kind === 'menu') {
      if (result.state.mode !== state.mode) setInlinePanel(null);
      setWorkspaceReturnMenu(null);
      return showMenu(result.menuKey);
    }
    if (result.kind === 'denied') {
      return addAssistant('MANAGEMENT ACCESS REQUIRED', <p>Your account ({role}) does not have permission for management actions.</p>);
    }
    if (result.kind === 'unknown') {
      return addAssistant(menuNode(result.state.activeMenu).title, <div><p>I didn't understand that. Reply with a number from this menu.</p><MenuView site={selectedSite} node={menuNode(result.state.activeMenu)} isPlatformOwner={isPlatformOwner} canManageDemo={canManageDemo} /></div>);
    }
    return runAction(result.action);
  };

  const handleAssistantSubmit = (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    submit();
  };

  const handleAssistantKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    submit();
  };

  const switchMode = () => submit(mode === 'management' ? 'user' : 'management');
  const homeNode = menuNode(homeMenu(mode));
  const assistantExpanded = !bulkRegistrationOpen && assistantLayout === 'expanded';
  const mapExpanded = mapLayout === 'expanded';

  useEffect(() => {
    if (mapLayout !== 'expanded') return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMapWorkspace('compact');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mapLayout]);

  useEffect(() => {
    pulseMapResize();
  }, [mapLayout]);

  const nowMs = Date.now();
  const todayRows = periodRows('today');
  const todayPatrolRows = todayRows.sessions;
  // Everything below follows the selected period. Periods that are still running stop at the present moment.
  const selectedRows = viewingToday ? todayRows : rowsBetween(period.fromMs, Math.min(period.toMs, nowMs), periodPatrols.data ?? [], periodScans.data ?? []);
  const periodPatrolRows = selectedRows.sessions;
  const periodDataLogs = (dataLogSubmissions.data?.rows ?? []).filter((row) => withinPeriod(row.submitted_at, period));
  const periodPhotos = (incidentPhotoActivity.data ?? []).filter((row) => withinPeriod(row.captured_at ?? row.created_at, period) && isImageEvidencePath(row.storage_path));
  const periodRecordings = (recordingActivity.data ?? []).filter((row) => withinPeriod(row.captured_at ?? row.created_at, period));
  const periodDecisions = evidenceDecisions.data ?? [];
  // Unresolved items carry over from any date: the counters reset, the items stay until a controller acts.
  const carriedMedia = pendingMedia.data ?? [];
  const panelPhotos = withCarriedOver(periodPhotos, carriedMedia.filter((row) => !isAudioMedia(row) && (row.media_type ?? 'photo') === 'photo' && isImageEvidencePath(row.storage_path)) as IncidentPhotoActivity[]);
  const panelRecordings = withCarriedOver(periodRecordings, carriedMedia.filter(isAudioMedia).map(withRecordingName));
  const sosRows = (sosAlertRows.data ?? []).filter(alertInSite);
  const periodSosAlerts = sosRows.filter((row) => withinPeriod(row.created_at, period));
  const unresolvedSosAlerts = sosRows.filter((row) => sosLifecycleStatus(row) !== 'resolved');
  const panelSosAlerts = withCarriedOver(periodSosAlerts, unresolvedSosAlerts);
  const deviceLabel = (identifier?: string | null) => siteDevices.find((device) => device.device_identifier === identifier)?.device_name ?? identifier ?? null;
  const ackMap = new Map<ActivityType, string | null>();
  for (const row of activityAcknowledgements.data ?? []) {
    const current = ackMap.get(row.activity_type);
    const rowTime = row.acknowledged_at ? new Date(row.acknowledged_at).getTime() : 0;
    const currentTime = current ? new Date(current).getTime() : 0;
    if (!current || rowTime > currentTime) ackMap.set(row.activity_type, row.acknowledged_at);
  }
  const openIncidents = siteIncidents.filter((row) => !row.resolved);
  const operationPatrolRows = [...livePatrolRows, ...todayPatrolRows.filter((row) => !livePatrolRows.some((live) => live.id === row.id))];
  const onlineDevices = siteDevices.filter((device) => device.status === 'online').length;
  const activePatrolCount = livePatrolRows.length;
  const sosAlertCount = unresolvedSosAlerts.length;
  const openIncidentCount = openIncidents.length;
  const highPriorityIncidentCount = openIncidents.filter((row) => ['high', 'critical'].includes(String(row.severity))).length;
  const scanCountValue = scanCountToday.data ?? selectedRows.scans.length;
  const photoCountValue = periodPhotos.length;
  const datalogCountValue = dataLogSubmissions.data?.count ?? periodDataLogs.length;
  const recordingCountValue = periodRecordings.length;
  const activityLatest: Record<ActivityType, string | null> = {
    scans: latestIso(selectedRows.scans, (row) => row.scanned_at),
    photos: latestIso(panelPhotos, (row) => row.captured_at ?? row.created_at),
    datalog: latestIso(periodDataLogs, (row) => row.submitted_at),
    sos: latestIso(panelSosAlerts, (row) => row.created_at),
    recordings: latestIso(panelRecordings, (row) => row.captured_at ?? row.created_at),
  };
  // Photos and recordings stay flagged until a controller reviews or attaches each one; opening the panel is not a review.
  const pendingEvidence = { photos: pendingEvidenceCount(panelPhotos, periodDecisions), recordings: pendingEvidenceCount(panelRecordings, periodDecisions) };
  const activityUnseen = (activityType: ActivityType) => (activityType === 'photos' || activityType === 'recordings') && evidenceDecisions.isSuccess
    ? pendingEvidence[activityType] > 0
    : isNewerThanAck(activityLatest[activityType], ackMap.get(activityType));
  const patrolCounts = patrolStatusCounts(periodPatrolRows);
  const totalPatrols = Object.values(patrolCounts).reduce((total, value) => total + value, 0) || periodPatrolRows.length;
  const periodWord = period.key === 'custom' ? 'in range' : period.label.toLowerCase();
  const activityBuckets = Array.from({ length: 12 }, (_, index) => {
    const hour = index * 2;
    return {
      label: String(hour).padStart(2, '0'),
      patrols: todayRows.scans.filter((row) => new Date(row.scanned_at ?? 0).getHours() >= hour && new Date(row.scanned_at ?? 0).getHours() < hour + 2).length,
      alerts: todayRows.alerts.filter((row) => new Date(row.created_at ?? 0).getHours() >= hour && new Date(row.created_at ?? 0).getHours() < hour + 2).length,
    };
  });
  const topPatrols = (livePatrolRows.length ? livePatrolRows : todayPatrolRows).slice(0, 3);
  const recentIncidents = openIncidents.slice(0, 3);

  return (
    <MxPatrolVideoBackground shellClassName='mx-dashboard-video-shell' shadeClassName='mx-dashboard-shade'>
      <div className='dashboard-page mx-command-center min-h-screen overflow-x-hidden bg-transparent text-white'>
        <div className='mx-command-layout mx-auto flex min-h-screen w-full max-w-[118rem] flex-col gap-3 px-3 py-3 sm:px-4'>
          <header className='mx-command-topbar grid gap-3 lg:grid-cols-[18rem_minmax(0,1fr)_auto] lg:items-center'>
            <div className='mx-command-logo flex items-center justify-center'>
              <TTechMxPatrolLogo variant='header' priority className='w-52 max-w-full' />
            </div>
            <div className={'grid gap-2 md:grid-cols-2' + (isPlatformOwner ? ' xl:grid-cols-3' : '')}>
              {isPlatformOwner ? <label className='mx-command-control flex min-w-0 items-center gap-3 px-3 py-2 text-sm text-slate-300'>
                <Users className='h-4 w-4 shrink-0 text-emerald-300' />
                <span className='min-w-0 flex-1'>
                  <span className='block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500'>Company</span>
                  <select value={selectedCompanyId ?? ''} onChange={(event) => { setSelectedCompanyId(event.target.value || null); setState((prev) => ({ ...prev, activeSiteId: null })); }} className='w-full bg-transparent text-sm font-bold text-white outline-none'>
                    <option value='' className='bg-slate-950'>Choose company</option>
                    {(platformCompanies.data ?? []).map((company) => <option key={company.id} value={company.id} className='bg-slate-950'>{company.name}</option>)}
                  </select>
                </span>
                <ChevronDown className='h-4 w-4 text-slate-500' />
              </label> : null}
              <label className='mx-command-control flex min-w-0 items-center gap-3 px-3 py-2 text-sm text-slate-300'>
                <MapPin className='h-4 w-4 shrink-0 text-cyan-300' />
                <span className='min-w-0 flex-1'>
                  <span className='block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500'>Active Site</span>
                  <select value={allSitesSelected ? 'all' : selectedSiteId ?? ''} disabled={isPlatformOwner && !selectedCompanyId} onChange={(event) => setState((prev) => ({ ...prev, activeSiteId: event.target.value || null }))} className='w-full bg-transparent text-sm font-bold text-white outline-none disabled:text-slate-500'>
                    <option value='' className='bg-slate-950'>{isPlatformOwner && !selectedCompanyId ? 'Choose company first' : availableSites.length ? 'Choose site' : 'No sites'}</option>
                    {availableSites.length ? <option value='all' className='bg-slate-950'>All Sites</option> : null}
                    {availableSites.map((site) => <option key={site.id} value={site.id} className='bg-slate-950'>{site.name}</option>)}
                  </select>
                </span>
                <ChevronDown className='h-4 w-4 text-slate-500' />
              </label>
              <label className='mx-command-control flex min-w-0 items-center gap-3 px-3 py-2 text-sm text-slate-300'>
                <CalendarDays className='h-4 w-4 shrink-0 text-cyan-300' />
                <span className='min-w-0 flex-1'>
                  <span className='block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500'>Period · Botswana time</span>
                  <select aria-label='Dashboard period' value={customOpen || period.key === 'custom' ? 'custom' : period.key} onChange={(event) => choosePeriod(event.target.value)} className='w-full bg-transparent text-sm font-bold text-white outline-none'>
                    {DASHBOARD_PERIOD_OPTIONS.map((option) => <option key={option.key} value={option.key} className='bg-slate-950'>{option.label}</option>)}
                  </select>
                </span>
                <ChevronDown className='h-4 w-4 text-slate-500' />
              </label>
              {customOpen || period.key === 'custom' ? <form className='mx-command-control flex min-w-0 flex-wrap items-end gap-2 px-3 py-2 text-sm text-slate-300 md:col-span-full' onSubmit={(event) => { event.preventDefault(); applyCustomPeriod(); }}>
                <label className='min-w-0 flex-1 basis-40'>
                  <span className='block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500'>From</span>
                  <input type='datetime-local' aria-label='Custom range from' value={customOpen ? customDraft.from : periodFromParam ?? ''} onFocus={() => { if (!customOpen) { setCustomDraft({ from: periodFromParam ?? '', to: periodToParam ?? '' }); setCustomOpen(true); } }} onChange={(event) => setCustomDraft((draft) => ({ ...draft, from: event.target.value }))} className='w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-sm text-white outline-none [color-scheme:dark] focus:border-cyan-400/50' />
                </label>
                <label className='min-w-0 flex-1 basis-40'>
                  <span className='block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500'>To</span>
                  <input type='datetime-local' aria-label='Custom range to' value={customOpen ? customDraft.to : periodToParam ?? ''} onFocus={() => { if (!customOpen) { setCustomDraft({ from: periodFromParam ?? '', to: periodToParam ?? '' }); setCustomOpen(true); } }} onChange={(event) => setCustomDraft((draft) => ({ ...draft, to: event.target.value }))} className='w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-sm text-white outline-none [color-scheme:dark] focus:border-cyan-400/50' />
                </label>
                <button type='submit' disabled={!customOpen || !customDraftValid} className='rounded-md border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-sm font-bold text-cyan-100 disabled:cursor-not-allowed disabled:opacity-40'>Apply</button>
                {customOpen && !customDraftValid ? <p role='alert' className='basis-full text-xs text-amber-200'>Choose a start that is not later than the end.</p> : null}
              </form> : null}
            </div>
            <div className='mx-command-status flex items-center justify-end gap-3 text-xs text-slate-300'>
              <span className='h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.85)]' />
              <span className='font-bold uppercase tracking-[0.14em] text-emerald-300'>Online</span>
              <span className='font-mono text-slate-400'>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
          </header>
          {!bulkRegistrationOpen && <nav className="mx-mobile-dashboard-nav" aria-label="Dashboard view"><button type="button" aria-pressed={mobileDashboardView === "assistant"} onClick={() => { setMobileDashboardView("assistant"); setMapPanelLayout("compact"); }}>AI Assistant</button><button type="button" aria-pressed={mobileDashboardView === "operations"} onClick={() => { setMobileDashboardView("operations"); setMapResizeSignal((current) => current + 1); }}>Live Operations &amp; Map</button></nav>}

          <main data-mobile-view={bulkRegistrationOpen ? "bulk" : mobileDashboardView} className={'mx-command-zones grid min-h-0 flex-1 gap-4 ' + (bulkRegistrationOpen ? 'mx-command-zones--bulk' : 'xl:grid-cols-[minmax(22rem,27rem)_minmax(22rem,1fr)_minmax(20rem,25rem)]')}>
            <section className={(assistantExpanded ? 'mx-ai-assistant-expanded ' : '') + 'mx-ai-assistant mx-command-left flex h-[calc(100vh-7.5rem)] min-h-0 flex-col overflow-hidden'} data-layout={assistantLayout}>
              <div className='shrink-0 border-b border-white/10 px-4 py-3'>
                <div className='flex items-start justify-between gap-3'>
                  <div>
                    <h2 className='flex items-center gap-2 text-xs font-black uppercase tracking-[0.14em] text-slate-100'><Bot className='h-4 w-4 text-cyan-300' /> Web AI Assistant</h2>
                    <p className='mt-1 text-[11px] font-black uppercase tracking-[0.14em] text-emerald-300'>MX Patrol</p>
                    <p className='text-xs text-slate-400'>Viewing: {selectedSite}</p>
                  </div>
                  <div className='flex shrink-0 items-center gap-2'>
                    <span className='rounded-full border border-cyan-400/20 px-2 py-1 text-[11px] font-bold text-cyan-200'>{mode === 'management' ? 'Management' : 'User'}</span>
                    {!bulkRegistrationOpen && <button type='button' onClick={toggleAssistantLayout} className='mx-ai-layout-toggle' aria-label={assistantExpanded ? 'Collapse Web AI Assistant' : 'Expand Web AI Assistant'} title={assistantExpanded ? 'Collapse assistant' : 'Expand assistant'}>{assistantExpanded ? <Minimize2 className='h-3.5 w-3.5' /> : <Maximize2 className='h-3.5 w-3.5' />}</button>}
                  </div>
                </div>
              </div>
              <div className='flex min-h-0 flex-1 flex-col overflow-hidden'>
                <form className='mx-ai-composer relative z-20 shrink-0 border-b border-white/10 p-3 pointer-events-auto' onSubmit={handleAssistantSubmit}>
                  <div className='flex items-center gap-3'>
                    <input type='text' autoComplete='off' value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={handleAssistantKeyDown} className='mx-ai-input relative z-20 h-11 min-w-0 flex-1 rounded-full border px-4 text-sm outline-none placeholder:text-slate-600 focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/20' placeholder={mode === 'management' ? 'Type a number or management command...' : 'Type a number or ask MX Patrol...'} />
                    <button type='submit' className='relative z-20 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_0_24px_rgba(16,185,129,0.35)]' aria-label='Send'><Send className='h-5 w-5' /></button>
                  </div>
                  <p className='mt-2 text-center text-[10px] text-slate-500'>Reply with the number shown. Type back, menu or cancel.</p>
                </form>
                <div ref={conversationRef} onScroll={handleConversationScroll} className='mx-ai-body min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3'>
                  <AssistantBubble title={homeNode.title}><MenuView site={selectedSite} node={homeNode} isPlatformOwner={isPlatformOwner} canManageDemo={canManageDemo} /></AssistantBubble>
                  <div className='grid gap-2 sm:grid-cols-2'>
                    {mode === 'management' || canManage ? <Shortcut onClick={switchMode} icon={mode === 'management' ? Bot : Lock} label={mode === 'management' ? 'User Assistant' : 'Management'} /> : null}
                    <Shortcut onClick={() => submit('checkpoint scan report')} icon={ScanLine} label='Checkpoint Report' />
                    <Shortcut onClick={() => submit('patrol report')} icon={FileText} label='Patrol Report' />
                    <Shortcut onClick={() => { setInlinePanel(null); submit('menu'); }} icon={X} label='Close Panel' />
                  </div>
                  {messages.map((message) => message.from === 'user' ? <UserBubble key={message.id}>{message.body}</UserBubble> : <AssistantBubble key={message.id} title={message.activityType ? activityTitle(message.activityType, period.label) + ' - ' + selectedSite : message.title ?? 'MX PATROL'}>{message.activityType ? <ActivityDrilldown type={message.activityType} site={selectedSite} companyId={activityCompanyId} devices={siteDevices} scans={selectedRows.scans} photos={panelPhotos} dataLogs={periodDataLogs} dataLogTotal={datalogCountValue} sosAlerts={panelSosAlerts} recordings={panelRecordings} decisions={periodDecisions} incidents={openIncidents} canReview={canManage} periodLabel={period.label} showDate={!viewingToday} /> : message.menuKey ? <MenuView site={selectedSite} node={menuNode(message.menuKey)} isPlatformOwner={isPlatformOwner} canManageDemo={canManageDemo} /> : message.body}</AssistantBubble>)}
                  {pendingConfirm ? <div className='rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-sm text-amber-100'><p className='font-bold'>{pendingConfirm.label}</p><div className='mt-2 flex gap-2'><button type='button' onClick={() => submit('confirm')} className='rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 font-semibold text-emerald-200'>Confirm</button><button type='button' onClick={() => submit('cancel')} className='rounded-lg border border-white/10 px-3 py-2 font-semibold text-slate-300'>Cancel</button></div></div> : null}
                  {inlinePanel ? <div className='rounded-xl border border-emerald-400/20'>{inlinePanel}</div> : null}
                  <div ref={messagesEndRef} aria-hidden='true' />
                </div>
              </div>
            </section>

            {bulkRegistrationVisited && <section className='mx-bulk-workspace' aria-label='Bulk Registration workspace' style={bulkRegistrationOpen ? undefined : { display: 'none' }}>
              <div className='mx-bulk-workspace-toolbar'>
                <span>Management workspace</span>
                <button type='button' onClick={() => navigate('/assistant')}><ArrowLeft className='h-4 w-4' aria-hidden='true' /> Back to Assistant</button>
              </div>
              <div className='mx-bulk-workspace-body'>
                <Suspense fallback={<p className='p-4 text-sm text-slate-200'>Loading registration...</p>}><BulkRegistration /></Suspense>
              </div>
            </section>}

            {!bulkRegistrationOpen && <><section className='mx-command-center-stage hidden h-[calc(100vh-7.5rem)] min-h-0 xl:block' aria-label='MX Patrol background video focus' />

            <aside className='mx-command-right h-[calc(100vh-7.5rem)] min-h-0 overflow-y-auto px-1 py-1'>
              <section className='mx-ops-rail space-y-5'>
                <div>
                  <p className='mx-rail-heading'>Operations</p>
                  <div className='mx-ops-grid mt-3 grid grid-cols-2 gap-2'>
                    <CommandMetric icon={Users} label='Live Patrols' value={activePatrolCount} detail={`${totalPatrols} ${periodWord}`} tone='emerald' />
                    <CommandMetric icon={Smartphone} label='Devices Online' value={onlineDevices} detail={`${siteDevices.length} reporting`} tone='cyan' />
                    <CommandMetric icon={ShieldAlert} label='SOS Alerts' value={periodSosAlerts.length} detail={sosAlertCount ? `${sosAlertCount} unresolved` : 'All clear'} tone='rose' active={activityUnseen('sos')} onClick={() => openActivityMetric('sos')} />
                    <CommandMetric icon={Shield} label='Open Incidents' value={openIncidentCount} detail={`${highPriorityIncidentCount} high priority`} tone='amber' />
                  </div>
                </div>

                <div>
                  <p className='mx-rail-heading'>{viewingToday ? "Today's Activity" : 'Activity · ' + period.label}</p>
                  <div className='mx-activity-grid mt-3 grid grid-cols-4 gap-2'>
                    <ActivityRailRow label='Scans' value={scanCountValue} active={activityUnseen('scans')} onClick={() => openActivityMetric('scans')} />
                    <ActivityRailRow label='Photos' value={photoCountValue} active={activityUnseen('photos')} onClick={() => openActivityMetric('photos')} />
                    <ActivityRailRow label='Datalog' value={datalogCountValue} active={activityUnseen('datalog')} onClick={() => openActivityMetric('datalog')} />
                    <ActivityRailRow label='Recordings' value={recordingCountValue} active={activityUnseen('recordings')} onClick={() => openActivityMetric('recordings')} />
                  </div>
                </div>

                <PatrolPerformancePanel
                  rows={viewingToday ? patrols.data ?? [] : periodPatrols.data ?? []}
                  loading={viewingToday ? patrols.isLoading : periodPatrols.isLoading}
                  period={period}
                  onOpen={(bucket, rows) => addAssistant(PATROL_PERFORMANCE_TITLES[bucket] + ' ' + period.label.toUpperCase() + ' - ' + selectedSite, <PatrolPerformanceList rows={rows} bucket={bucket} periodLabel={period.label} />)}
                />

                <div className={(mapExpanded ? 'mx-live-map-panel-expanded ' : '') + 'mx-live-map-panel'} data-layout={mapLayout}>
                  <div className='mx-live-map-header flex items-center justify-between gap-3'>
                    <p className='mx-rail-heading'>Live Map</p>
                    <button type='button' onClick={toggleMapLayout} className='mx-ai-layout-toggle' aria-label={mapExpanded ? 'Collapse Live Map' : 'Expand Live Map'} title={mapExpanded ? 'Collapse map' : 'Expand map'}>{mapExpanded ? <Minimize2 className='h-3.5 w-3.5' /> : <Maximize2 className='h-3.5 w-3.5' />}</button>
                  </div>
                  <div className='mx-compact-live-map mx-live-map-frame mt-3'>
                    <Suspense fallback={<div className='flex h-full items-center justify-center text-xs text-slate-500'>Loading live map...</div>}>
                      <LiveMap operationsMode showCheckpoints showDevices showRoutes showScans showSos resizeSignal={mapResizeSignal} companyId={activityCompanyId} siteId={selectedSiteId} unlocatedDevices={siteDevices.filter((device: any) => device.current_gps_lat == null || device.current_gps_lng == null).map((device: any) => device.device_name || device.device_identifier)} />
                    </Suspense>
                  </div>
                </div>

                <VoiceMessagesPanel recordings={periodRecordings} companyId={activityCompanyId} siteName={(id) => availableSites.find((site) => site.id === id)?.name ?? selectedSite} selectedSite={selectedSite} siteId={selectedSiteId} devices={siteDevices} canSend={canManage || isPlatformOwner} onOpenAll={() => openActivityMetric('recordings')} />

                <div>
                  <p className='mx-rail-heading'>Current Patrols</p>
                  <div className='mt-3 space-y-2'>
                    <ActivePatrolRows rows={topPatrols} />
                  </div>
                </div>

                {sosAlertCount ? <div>
                  <p className='mx-rail-heading text-rose-200'>SOS</p>
                  <div className='mt-3'>
                    <SosResolutionPanel alerts={withCarriedOver(siteAlerts, unresolvedSosAlerts)} siteName={selectedSite} canManage={canManage} resolvingId={resolvingSosId} acknowledgedIds={acknowledgedSosIds} soundPrompt={sosSoundPrompt} onAcknowledge={handleAcknowledgeSos} onEnableSound={handleEnableSosSound} onResolve={handleResolveSos} />
                  </div>
                </div> : null}
              </section>
            </aside></>}
          </main>
        </div>
      </div>
    </MxPatrolVideoBackground>
  );
}
type Tone = 'emerald' | 'cyan' | 'rose' | 'amber' | 'blue';

const toneClasses: Record<Tone, { border: string; text: string; bg: string; glow: string }> = {
  emerald: { border: 'border-emerald-400/25', text: 'text-emerald-300', bg: 'bg-emerald-400/10', glow: 'shadow-[0_0_28px_rgba(16,185,129,0.16)]' },
  cyan: { border: 'border-cyan-400/25', text: 'text-cyan-300', bg: 'bg-cyan-400/10', glow: 'shadow-[0_0_28px_rgba(34,211,238,0.14)]' },
  rose: { border: 'border-rose-500/30', text: 'text-rose-300', bg: 'bg-rose-500/10', glow: 'shadow-[0_0_28px_rgba(244,63,94,0.14)]' },
  amber: { border: 'border-amber-400/25', text: 'text-amber-300', bg: 'bg-amber-400/10', glow: 'shadow-[0_0_28px_rgba(245,158,11,0.14)]' },
  blue: { border: 'border-blue-400/25', text: 'text-blue-300', bg: 'bg-blue-400/10', glow: 'shadow-[0_0_28px_rgba(96,165,250,0.14)]' },
};

function CommandMetric({ icon: Icon, label, value, detail, tone, active = false, onClick }: { icon: typeof Bot; label: string; value: number; detail: string; tone: Tone; active?: boolean; onClick?: () => void }) {
  const classes = toneClasses[tone];
  const content = (
    <div className='mx-command-metric flex items-center justify-between gap-3'>
      <div className='flex min-w-0 items-center gap-3'>
        <Icon className={'h-4 w-4 shrink-0 ' + (active ? 'text-rose-300' : classes.text)} />
        <div className='min-w-0'>
          <p className='truncate text-xs font-bold uppercase tracking-[0.12em] text-slate-300'>{label}</p>
          <p className='truncate text-[11px] text-slate-500'>{active ? 'New activity' : detail}</p>
        </div>
      </div>
      <span className={(active ? 'text-rose-300' : 'text-white') + ' font-mono text-2xl font-black leading-none'}>{value}</span>
    </div>
  );
  return onClick ? <button type='button' onClick={onClick} className='block w-full text-left'>{content}</button> : content;
}

function ActivityRailRow({ label, value, active = false, onClick }: { label: string; value: number; active?: boolean; onClick?: () => void }) {
  const content = <div className='mx-activity-rail-row flex items-center justify-between gap-3'><span>{label}</span><span className={active ? 'text-rose-300' : 'text-cyan-100'}>{value}</span></div>;
  return onClick ? <button type='button' onClick={onClick} className='block w-full text-left'>{content}</button> : content;
}
function formatVoiceDurationSeconds(seconds: number | null | undefined) {
  const safeSeconds = Math.max(0, Math.round(Number(seconds ?? 0) || 0));
  return `${String(Math.floor(safeSeconds / 60)).padStart(2, '0')}:${String(safeSeconds % 60).padStart(2, '0')}`;
}

function VoiceMessagesPanel({ recordings, companyId, siteName, selectedSite, siteId, devices, canSend, onOpenAll }: { recordings: RecordingActivity[]; companyId: string | null; siteName: (id?: string | null) => string; selectedSite: string; siteId: string | null; devices: DashboardDevice[]; canSend: boolean; onOpenAll: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const stopCurrent = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPlaying(false);
    setProgress(0);
  };

  const playRecording = async (recording: RecordingActivity) => {
    if (!recording.storage_path) {
      setErrorId(recording.id);
      return;
    }

    if (activeId === recording.id && audioRef.current && playing) {
      audioRef.current.pause();
      setPlaying(false);
      return;
    }

    if (activeId === recording.id && audioRef.current && !playing) {
      await audioRef.current.play();
      setPlaying(true);
      return;
    }

    stopCurrent();
    setActiveId(recording.id);
    setLoadingId(recording.id);
    setErrorId(null);

    const { data, error } = await supabase.storage.from('incident-reports').createSignedUrl(recording.storage_path, 60 * 10);
    if (error || !data?.signedUrl) {
      setLoadingId(null);
      setErrorId(recording.id);
      return;
    }

    const audio = new Audio(data.signedUrl);
    audioRef.current = audio;
    setAudioUrl(data.signedUrl);
    audio.ontimeupdate = () => setProgress(audio.duration ? Math.min(100, (audio.currentTime / audio.duration) * 100) : 0);
    audio.onended = () => {
      setPlaying(false);
      setProgress(100);
    };
    audio.onerror = () => {
      setPlaying(false);
      setErrorId(recording.id);
    };

    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setErrorId(recording.id);
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className='mx-voice-panel'>
      <div className='flex items-center justify-between gap-3'>
        <div>
          <p className='mx-rail-heading'>Voice Messages</p>
          <p className='mt-1 text-[10px] uppercase tracking-[0.12em] text-slate-500'>Received Recordings</p>
        </div>
        <div className='flex shrink-0 items-center gap-2'>
          <button type='button' onClick={onOpenAll} className='text-[10px] font-bold uppercase tracking-[0.1em] text-cyan-300 hover:text-cyan-100'>View All</button>
          {canSend ? <button type='button' onClick={() => setExpanded((value) => !value)} className='mx-record-voice-button'><Mic className='h-3.5 w-3.5' /> {expanded ? 'Close' : 'Record Voice'}</button> : null}
        </div>
      </div>

      <div className='mt-3 space-y-2 text-xs text-slate-300'>
        {recordings.slice(0, 4).map((row) => {
          const isActive = activeId === row.id;
          const isLoading = loadingId === row.id;
          const isError = errorId === row.id;
          return <button key={row.id} type='button' onClick={() => void playRecording(row)} className='mx-voice-row w-full text-left'>
            <span className='flex min-w-0 flex-1 items-center gap-2'>
              <span className='mx-voice-play-icon'>{isLoading ? <Loader2 className='h-3.5 w-3.5 animate-spin' /> : isActive && playing ? <Pause className='h-3.5 w-3.5' /> : <Play className='h-3.5 w-3.5' />}</span>
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-slate-100'>{row.filename ?? row.storage_path?.split('/').pop() ?? 'Guard recording'}</span>
                <span className='block truncate text-[10px] text-slate-500'>{row.device_identifier ?? 'RG360 device'} - {assistantTime(row.captured_at ?? row.created_at) ?? '--:--'}</span>
                {isActive ? <span className='mt-1 block h-1 overflow-hidden rounded-full bg-white/10'><span className='block h-full rounded-full bg-cyan-300' style={{ width: `${progress}%` }} /></span> : null}
                {isError ? <span className='mt-1 block text-[10px] text-rose-300'>Playback unavailable</span> : null}
              </span>
            </span>
            <span className='font-mono text-[11px] text-slate-400'>{formatVoiceDurationSeconds(row.duration_seconds)}</span>
          </button>;
        })}
        {!recordings.length ? <p className='rounded-lg border border-white/5 bg-black/20 px-3 py-2 text-slate-500'>No voice recordings in this period.</p> : null}
      </div>

      <GuardVoiceAutoPlayer companyId={companyId} siteId={siteId} siteName={siteName} />
      {expanded ? <div className='mx-voice-composer mt-3'><ControlRoomVoiceMessagePanel siteId={siteId} selectedSite={selectedSite} devices={devices} /></div> : null}
      {audioUrl ? <audio className='sr-only' src={audioUrl} aria-hidden='true' /> : null}
    </div>
  );
}
function DashboardPanel({ title, icon: Icon, action, children, className = '', bodyClassName = '' }: { title: string; icon: typeof Bot; action?: string; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={`mx-dashboard-panel flex flex-col rounded-lg border border-cyan-400/15 ${className}`}>
      <div className='flex min-h-12 items-center justify-between border-b border-white/10 px-4 py-3'>
        <h2 className='flex min-w-0 items-center gap-2 text-sm font-black uppercase tracking-[0.08em] text-slate-100'><Icon className='h-4 w-4 shrink-0 text-cyan-300' /><span className='truncate'>{title}</span></h2>
        {action ? <span className='shrink-0 rounded-md border border-white/10 px-2 py-1 text-xs text-slate-400'>{action}</span> : null}
      </div>
      <div className={`flex-1 p-4 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

function KpiCard({ title, value, total, note, icon: Icon, tone, unseen = false, onClick }: { title: string; value: number; total?: number; note: string; icon: typeof Bot; tone: Tone; unseen?: boolean; onClick?: () => void }) {
  const classes = toneClasses[tone];
  const labelClass = 'text-sm font-black uppercase tracking-[0.08em] ' + (unseen ? 'text-rose-300' : classes.text);
  const valueClass = (unseen ? 'text-rose-300 drop-shadow-[0_0_12px_rgba(244,63,94,0.55)]' : 'text-white') + ' text-4xl font-black leading-none';
  const iconWrapClass = 'flex h-14 w-14 shrink-0 items-center justify-center rounded-full border ' + (unseen ? 'border-rose-400/45 bg-rose-500/15' : classes.border + ' ' + classes.bg);
  const iconClass = 'h-7 w-7 ' + (unseen ? 'text-rose-300' : classes.text);
  const cardClass = 'mx-kpi-card h-full rounded-lg border ' + (unseen ? 'border-rose-400/45 bg-rose-950/25 shadow-[0_0_30px_rgba(244,63,94,0.18)]' : classes.border + ' bg-slate-950/75 ' + classes.glow) + ' p-5 text-left';
  const content = (
    <div className='flex items-start justify-between gap-4'>
      <div className='min-w-0'>
        <p className={labelClass}>{title}</p>
        <p className='mt-3 flex items-end gap-2 font-mono'><span className={valueClass}>{value}</span>{total ? <span className='pb-1 text-lg font-bold text-slate-400'>/ {total}</span> : null}</p>
        <p className='mt-2 text-xs text-slate-400'>{unseen ? 'New activity - click to view' : note}</p>
      </div>
      <span className={iconWrapClass}><Icon className={iconClass} /></span>
    </div>
  );
  if (onClick) return <button type='button' onClick={onClick} className={cardClass + ' w-full transition hover:-translate-y-0.5 hover:border-rose-300/60 focus:outline-none focus:ring-2 focus:ring-rose-300/25'}>{content}</button>;
  return <article className={cardClass}>{content}</article>;
}

function PatrolStatusDonut({ counts, total }: { counts: Record<PatrolStatusGroup, number>; total: number }) {
  const safeTotal = Math.max(total, 1);
  const completed = Math.round((counts.completed / safeTotal) * 100);
  const incomplete = Math.round((counts.incomplete / safeTotal) * 100);
  const late = Math.round((counts.late / safeTotal) * 100);
  const missed = Math.max(0, 100 - completed - incomplete - late);
  const gradient = `conic-gradient(#22c55e 0 ${completed}%, #60a5fa ${completed}% ${completed + incomplete}%, #fbbf24 ${completed + incomplete}% ${completed + incomplete + late}%, #ef4444 ${completed + incomplete + late}% 100%)`;
  const rows: Array<[PatrolStatusGroup, string, string, number]> = [
    ['completed', 'Completed', 'bg-emerald-400', completed],
    ['incomplete', 'Incomplete', 'bg-blue-400', incomplete],
    ['late', 'Late / Delayed', 'bg-amber-400', late],
    ['missed', 'Missed', 'bg-rose-400', missed],
  ];
  return (
    <div className='grid gap-5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:items-center xl:grid-cols-1 2xl:grid-cols-[9rem_minmax(0,1fr)]'>
      <div className='relative mx-auto h-36 w-36 rounded-full p-4' style={{ background: gradient }}>
        <div className='flex h-full w-full flex-col items-center justify-center rounded-full bg-slate-950 text-center'>
          <span className='font-mono text-3xl font-black text-white'>{total}</span>
          <span className='text-xs text-slate-400'>Total Patrols</span>
        </div>
      </div>
      <div className='space-y-3'>
        {rows.map(([key, label, color, percent]) => (
          <div key={key} className='grid grid-cols-[1fr_auto_auto] items-center gap-3 text-sm'>
            <span className='flex min-w-0 items-center gap-2 text-slate-200'><span className={`h-2.5 w-2.5 rounded-full ${color}`} />{label}</span>
            <span className='font-mono font-bold text-white'>{counts[key]}</span>
            <span className='w-9 text-right font-mono text-slate-500'>{percent}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function alertField(message: string | null | undefined, label: string) {
  if (!message) return null;
  const parts = message.split('|').map((part) => part.trim());
  const lower = label.toLowerCase();
  const match = parts.find((part) => part.toLowerCase().startsWith(lower + ':') || part.toLowerCase().startsWith(lower + '='));
  if (!match) return null;
  const index = match.includes('=') ? match.indexOf('=') : match.indexOf(':');
  return match.slice(index + 1).trim() || null;
}

function SosResolutionPanel({ alerts, siteName, canManage, resolvingId, acknowledgedIds, soundPrompt, onAcknowledge, onEnableSound, onResolve }: { alerts: DashboardAlert[]; siteName: string; canManage: boolean; resolvingId: string | null; acknowledgedIds: Set<string>; soundPrompt: boolean; onAcknowledge: (alert: DashboardAlert) => void; onEnableSound: () => void; onResolve: (alert: DashboardAlert) => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const rows = alerts.filter((alert) => alert.type === 'panic_button').sort((a, b) => Number(Boolean(a.is_read)) - Number(Boolean(b.is_read)) || new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime());
  if (!rows.length) return <p className='text-sm text-slate-400'>No SOS alerts for this site.</p>;
  return <div className='space-y-3'>
    {soundPrompt ? <button type='button' onClick={onEnableSound} className='w-full rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm font-black text-amber-100'>Enable SOS Sound</button> : null}
    {error ? <p className='rounded-md border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-100'>{error}</p> : null}
    <div className='h-[15rem] space-y-2 overflow-y-auto overscroll-contain pr-1 snap-y snap-mandatory' aria-label={siteName + ' SOS alerts'}>
    {rows.map((alert) => {
      const active = !alert.is_read;
      const acknowledged = acknowledgedIds.has(alert.id);
      const busy = resolvingId === alert.id;
      const device = alertField(alert.message, 'Device') ?? alertField(alert.message, 'Device ID') ?? 'Patrol device';
      const site = alertField(alert.message, 'Site') ?? siteName;
      return <div key={alert.id} className={(active ? acknowledged ? 'border-amber-400/35 bg-amber-500/10' : 'border-rose-400/45 bg-rose-500/15 shadow-[0_0_24px_rgba(244,63,94,0.18)]' : 'border-white/10 bg-slate-950/70') + ' min-h-[15rem] snap-start rounded-md border p-3'}>
        <div className='flex items-start justify-between gap-3'>
          <div className='min-w-0'>
            <p className={(active ? 'text-rose-100' : 'text-slate-200') + ' truncate text-sm font-black'}>{alert.title ?? 'SOS Alert'}</p>
            <div className='mt-2 grid gap-1 text-xs text-slate-300'>
              <span>Device: <b className='text-white'>{device}</b></span>
              <span>Site: <b className='text-white'>{site}</b></span>
              <span>Triggered: <b className='font-mono text-white'>{assistantDate(alert.created_at) ?? '--'} {assistantTime(alert.created_at) ?? '--:--'}</b></span>
              <span>Status: <b className={active ? acknowledged ? 'text-amber-200' : 'text-rose-200' : 'text-emerald-200'}>{active ? acknowledged ? 'Acknowledged - active' : 'New active SOS' : 'Resolved'}</b></span>
            </div>
            <p className='mt-2 line-clamp-2 text-xs text-slate-500'>{alert.message ?? 'Panic button activated'}</p>
            {alert.is_read ? <p className='mt-2 font-mono text-xs text-emerald-300'>Resolved: {assistantDate(alert.resolved_at) ?? 'saved'} {assistantTime(alert.resolved_at) ?? ''}{alert.resolved_source ? ' - ' + alert.resolved_source : ''}</p> : null}
          </div>
          <span className={(active ? acknowledged ? 'border-amber-400/35 text-amber-200' : 'border-rose-400/45 text-rose-100' : 'border-emerald-400/30 text-emerald-200') + ' shrink-0 rounded-md border px-2 py-1 text-xs font-bold'}>{active ? acknowledged ? 'Active' : 'New' : 'Resolved'}</span>
        </div>
        {active ? <div className='mt-3 grid gap-2 sm:grid-cols-2'>
          <button type='button' onClick={() => onAcknowledge(alert)} className='rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm font-black text-amber-100'>
            {acknowledged ? 'Acknowledged' : 'Acknowledge'}
          </button>
          {canManage ? <button type='button' disabled={busy} onClick={async () => { setError(null); try { await onResolve(alert); } catch (err) { setError(err instanceof Error ? err.message : 'SOS alert could not be resolved.'); } }} className='rounded-md border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm font-black text-emerald-100 disabled:cursor-not-allowed disabled:opacity-45'>
            {busy ? 'Resolving...' : 'Resolve SOS'}
          </button> : <span className='rounded-md border border-white/10 px-3 py-2 text-center text-xs font-bold text-slate-400'>Management access required</span>}
        </div> : null}
      </div>;
    })}
    </div>
  </div>;
}

function DeviceFeedbackRows({ devices, scans, alerts }: { devices: DashboardDevice[]; scans: DashboardScan[]; alerts: DashboardAlert[] }) {
  const rows = [
    ...alerts.filter((alert) => alert.type === 'panic_button').slice(0, 2).map((alert) => ({ id: alert.id, title: alert.title ?? 'SOS Alert', detail: alert.message ?? 'Panic button activated', time: assistantTime(alert.created_at), tone: 'rose' as Tone, icon: ShieldAlert })),
    ...devices.filter((device) => device.status === 'offline').slice(0, 3).map((device) => ({ id: device.id, title: device.device_name ?? device.device_identifier ?? 'Offline device', detail: 'Device offline', time: assistantTime(device.last_seen_at), tone: 'amber' as Tone, icon: AlertTriangle })),
    ...scans.slice(0, 4).map((scan) => ({ id: scan.id, title: scan.checkpoints?.name ?? scan.device_identifier ?? 'Checkpoint scan', detail: scan.guards?.full_name ?? formatStatusText(scan.tag_status ?? 'Scan received'), time: assistantTime(scan.scanned_at), tone: 'emerald' as Tone, icon: CheckCircle2 })),
  ].slice(0, 5);
  if (!rows.length) return <p className='text-sm text-slate-400'>No device feedback yet.</p>;
  return <div className='space-y-3'>{rows.map((row) => <FeedbackRow key={row.id} row={row} />)}</div>;
}

function FeedbackRow({ row }: { row: { title: string; detail: string; time: string | null; tone: Tone; icon: typeof Bot } }) {
  const classes = toneClasses[row.tone];
  const Icon = row.icon;
  return (
    <div className='grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/10 pb-3 last:border-b-0 last:pb-0'>
      <span className={`flex h-8 w-8 items-center justify-center rounded-md border ${classes.border} ${classes.bg}`}><Icon className={`h-4 w-4 ${classes.text}`} /></span>
      <span className='min-w-0'><span className={`block truncate text-sm font-bold ${classes.text}`}>{row.title}</span><span className='block truncate text-xs text-slate-400'>{row.detail}</span></span>
      <span className='font-mono text-xs text-slate-500'>{row.time ?? '--:--'}</span>
    </div>
  );
}

function SiteActivityTodayMatrix({ site, counts, unseen, onOpen }: { site: string; counts: Record<ActivityType, number>; unseen: Record<ActivityType, boolean>; onOpen: (type: ActivityType) => void }) {
  const columns: Array<[ActivityType, string]> = [['scans', 'Scans'], ['photos', 'Photos'], ['datalog', 'Datalog'], ['sos', 'SOS Alerts'], ['recordings', 'Recordings']];
  return <div className='mx-site-activity h-full rounded-lg border border-cyan-400/15 p-4'>
    <h2 className='text-sm font-black uppercase tracking-[0.08em] text-slate-100'>Site Activity - Today</h2>
    <div className='mt-3 overflow-x-auto'>
      <table className='w-full min-w-[28rem] text-left text-xs'>
        <thead className='text-slate-500'><tr><th className='pb-2 pr-3'>Site</th>{columns.map(([, label]) => <th key={label} className='pb-2 px-2'>{label}</th>)}</tr></thead>
        <tbody><tr className='border-t border-white/10'><td className='py-3 pr-3 font-bold text-white'>{site}</td>{columns.map(([type]) => <td key={type} className='px-2 py-3'><button type='button' onClick={() => onOpen(type)} className={(unseen[type] ? 'text-rose-300' : 'text-slate-100') + ' rounded-md px-2 py-1 font-mono text-sm font-black hover:bg-white/5'}>{counts[type]}</button></td>)}</tr></tbody>
      </table>
    </div>
  </div>;
}

function ActivityDrilldown({ type, site, companyId, devices, scans, photos, dataLogs, dataLogTotal, sosAlerts, recordings, decisions, incidents, canReview, periodLabel, showDate }: { type: ActivityType; site: string; companyId: string | null; devices: DashboardDevice[]; scans: DashboardScan[]; photos: IncidentPhotoActivity[]; dataLogs: DatalogSubmission[]; dataLogTotal: number; sosAlerts: DashboardAlert[]; recordings: RecordingActivity[]; decisions: EvidenceDecision[]; incidents: EvidenceIncidentOption[]; canReview: boolean; periodLabel: string; showDate: boolean }) {
  const deviceLabel = (identifier?: string | null) => devices.find((device) => device.device_identifier === identifier)?.device_name ?? identifier ?? 'Device not recorded';
  // Evidence still awaiting a decision is listed first so it is never pushed out of view by reviewed items.
  const pendingFirst = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => Number(evidenceStatus(a.id, decisions).state !== 'pending') - Number(evidenceStatus(b.id, decisions).state !== 'pending')).slice(0, 30);
  const empty = <p className='text-slate-400'>No {ACTIVITY_LABELS[type].toLowerCase()} records for {site} · {periodLabel}.</p>;
  if (type === 'scans') return scans.length ? <ReportRows rows={scans.slice(0, 12).map((row) => ({ label: row.checkpoints?.name ?? row.device_identifier ?? 'Checkpoint scan', value: [showDate ? assistantDate(row.scanned_at) : null, assistantTime(row.scanned_at) ?? '--:--'].filter(Boolean).join(' '), meta: row.tag_status ?? undefined }))} empty='' /> : empty;
  if (type === 'photos') return photos.length ? <div className='space-y-3'>{pendingFirst(photos).map((row) => <PhotoEventCard key={row.id} photo={row} companyId={companyId} deviceName={deviceLabel(row.device_identifier)} actions={<EvidenceActions media={row} kind='photo' decisions={decisions} incidents={incidents} canReview={canReview} />} />)}</div> : empty;
  if (type === 'datalog') return <CurrentDatalogEntries rows={dataLogs} total={dataLogTotal} periodLabel={periodLabel} showDate={showDate} deviceName={(identifier) => identifier ? deviceLabel(identifier) : null} />;
  if (type === 'sos') return sosAlerts.length ? <AlertRows rows={sosAlerts} /> : empty;
  return recordings.length ? <div className='space-y-3'>{pendingFirst(recordings).map((row) => <RecordingEventCard key={row.id} recording={row} companyId={companyId} deviceName={deviceLabel(row.device_identifier)} actions={<EvidenceActions media={row} kind='recording' decisions={decisions} incidents={incidents} canReview={canReview} />} />)}</div> : empty;
}

function PhotoEventCard({ photo, companyId, deviceName, actions }: { photo: IncidentPhotoActivity; companyId: string | null; deviceName: string; actions?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const allowed = !!companyId && photo.company_id === companyId;
  const image = useQuery({
    queryKey: ['control_room_photo_url', companyId, photo.id, photo.storage_path],
    enabled: allowed && !!photo.storage_path,
    staleTime: 8 * 60_000,
    refetchInterval: 8 * 60_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('incident-reports').createSignedUrl(photo.storage_path!, 600);
      if (error || !data?.signedUrl) throw new Error('Photo unavailable');
      return data.signedUrl;
    },
  });
  useEffect(() => setImageError(false), [image.data]);
  if (!allowed) return null;
  const captured = photo.captured_at ?? photo.created_at;
  const metadata = <div className='min-w-0 space-y-1 text-xs text-slate-400'>
    <p className='break-words font-bold text-slate-100'>{deviceName}</p>
    <p>Site: {photo.sites?.name ?? 'Not recorded'}</p>
    <p>{captured ? [assistantDate(captured), assistantTime(captured)].filter(Boolean).join(' ') + ' (Botswana)' : 'Capture time not recorded'}</p>
    {photo.gps_lat != null && photo.gps_lng != null ? <p>GPS: {photo.gps_lat.toFixed(6)}, {photo.gps_lng.toFixed(6)}{photo.gps_accuracy != null ? ` · ±${Math.round(photo.gps_accuracy)} m` : ''}</p> : <p>GPS not recorded</p>}
  </div>;
  return <div className='rounded-xl border border-white/10 bg-slate-950/70 p-3'>
    <div className='flex items-start gap-3'>
      {image.data && !imageError ? <button type='button' aria-label={`View photo from ${deviceName}`} onClick={() => { void image.refetch(); setOpen(true); }} className='shrink-0 overflow-hidden rounded-lg border border-cyan-400/20'>
        <img src={image.data} alt={`Captured photo from ${deviceName}`} onError={() => setImageError(true)} className='h-24 w-24 object-cover' />
      </button> : <div className='flex h-24 w-24 shrink-0 items-center justify-center rounded-lg bg-white/5 text-xs text-slate-400'>{image.isLoading ? <Loader2 className='h-5 w-5 animate-spin' /> : <button type='button' onClick={() => { setImageError(false); void image.refetch(); }}>Photo unavailable<br />Retry</button>}</div>}
      {metadata}
    </div>
    {actions}
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className='max-w-3xl border-white/10 bg-slate-950 text-white'>
      <DialogTitle>Captured Photo</DialogTitle><DialogDescription>Original field evidence. Viewing does not create an incident.</DialogDescription>
      {image.data && !imageError ? <img src={image.data} alt='Full captured photo' onError={() => setImageError(true)} className='max-h-[70vh] w-full object-contain' /> : <p>Photo unavailable. Close and retry.</p>}
      {metadata}
    </DialogContent></Dialog>
  </div>;
}

const ACTIVITY_LABELS: Record<ActivityType, string> = { scans: 'Scans', photos: 'Photos', datalog: 'Datalog', sos: 'SOS Alerts', recordings: 'Recordings' };
function activityTitle(type: ActivityType, periodLabel: string) {
  return ACTIVITY_LABELS[type] + ' ' + periodLabel;
}

function latestIso<T>(rows: T[], getIso: (row: T) => string | null | undefined) {
  let latest: string | null = null;
  let latestMs = -Infinity;
  rows.forEach((row) => {
    const iso = getIso(row);
    const value = new Date(iso ?? 0).getTime();
    if (Number.isFinite(value) && value > latestMs) {
      latest = iso ?? null;
      latestMs = value;
    }
  });
  return latest;
}

function isNewerThanAck(latestIsoValue: string | null, acknowledgedAt?: string | null) {
  if (!latestIsoValue) return false;
  if (!acknowledgedAt) return true;
  return new Date(latestIsoValue).getTime() > new Date(acknowledgedAt).getTime();
}
function ActivityTimeline({ buckets }: { buckets: Array<{ label: string; patrols: number; alerts: number }> }) {
  const max = Math.max(1, ...buckets.map((bucket) => bucket.patrols + bucket.alerts));
  return (
    <div>
      <div className='flex h-28 items-end gap-2'>
        {buckets.map((bucket) => (
          <div key={bucket.label} className='flex flex-1 flex-col items-center gap-1'>
            <div className='flex h-24 w-full items-end justify-center gap-1'>
              <span className='w-2 rounded-t bg-emerald-400' style={{ height: `${Math.max(8, (bucket.patrols / max) * 96)}px` }} />
              <span className='w-2 rounded-t bg-rose-400' style={{ height: `${Math.max(bucket.alerts ? 8 : 0, (bucket.alerts / max) * 96)}px` }} />
            </div>
            <span className='font-mono text-[10px] text-slate-500'>{bucket.label}:00</span>
          </div>
        ))}
      </div>
      <div className='mt-4 flex gap-5 text-xs text-slate-400'><span className='flex items-center gap-2'><span className='h-2 w-2 rounded-full bg-emerald-400' />Patrols</span><span className='flex items-center gap-2'><span className='h-2 w-2 rounded-full bg-rose-400' />Alerts</span></div>
    </div>
  );
}

function patrolTimeRemaining(row: AssistantPatrolRow) {
  if (!row.scheduled_end) return row.status === "awaiting_start" ? "Awaiting start" : "No end time";
  const diff = new Date(row.scheduled_end).getTime() - Date.now();
  if (!Number.isFinite(diff)) return "No end time";
  const minutes = Math.ceil(Math.abs(diff) / 60000);
  if (diff >= 0) return minutes + " min left";
  return minutes + " min over";
}

function checkpointLabel(row?: LiveCheckpointRow) {
  if (!row) return "No pending checkpoint";
  return row.checkpoints?.name ?? row.checkpoint_name_snapshot ?? "Next checkpoint";
}

function LivePatrolTracker({ rows, checkpoints, loading }: { rows: AssistantPatrolRow[]; checkpoints: LiveCheckpointRow[]; loading: boolean }) {
  if (loading) return <p className="text-sm text-slate-400">Loading live patrol sessions...</p>;
  if (!rows.length) return <p className="text-sm text-slate-400">No patrol sessions are currently in progress for this site.</p>;
  return <div className="space-y-3">{rows.slice(0, 5).map((row) => {
    const next = checkpoints.find((checkpoint) => checkpoint.patrol_session_id === row.id);
    const total = Math.max(row.checkpoint_total ?? 0, 0);
    const completed = Math.max(row.checkpoint_completed ?? 0, 0);
    const pct = total ? Math.min(100, Math.round((completed / total) * 100)) : 0;
    return <div key={row.id} className="rounded-md border border-white/10 bg-slate-950/70 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-black text-white">{row.patrol_name ?? "Patrol"}</p>
          <p className="mt-1 truncate text-xs text-slate-400">Next: {checkpointLabel(next)}</p>
        </div>
        <span className="shrink-0 rounded-md border border-emerald-400/25 px-2 py-1 font-mono text-xs font-bold text-emerald-300">{patrolTimeRemaining(row)}</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full rounded-full bg-emerald-400" style={{ width: pct + "%" }} />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
        <span>{completed}/{total || "?"} checkpoints</span>
        <span>{formatStatusText(String(row.status ?? "active"))}</span>
      </div>
    </div>;
  })}</div>;
}

function ActivePatrolRows({ rows }: { rows: AssistantPatrolRow[] }) {
  if (!rows.length) return <p className='text-sm text-slate-400'>No active patrols for this site.</p>;
  return <div className='space-y-3'>{rows.map((row, index) => { const view = describePatrol(row); return <div key={row.id} className='grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/10 pb-3 last:border-b-0 last:pb-0'><span className='flex h-7 w-7 items-center justify-center rounded-md border border-cyan-400/30 font-mono text-sm font-black text-cyan-300'>{index + 1}</span><span className='min-w-0'><span className='block truncate text-sm font-bold text-white'>{view.patrol}</span><span className='block truncate text-xs text-slate-400'>{view.site}</span></span><span className='text-xs font-bold text-emerald-300'>{view.status}</span></div>; })}</div>;
}

function RecentIncidentRows({ rows }: { rows: DashboardIncident[] }) {
  if (!rows.length) return <p className='text-sm text-slate-400'>No recent incidents for this site.</p>;
  return <div className='space-y-3'>{rows.map((incident) => <div key={incident.id} className='grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/10 pb-3 last:border-b-0 last:pb-0'><span className='flex h-8 w-8 items-center justify-center rounded-md border border-rose-400/25 bg-rose-400/10'><AlertTriangle className='h-4 w-4 text-rose-300' /></span><span className='min-w-0'><span className='block truncate text-sm font-bold text-white'>{incident.title ?? incident.incident_type ?? 'Incident'}</span><span className='block truncate text-xs text-slate-400'>{incident.resolved ? 'Resolved' : 'Open'}</span></span><span className='text-right'><span className='block font-mono text-xs text-slate-500'>{assistantTime(incident.created_at) ?? '--:--'}</span><span className='text-xs font-bold capitalize text-amber-300'>{incident.severity ?? 'normal'}</span></span></div>)}</div>;
}

function formatStatusText(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}
function WorkflowBody({ lines, options }: { lines: string[]; options?: WorkflowOption[] }) {
  return (
    <div>
      {lines.map((line, index) => <p key={line + index} className={index === 0 ? '' : 'mt-1'}>{line}</p>)}
      {options?.length ? <NumberList items={options.map((option) => option.label)} /> : null}
      <p className='mt-3 text-[11px] uppercase tracking-[0.12em] text-slate-500'>Type cancel to abandon this workflow.</p>
    </div>
  );
}


function filterPatrols(rows: AssistantPatrolRow[], group: keyof typeof PATROL_STATUS_GROUPS) {
  const statuses = PATROL_STATUS_GROUPS[group] as readonly string[];
  return rows.filter((row) => statuses.includes(String(row.status)));
}

/** Patrol Status overview: real, site-scoped counts plus numbered drill-down. */
function PatrolStatusOverview({ site, rows, node, loading }: { site: string; rows: AssistantPatrolRow[]; node: { items: { label: string }[] }; loading: boolean }) {
  const counts = patrolStatusCounts(rows);
  const groups: PatrolStatusGroup[] = ['completed', 'incomplete', 'late', 'missed'];
  return (
    <div>
      <p>Viewing: <b>{site}</b></p>
      {loading ? <p className='mt-2'>Loading patrol status...</p> : (
        <div className='mt-3 flex flex-wrap gap-2'>
          {groups.map((group) => (
            <div key={group} className='min-w-[7.5rem] rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2'>
              <p className='text-xl font-black text-emerald-300'>{counts[group]}</p>
              <p className='text-xs text-slate-400'>{PATROL_STATUS_LABELS[group]}</p>
            </div>
          ))}
        </div>
      )}
      <NumberList items={node.items.map((item) => item.label)} />
      <p className='mt-3 text-slate-300'>Reply with a number to open the detailed list.</p>
    </div>
  );
}


function reportTitle(action: string) {
  const title = action.split(':').slice(1).join(' ').replace(/_/g, ' ');
  return title.replace(/\b\w/g, (char) => char.toUpperCase());
}

function scanBucket(scan: DashboardScan) {
  const status = String(scan.tag_status ?? 'registered').toLowerCase();
  if (status.includes('duplicate')) return 'Duplicate';
  if (status.includes('unregistered') || status.includes('unknown')) return 'Unregistered';
  if (status.includes('offline')) return 'Offline Synced';
  if (status.includes('reject') || status.includes('fail')) return 'Rejected / Failed';
  return 'Registered';
}

function checkpointName(scan: DashboardScan) {
  return scan.checkpoints?.name ?? 'Unassigned checkpoint';
}

function countBy<T>(rows: T[], getKey: (row: T) => string) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(getKey(row), (counts.get(getKey(row)) ?? 0) + 1);
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
}

function AssistantReportPanel({ action, site, scans, patrols, alerts, incidents, devices, checkpoints, routes, forms, dataLogs, loading }: { action: string; site: string; scans: DashboardScan[]; patrols: AssistantPatrolRow[]; alerts: DashboardAlert[]; incidents: DashboardIncident[]; devices: DashboardDevice[]; checkpoints: any[]; routes: any[]; forms: any[]; dataLogs: DatalogSubmission[]; loading: boolean }) {
  if (loading) return <p>Loading report data for {site}...</p>;
  const [, category, report] = action.split(':');
  const sos = alerts.filter((row) => row.type === 'panic_button');
  const openIncidents = incidents.filter((row) => !row.resolved);
  const resolvedIncidents = incidents.filter((row) => row.resolved);
  const statusCounts = patrolStatusCounts(patrols);
  const duplicateScans = scans.filter((scan) => scanBucket(scan) === 'Duplicate');
  const unregisteredScans = scans.filter((scan) => scanBucket(scan) === 'Unregistered');
  const offlineScans = scans.filter((scan) => scanBucket(scan) === 'Offline Synced');
  const onlineDevices = devices.filter((device) => device.status === 'online');
  const offlineDevices = devices.filter((device) => device.status === 'offline');

  if (category === 'checkpoint_scans' && report === 'matrix') return <CheckpointTimeMatrix scans={scans} checkpoints={checkpoints} />;
  if (category === 'checkpoint_scans') {
    const rows = report === 'unregistered' ? unregisteredScans : report === 'duplicate' ? duplicateScans : report === 'offline_synced' ? offlineScans : scans;
    const grouped = report === 'checkpoint' ? countBy(rows, checkpointName) : report === 'device' ? countBy(rows, (row) => row.device_identifier ?? 'Unknown device') : countBy(rows, scanBucket);
    return <div><MetricGrid items={[['Total scans', scans.length], ['Registered', scans.filter((scan) => scanBucket(scan) === 'Registered').length], ['Unregistered', unregisteredScans.length], ['Duplicates', duplicateScans.length], ['Offline synced', offlineScans.length]]} /><ReportRows rows={grouped.map(([label, value]) => ({ label, value: String(value) }))} empty='No checkpoint scans match this report.' /></div>;
  }

  if (category === 'patrols') {
    if (report === 'details' || report === 'timeline') return <PatrolList rows={patrols} />;
    return <div><MetricGrid items={[['Patrol definitions', routes.length], ['Scheduled sessions', patrols.length], ['Completed', statusCounts.completed], ['Incomplete', statusCounts.incomplete], ['Late / Delayed', statusCounts.late], ['Missed', statusCounts.missed]]} /><PatrolStatusDonut counts={statusCounts} total={patrols.length} /></div>;
  }

  if (category === 'sos') {
    const rows = report === 'active' ? sos.filter((row) => !row.is_read) : report === 'resolved' ? sos.filter((row) => row.is_read) : sos;
    return <div><MetricGrid items={[['Total SOS', sos.length], ['Active', sos.filter((row) => !row.is_read).length], ['Resolved', sos.filter((row) => row.is_read).length]]} /><AlertRows rows={rows} /></div>;
  }

  if (category === 'incidents') {
    const grouped = report === 'device' ? countBy(incidents as any[], (row) => String(row.device_identifier ?? 'Unknown device')) : countBy(incidents, (row) => row.severity ?? 'normal');
    return <div><MetricGrid items={[['Total incidents', incidents.length], ['Open', openIncidents.length], ['Resolved', resolvedIncidents.length], ['High Priority', incidents.filter((row) => ['high', 'critical'].includes(String(row.severity))).length]]} /><ReportRows rows={grouped.map(([label, value]) => ({ label, value: String(value) }))} empty='No incidents match this report.' /></div>;
  }

  if (category === 'devices') {
    const selected = report === 'online' ? onlineDevices : report === 'disabled' ? devices.filter((device: any) => ['disabled', 'revoked'].includes(String(device.status))) : devices;
    return <div><MetricGrid items={[['Total devices', devices.length], ['Online', onlineDevices.length], ['Offline', offlineDevices.length], ['Disabled / Revoked', devices.filter((device: any) => ['disabled', 'revoked'].includes(String(device.status))).length]]} /><DeviceList devices={selected} /></div>;
  }

  if (category === 'checkpoint_performance') {
    const grouped = countBy(scans, checkpointName);
    const rows = report === 'least_scanned' ? grouped.slice().reverse() : grouped;
    return <ReportRows rows={rows.map(([label, value]) => ({ label, value: `${value} scans` }))} empty='No checkpoint performance data yet.' />;
  }

  if (category === 'data_logs') {
    const rows = dataLogs.map((entry) => {
      const label = String(entry.checkpoints?.data_log_label ?? entry.responses_json?.label ?? 'Datalog');
      const value = String(entry.datalog_value ?? entry.responses_json?.datalog_value ?? '-');
      const when = [assistantDate(entry.submitted_at), assistantTime(entry.submitted_at)].filter(Boolean).join(' ');
      return { label: `${entry.checkpoints?.name ?? 'Checkpoint'} - ${when}`, value: `${label}: ${value}` };
    });
    return <div><MetricGrid items={[['Submissions', dataLogs.length], ['Checkpoints', new Set(dataLogs.map((row) => row.checkpoint_id).filter(Boolean)).size], ['Site', site], ['Latest', dataLogs[0] ? assistantTime(dataLogs[0].submitted_at) : '-']]} /><ReportRows rows={rows} empty='No Datalog submissions match this site yet.' /></div>;
  }

  if (category === 'schedules') {
    return <div><MetricGrid items={[['Schedules', routes.length], ['Completed sessions', statusCounts.completed], ['Missed sessions', statusCounts.missed], ['Late starts', statusCounts.late]]} /><ReportRows rows={routes.map((route: any) => ({ label: String(route.name ?? 'Schedule'), value: 'Configured route' }))} empty='No schedules or routes are configured for this site.' /></div>;
  }

  if (category === 'routes') {
    const usage = countBy(patrols, (row) => row.patrol_name ?? 'Unassigned route');
    return <div><MetricGrid items={[['Total routes', routes.length], ['Used routes', usage.length], ['Completed sessions', statusCounts.completed], ['Avg completion', patrols.length ? Math.round((statusCounts.completed / patrols.length) * 100) : 0]]} /><ReportRows rows={usage.map(([label, value]) => ({ label, value: `${value} sessions` }))} empty='No route usage has been recorded for this site.' /></div>;
  }

  if (category === 'device_security') {
    const secureRows = devices as Array<DashboardDevice & { kiosk_active?: boolean | null; app_version?: string | null; device_owner_active?: boolean | null; secure_mode_status?: string | null; developer_mode_detected?: boolean | null; adb_detected?: boolean | null }>;
    return <div><MetricGrid items={[['Total devices', devices.length], ['Kiosk inactive', secureRows.filter((device) => device.device_owner_active && !device.kiosk_active).length], ['Integrity failures', secureRows.filter((device) => String(device.secure_mode_status ?? '').includes('fail') || device.developer_mode_detected || device.adb_detected).length], ['Disabled', secureRows.filter((device) => device.status === 'disabled').length]]} /><DeviceList devices={devices} /></div>;
  }

  return <p>This report uses the active site context and existing MX Patrol data sources.</p>;
}

function ReportRows({ rows, empty }: { rows: Array<{ label: string; value: string }>; empty: string }) {
  if (!rows.length) return <p>{empty}</p>;
  return <div className='mt-3 space-y-2'>{rows.slice(0, 12).map((row) => <div key={row.label} className='flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/70 p-3'><span className='min-w-0 truncate font-bold'>{row.label}</span><span className='shrink-0 font-mono text-sm text-emerald-300'>{row.value}</span></div>)}</div>;
}

function AlertRows({ rows }: { rows: DashboardAlert[] }) {
  if (!rows.length) return <p className='mt-3'>No SOS alerts match this report.</p>;
  return <div className='mt-3 space-y-2'>{rows.slice(0, 8).map((row) => <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'><b>{row.title ?? 'SOS Alert'}</b><p className='text-slate-400'>{row.is_read ? 'Resolved' : 'Active'} - {assistantDate(row.created_at) ?? ''} {assistantTime(row.created_at) ?? ''}</p></div>)}</div>;
}

function CheckpointTimeMatrix({ scans, checkpoints }: { scans: DashboardScan[]; checkpoints: any[] }) {
  const names = (checkpoints.length ? checkpoints.map((row: any) => String(row.name)) : Array.from(new Set(scans.map(checkpointName)))).slice(0, 6);
  const sessions = Array.from(new Set(scans.map((scan) => assistantTime(scan.scanned_at)?.slice(0, 2) ?? 'Unknown'))).sort().slice(0, 8);
  if (!names.length || !sessions.length) return <p>No checkpoint scans available for the matrix.</p>;
  return <div className='mt-2 overflow-x-auto'><table className='min-w-full text-left text-xs'><thead><tr><th className='border-b border-white/10 p-2 text-slate-400'>Time</th>{names.map((name) => <th key={name} className='border-b border-white/10 p-2 text-slate-400'>{name}</th>)}</tr></thead><tbody>{sessions.map((hour) => <tr key={hour}><td className='border-b border-white/10 p-2 font-mono text-emerald-300'>{hour}:00</td>{names.map((name) => { const hit = scans.find((scan) => checkpointName(scan) === name && (assistantTime(scan.scanned_at)?.startsWith(hour) ?? false)); return <td key={name} className='border-b border-white/10 p-2'>{hit ? `${assistantTime(hit.scanned_at)} - ${scanBucket(hit)}` : 'Missed'}</td>; })}</tr>)}</tbody></table></div>;
}
function MenuView({ site, node, isPlatformOwner = false, canManageDemo = false }: { site: string; node: { key?: string; title: string; items: { label: string; action?: string }[] }; isPlatformOwner?: boolean; canManageDemo?: boolean }) {
  const items = node.key ? assistantMenuItems(node.key, isPlatformOwner, canManageDemo) : node.items;
  return <div><p>Viewing: <b>{site}</b></p><p className='mt-2'>What would you like to do?</p><NumberList items={items.map((item) => item.label)} /><p className='mt-3 text-slate-300'>Reply with a number, or type your request.</p></div>;
}
function NumberList({ items }: { items: readonly string[] }) { return <ol className='mx-ai-number-list mt-3 space-y-1'>{items.map((item, index) => <li key={item + index}><span className='text-emerald-300'>{index + 1}.</span> {item}</li>)}</ol>; }
function AssistantBubble({ title, children }: { title: string; children: ReactNode }) { return <div className='mx-ai-message mx-ai-message-assistant w-full max-w-full rounded-2xl border border-white/10 bg-slate-900/75 p-4 text-sm text-white'><p className='mx-ai-message-title mb-2 font-black uppercase tracking-[0.08em] text-emerald-300'>{title}</p><div className='mx-ai-message-content min-w-0 leading-6 text-slate-100'>{children}</div></div>; }
function UserBubble({ children }: { children: ReactNode }) { return <div className='mx-ai-message mx-ai-message-user ml-auto max-w-xl rounded-2xl bg-emerald-600 px-4 py-3 text-sm text-white'>{children}</div>; }
function Shortcut({ icon: Icon, label, onClick }: { icon: typeof Bot; label: string; onClick: () => void }) { return <button type='button' onClick={onClick} className='mx-ai-shortcut flex w-full items-center justify-between rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-left text-sm font-semibold text-slate-100 hover:border-emerald-400/30'><span className='flex items-center gap-3'><Icon className='h-5 w-5 text-emerald-300' />{label}</span><ArrowRight className='h-4 w-4 text-slate-500' /></button>; }
function SitePicker({ sites, selectedId, onSelect }: { sites: Array<{ id: string; name: string; status?: string | null }>; selectedId: string | null; onSelect: (site: { id: string; name: string; status?: string | null }) => void }) { if (!sites.length) return <p>No sites are assigned to your account yet.</p>; return <div className='grid gap-2'>{sites.map((site) => <button key={site.id} onClick={() => onSelect(site)} className={(site.id === selectedId ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-100' : 'border-white/10 bg-slate-950/70 text-slate-300') + ' rounded-xl border px-3 py-2 text-left'}>{site.name}</button>)}</div>; }
function InlineReportPreview({ title, input, onBack }: { title: string; input: MxPdfReportInput; onBack: () => void }) {
  const html = useMemo(() => buildMxPdfReportHtml(input), [input]);
  return <div className='min-w-0 space-y-3'>
    <div className='rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-3 py-2'>
      <p className='text-xs font-black uppercase tracking-[0.12em] text-emerald-200'>Report Generated</p>
      <p className='mt-1 text-sm text-slate-200'>{title} generated successfully inside MX Patrol.</p>
    </div>
    <section className='min-w-0 overflow-hidden rounded-2xl border border-cyan-400/20 bg-slate-950/85 shadow-[0_0_28px_rgba(14,165,233,0.08)]'>
      <div className='flex flex-col gap-3 border-b border-white/10 p-3 sm:flex-row sm:items-start sm:justify-between'>
        <div className='min-w-0'>
          <p className='truncate text-sm font-black text-white'>{title}</p>
          <p className='mt-1 text-xs text-slate-400'>{input.companyName} - {input.siteName} - {input.periodLabel}</p>
        </div>
        <div className='flex shrink-0 flex-wrap gap-2'>
          <button type='button' onClick={() => { void downloadMxPdfReport(input); }} className='rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-2 text-xs font-bold text-emerald-100'>Download PDF</button>
          <button type='button' onClick={onBack} className='rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300'>Back to Reports</button>
        </div>
      </div>
      <div className='max-h-[20rem] min-h-[16rem] overflow-hidden border-t border-white/5 bg-white'>
        <iframe title={title + ' preview'} srcDoc={html} className='h-[20rem] w-full bg-white' sandbox='allow-same-origin' />
      </div>
      <p className='border-t border-white/10 px-3 py-2 text-[11px] text-slate-500'>Scrollable report preview. Use Download PDF for the full document.</p>
    </section>
  </div>;
}

function CompanyList({ rows, loading, selectedId, onSelect }: { rows: AssistantCompany[]; loading: boolean; selectedId: string | null; onSelect: (company: AssistantCompany) => void }) {
  if (loading) return <p>Loading companies...</p>;
  if (!rows.length) return <p>No companies found.</p>;
  return <div className='space-y-2'>{rows.slice(0, 20).map((company, index) => <button key={company.id} type='button' onClick={() => onSelect(company)} className={(company.id === selectedId ? 'border-emerald-400/50 bg-emerald-400/10 text-emerald-100' : 'border-white/10 bg-slate-950/70 text-slate-300') + ' grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3 py-2 text-left'}><span className='font-mono text-emerald-300'>{index + 1}.</span><span className='min-w-0'><span className='block truncate font-bold'>{company.name}</span><span className='block text-xs text-slate-400'>{company.status ?? 'active'}</span></span><span className='text-xs text-slate-400'>Sites: {company.site_count ?? 0}</span></button>)}</div>;
}
function MetricGrid({ items }: { items: Array<[string, number | string]> }) { return <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-4'>{items.map(([label, value]) => <div key={label} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'><p className='text-2xl font-black text-emerald-300'>{value}</p><p className='text-xs text-slate-400'>{label}</p></div>)}</div>; }
const ATTENDANCE_EVIDENCE_BUCKET = 'attendance-evidence';
function normalizeAttendanceEvidencePath(value?: string | null) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.startsWith('data:')) return null;
  const stripBucket = (path: string) => {
    const clean = path.replace(/\\/g, '/').replace(/^\/+/, '').split(/[?#]/)[0];
    const marker = '/' + ATTENDANCE_EVIDENCE_BUCKET + '/';
    const markerIndex = clean.indexOf(marker);
    const candidate = markerIndex >= 0 ? clean.slice(markerIndex + marker.length) : clean.startsWith(ATTENDANCE_EVIDENCE_BUCKET + '/') ? clean.slice(ATTENDANCE_EVIDENCE_BUCKET.length + 1) : clean;
    return candidate ? decodeURIComponent(candidate) : null;
  };
  try {
    const url = new URL(raw);
    return stripBucket(url.pathname);
  } catch {
    return stripBucket(raw);
  }
}
function attendanceEvidencePath(...candidates: Array<string | null | undefined>) {
  for (const candidate of candidates) {
    const path = normalizeAttendanceEvidencePath(candidate);
    if (path) return path;
  }
  return null;
}
function biometricCaptureEvidencePath(row: any) {
  return attendanceEvidencePath(row?.attendance_events?.photo_reference, row?.attendance_events?.provider_result?.evidence_path, row?.provider_result?.evidence_path);
}
type BiometricCaptureHistoryFilter = 'pending' | 'enrollment_used' | 'dismissed' | 'retake_required';
function biometricCaptureLifecycle(row: any): BiometricCaptureHistoryFilter {
  const review = String(row?.review_outcome ?? 'unlabeled');
  const notes = String(row?.notes ?? row?.metadata?.notes ?? '');
  if (review === 'quality_rejected') return 'retake_required';
  if (review === 'ignore' && /supervised RG360 evidence|starting evidence|enrollment/i.test(notes)) return 'enrollment_used';
  if (review === 'ignore') return 'dismissed';
  return 'pending';
}
function biometricCaptureLifecycleLabel(row: any) {
  const lifecycle = biometricCaptureLifecycle(row);
  if (lifecycle === 'enrollment_used') return 'Used for Enrollment';
  if (lifecycle === 'dismissed') return 'Dismissed';
  if (lifecycle === 'retake_required') return 'Retake Required';
  return 'Pending';
}
function isPendingUnregisteredFace(row: any) {
  if (biometricCaptureLifecycle(row) !== 'pending') return false;
  const review = String(row?.review_outcome ?? 'unlabeled');
  if (review !== 'unlabeled') return false;
  const outcome = String(row?.outcome_status ?? 'review_required');
  const quality = String(row?.image_quality_status ?? '').toLowerCase();
  const noCandidate = !row?.candidate_guard_id || Number(row?.candidate_count ?? 0) === 0;
  return noCandidate || ['no_match', 'provider_unconfigured', 'ambiguous', 'poor_quality', 'failed', 'review_required'].includes(outcome) || quality.includes('poor');
}
function isEligibleEnrollmentCapture(row: any) {
  const quality = String(row?.image_quality_status ?? '').toLowerCase();
  const outcome = String(row?.outcome_status ?? '').toLowerCase();
  const path = biometricCaptureEvidencePath(row);
  if (biometricCaptureLifecycle(row) !== 'pending') return false;
  if (!path) return false;
  if (quality.includes('poor') || quality.includes('failed') || quality.includes('rejected')) return false;
  if (['poor_quality', 'failed'].includes(outcome)) return false;
  return true;
}
function enrollmentCaptureLabel(row: any) {
  if (!biometricCaptureEvidencePath(row)) return 'Missing evidence object';
  if (biometricCaptureLifecycle(row) !== 'pending') return biometricCaptureLifecycleLabel(row);
  if (!isEligibleEnrollmentCapture(row)) return 'Retake required';
  return 'Eligible sample';
}
function pendingFaceStatus(row: any) {
  const outcome = String(row?.outcome_status ?? 'review_required').replace(/_/g, ' ');
  if (String(row?.image_quality_status ?? '').toLowerCase().includes('poor') || row?.outcome_status === 'poor_quality') return 'Poor quality - retake required';
  if (row?.outcome_status === 'ambiguous') return 'Ambiguous - supervisor review required';
  if (row?.outcome_status === 'no_match') return 'Unrecognized - no sufficient match';
  if (row?.outcome_status === 'provider_unconfigured') return 'Unrecognized - provider not configured';
  return outcome || 'Identity not confirmed';
}
function AttendanceFoundationPanel({ action, site, siteId, companyId }: { action: string; site: string; siteId: string | null; companyId: string | null }) {
  const labels: Record<string, string> = {
    attendance_overview: 'Attendance Overview',
    attendance_biometric_management: 'Biometric Management',
    attendance_biometric_testing: 'Biometric Test Evaluation',
    attendance_events: 'Live Attendance Events',
    attendance_reviews: 'Attendance Reviews',
    attendance_shifts: 'Shift Management',
    attendance_reports: 'Attendance Reports',
  };
  if (action === 'attendance_biometric_management') return <BiometricManagementPanel site={site} siteId={siteId} companyId={companyId} />;
  if (action === 'attendance_biometric_testing') return <BiometricEvaluationPanel site={site} />;
  return <div className='space-y-3'>
    <p className='text-slate-300'><b>{labels[action] ?? 'Attendance Management'}</b> is available for <b>{site}</b> as a secure foundation module.</p>
    <div className='grid gap-2 text-xs sm:grid-cols-2'>
      <div className='rounded-lg border border-cyan-400/15 bg-black/20 p-3'><b className='text-cyan-200'>Current state</b><p className='mt-1 text-slate-400'>Facial attendance events are stored as pending review unless a dedicated biometric provider is configured.</p></div>
      <div className='rounded-lg border border-emerald-400/15 bg-black/20 p-3'><b className='text-emerald-200'>RG360 workflow</b><p className='mt-1 text-slate-400'>Attendance mode uses Clock In / Clock Out plus Volume Up capture. Patrol photo mode remains separate.</p></div>
      <div className='rounded-lg border border-amber-400/15 bg-black/20 p-3'><b className='text-amber-200'>Review required</b><p className='mt-1 text-slate-400'>Unknown, ambiguous, spoof-suspected, poor-quality, and provider-unconfigured events require supervisor review.</p></div>
      <div className='rounded-lg border border-white/10 bg-black/20 p-3'><b className='text-slate-200'>Privacy</b><p className='mt-1 text-slate-400'>Attendance photos are stored in the private attendance-evidence bucket and must be accessed through signed review flows.</p></div>
    </div>
    <p className='text-xs text-slate-500'>Production biometric identification is intentionally disabled until MXPATROL_BIOMETRIC_PROVIDER and provider credentials are configured server-side.</p>
  </div>;
}
function BiometricManagementPanel({ site, siteId, companyId }: { site: string; siteId: string | null; companyId: string | null }) {
  const queryClient = useQueryClient();
  const [activeView, setActiveView] = useState<'guards' | 'captures' | 'attendance' | 'testing'>('guards');
  const [selectedGuardId, setSelectedGuardId] = useState('');
  const [enrollmentMode, setEnrollmentMode] = useState<'existing' | 'new'>('existing');
  const [newGuard, setNewGuard] = useState({ fullName: '', employeeNumber: '' });
  const [captureHistoryFilter, setCaptureHistoryFilter] = useState<BiometricCaptureHistoryFilter>('pending');
  const [biometricRealtimeNotice, setBiometricRealtimeNotice] = useState<string | null>(null);
  const [selectedCaptureSampleIds, setSelectedCaptureSampleIds] = useState<string[]>([]);
  const [sampleFiles, setSampleFiles] = useState<File[]>([]);
  const sampleInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedPendingCaptureId, setSelectedPendingCaptureId] = useState('');
  const [pendingEvidenceUrls, setPendingEvidenceUrls] = useState<Record<string, string>>({});
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewPhotoUrl, setReviewPhotoUrl] = useState<string | null>(null);
  const [evidencePreviewError, setEvidencePreviewError] = useState<string | null>(null);

  const guards = useQuery({
    queryKey: ['biometric_management_guards'],
    queryFn: async () => {
      const { data, error } = await supabase.from('guards').select('id, full_name, badge_number, is_active, biometric_enrollment_status, biometric_enrolled_at').eq('is_active', true).order('full_name').limit(250);
      if (error) throw error;
      return data ?? [];
    },
  });
  const enrollments = useQuery({
    queryKey: ['biometric_management_enrollments'],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('ttech-biometric-enrollment', { body: { action: 'status' } });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      return ((data as any)?.enrollments ?? []) as any[];
    },
  });
  const testCaptures = useQuery({
    queryKey: ['biometric_management_test_captures'],
    queryFn: async () => {
      const client = supabase as any;
      const { data, error } = await client.from('biometric_test_captures').select('id, company_id, test_capture_identifier, attendance_event_id, site_id, candidate_guard_id, actual_guard_id, similarity_score, candidate_count, image_quality_status, outcome_status, review_outcome, processing_duration_ms, captured_at, device_identifier, notes, labeled_at, sites(name), attendance_events(photo_reference, provider_result)').order('captured_at', { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 15000,
  });
  const attendanceEvents = useQuery({
    queryKey: ['biometric_management_attendance_events'],
    queryFn: async () => {
      const client = supabase as any;
      const { data, error } = await client.from('attendance_events').select('id, guard_id, device_identifier, event_type, verification_status, review_status, captured_at, photo_reference, provider_name, sites(name), guards(full_name)').order('captured_at', { ascending: false }).limit(80);
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 30000,
  });
  const attendanceReviews = useQuery({
    queryKey: ['biometric_management_attendance_reviews'],
    queryFn: async () => {
      const client = supabase as any;
      const { data, error } = await client.from('attendance_events').select('id, guard_id, device_identifier, event_type, verification_status, review_status, captured_at, photo_reference, candidate_summary, provider_result, sites(name), guards(full_name)').eq('review_status', 'pending').order('captured_at', { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const guardRows = (guards.data ?? []) as any[];
  const enrollmentRows = (enrollments.data ?? []) as any[];
  const testRows = (testCaptures.data ?? []) as any[];
  const attendanceRows = (attendanceEvents.data ?? []) as any[];
  const reviewRows = (attendanceReviews.data ?? []) as any[];
  const pendingFaceRows = testRows.filter(isPendingUnregisteredFace);
  const pendingFaceKey = testRows.map((row) => row.id + ':' + (biometricCaptureEvidencePath(row) ?? '')).join('|');
  const captureInboxRows = testRows.filter((row) => biometricCaptureLifecycle(row) === captureHistoryFilter || selectedCaptureSampleIds.includes(String(row.id)));
  const selectedInboxCapture = testRows.find((row) => row.id === selectedPendingCaptureId) ?? null;
  const selectedCaptureRows = testRows.filter((row) => selectedCaptureSampleIds.includes(String(row.id)));
  const enrollmentSampleCount = sampleFiles.length + selectedCaptureRows.length;
  const activeEnrollmentRows = enrollmentRows.filter((row) => row.enrollment_status === 'active');
  const enrolledGuardIds = new Set(activeEnrollmentRows.map((row) => String(row.guard_id)));
  const pendingEnrollmentGuards = guardRows.filter((row) => !enrolledGuardIds.has(String(row.id)));
  const guardById = new Map(guardRows.map((guard) => [String(guard.id), guard]));
  const overview: Array<[string, number | string]> = [
    ['Enrolled Guards', enrolledGuardIds.size],
    ['Pending Enrollment', pendingEnrollmentGuards.length],
    ['Test Captures', testRows.length],
    ['Pending Faces', pendingFaceRows.length],
    ['Pending Reviews', reviewRows.length],
  ];

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const entries = await Promise.all(testRows.slice(0, 24).map(async (row) => {
        const path = biometricCaptureEvidencePath(row);
        if (!path) return [row.id, ''] as const;
        const { data, error } = await supabase.storage.from(ATTENDANCE_EVIDENCE_BUCKET).createSignedUrl(path, 60 * 5);
        return [row.id, error ? '' : data?.signedUrl ?? ''] as const;
      }));
      if (!cancelled) setPendingEvidenceUrls(Object.fromEntries(entries));
    };
    void load();
    return () => { cancelled = true; };
  }, [pendingFaceKey]);

  const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read RG360 capture'));
    reader.readAsDataURL(blob);
  });

  const readFileBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image'));
    reader.readAsDataURL(file);
  });

  const refreshAll = async () => {
    await Promise.all([guards.refetch(), enrollments.refetch(), testCaptures.refetch(), attendanceEvents.refetch(), attendanceReviews.refetch()]);
  };

  useEffect(() => {
    if (!companyId) return;
    const refreshBiometrics = (reason: string) => {
      if (reason === 'capture') setBiometricRealtimeNotice('NEW CAPTURE RECEIVED');
      void Promise.all([testCaptures.refetch(), attendanceReviews.refetch(), attendanceEvents.refetch(), guards.refetch(), enrollments.refetch()]);
      void queryClient.invalidateQueries({ queryKey: ['biometric_management_test_captures'] });
      void queryClient.invalidateQueries({ queryKey: ['biometric_management_enrollments'] });
    };
    const filter = 'company_id=eq.' + companyId;
    const channel = supabase
      .channel('biometric-management-' + companyId + '-' + Date.now())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'biometric_test_captures', filter }, () => refreshBiometrics('capture'))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'biometric_test_captures', filter }, () => refreshBiometrics('capture_update'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guard_biometric_enrollments', filter }, () => refreshBiometrics('enrollment'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guards', filter }, () => refreshBiometrics('guard'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_events', filter }, () => refreshBiometrics('attendance'))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [attendanceEvents, attendanceReviews, companyId, enrollments, guards, queryClient, testCaptures]);

  const manualBiometricRefresh = async () => {
    setBiometricRealtimeNotice(null);
    await refreshAll();
  };

  const createBiometricGuard = async () => {
    setNotice(null);
    const fullName = newGuard.fullName.trim();
    const employeeNumber = newGuard.employeeNumber.trim();
    if (!fullName || !employeeNumber) return setNotice('Full name and employee number are required.');
    if (!companyId) return setNotice('Select a company or site before registering a guard.');
    const duplicate = guardRows.find((guard) => String(guard.badge_number ?? '').toLowerCase() === employeeNumber.toLowerCase());
    if (duplicate) {
      setSelectedGuardId(String(duplicate.id));
      setEnrollmentMode('existing');
      return setNotice('A guard with this employee number already exists. The existing guard is selected for facial enrollment.');
    }
    setBusy(true);
    try {
      const client = supabase as any;
      const { data, error } = await client
        .from('guards')
        .insert({ company_id: companyId, badge_number: employeeNumber, full_name: fullName, is_active: true, biometric_enrollment_status: 'not_enrolled' })
        .select('id, full_name, badge_number, biometric_enrollment_status')
        .single();
      if (error) throw error;
      const createdId = String(data?.id ?? '');
      if (!createdId) throw new Error('Guard registration did not return a guard id.');
      setSelectedGuardId(createdId);
      setEnrollmentMode('existing');
      setNotice('Guard registered successfully. Facial enrollment required. Add 2-6 supervised JPEG samples, then press Register Facial Biometric.');
      await refreshAll();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Guard registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const enrollGuard = async () => {
    setNotice(null);
    if (enrollmentMode === 'new') return setNotice('Register the guard first, then upload 2-6 supervised JPEG samples for facial enrollment.');
    if (!selectedGuardId) return setNotice('Select or register a guard before facial enrollment.');
    if (enrollmentSampleCount < 2) return setNotice('Select at least two eligible supervised enrollment samples before registering the facial biometric.');
    if (enrollmentSampleCount > 6) return setNotice('Use no more than six supervised enrollment samples.');
    const alreadyUsedCapture = selectedCaptureRows.find((row) => biometricCaptureLifecycle(row) !== 'pending');
    if (alreadyUsedCapture) return setNotice('One selected RG360 capture is no longer pending. Refresh the capture list and choose another sample.');
    const unusableCapture = selectedCaptureRows.find((row) => !isEligibleEnrollmentCapture(row));
    if (unusableCapture) return setNotice('One selected RG360 capture is missing evidence or has poor quality. Request a retake or choose another sample.');
    const missingPreviewCapture = selectedCaptureRows.find((row) => !pendingEvidenceUrls[row.id]);
    if (missingPreviewCapture) return setNotice('One selected RG360 capture has no available photograph preview. Request a retake before enrollment.');
    setBusy(true);
    try {
      const captureSamples = await Promise.all(selectedCaptureRows.map(async (row) => {
        const path = biometricCaptureEvidencePath(row);
        if (!path) throw new Error('Selected RG360 capture is missing private evidence.');
        const { data: blob, error } = await supabase.storage.from(ATTENDANCE_EVIDENCE_BUCKET).download(path);
        if (error || !blob) throw new Error(error?.message ?? 'Could not load selected RG360 capture.');
        return { face_photo_base64: await blobToBase64(blob), captured_at: row.captured_at ?? new Date().toISOString() };
      }));
      const uploadedSamples = await Promise.all(sampleFiles.map(async (file) => ({ face_photo_base64: await readFileBase64(file), captured_at: new Date().toISOString() })));
      const samples = [...captureSamples, ...uploadedSamples].slice(0, 6);
      const { data, error } = await supabase.functions.invoke('ttech-biometric-enrollment', { body: { action: 'enroll', guard_id: selectedGuardId, site_id: siteId, samples, privacy_notice_version: 'mxpatrol-biometric-test-v1', lawful_basis: 'supervised_test_consent', retention_policy: 'review_required_testing' } });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      if (!(data as any)?.ok || !(data as any)?.enrollment?.id || (data as any)?.status !== 'active') throw new Error('Biometric enrollment was not confirmed by the server.');
      if (selectedCaptureRows.length || selectedPendingCaptureId) {
        const client = supabase as any;
        const captureIds = Array.from(new Set([...selectedCaptureRows.map((row) => row.id), selectedPendingCaptureId].filter(Boolean)));
        if (captureIds.length) await client.from('biometric_test_captures').update({ actual_guard_id: selectedGuardId, review_outcome: 'ignore', labeled_at: new Date().toISOString(), notes: 'Used as supervised RG360 evidence for facial enrollment. Original biometric test capture preserved.' }).in('id', captureIds);
      }
      await refreshAll();
      setNotice('Facial Biometric Registered Successfully');
      setSampleFiles([]);
      if (sampleInputRef.current) sampleInputRef.current.value = '';
      setSelectedGuardId('');
      setSelectedPendingCaptureId('');
      setSelectedCaptureSampleIds([]);
      setCaptureHistoryFilter('pending');
      setNewGuard({ fullName: '', employeeNumber: '' });
      setEnrollmentMode('new');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Enrollment failed.');
    } finally {
      setBusy(false);
    }
  };

  const revokeEnrollment = async (enrollmentId: string) => {
    if (!confirm('Revoke this biometric enrollment?')) return;
    setBusy(true);
    setNotice(null);
    try {
      const { data, error } = await supabase.functions.invoke('ttech-biometric-enrollment', { body: { action: 'revoke', enrollment_id: enrollmentId, reason: 'revoked_from_biometric_management' } });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      setNotice('Enrollment revoked.');
      await refreshAll();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Revocation failed.');
    } finally {
      setBusy(false);
    }
  };

  const openEvidence = async (...paths: Array<string | null | undefined>) => {
    setReviewPhotoUrl(null);
    setNotice(null);
    const storagePath = attendanceEvidencePath(...paths);
    if (!storagePath) return setNotice('No private biometric evidence photo is attached to this review record.');
    const { data, error } = await supabase.storage.from(ATTENDANCE_EVIDENCE_BUCKET).createSignedUrl(storagePath, 60 * 5);
    if (error || !data?.signedUrl) {
      const missing = error?.message?.toLowerCase().includes('object not found') || error?.message?.toLowerCase().includes('not found');
      return setNotice(missing ? 'Evidence file was not found in private storage. The review record is preserved, but the original upload may have failed or the object path is stale.' : error?.message ?? 'Could not open private biometric evidence.');
    }
    setReviewPhotoUrl(data.signedUrl);
  };

  const beginEnrollmentFromPendingFace = (row: any, mode: 'existing' | 'new') => {
    setSelectedPendingCaptureId(row.id);
    setActiveView('guards');
    setEnrollmentMode(mode);
    setCaptureHistoryFilter('pending');
    setSelectedCaptureSampleIds((current) => current.includes(row.id) ? current : [...current, row.id].slice(0, 6));
    if (mode === 'existing') setNotice('Pending face selected as an enrollment sample. Choose the confirmed guard, then select at least one more supervised sample.');
    else setNotice('Pending face selected as an enrollment sample. Register the confirmed guard first, then select additional supervised samples.');
  };

  const updatePendingFaceReview = async (row: any, reviewOutcome: 'quality_rejected' | 'ignore', reason: string) => {
    setPendingActionId(row.id);
    setNotice(null);
    try {
      const client = supabase as any;
      const { error } = await client.from('biometric_test_captures').update({ review_outcome: reviewOutcome, notes: reason, labeled_at: new Date().toISOString() }).eq('id', row.id);
      if (error) throw error;
      if (selectedPendingCaptureId === row.id) setSelectedPendingCaptureId('');
      await testCaptures.refetch();
      setNotice(reviewOutcome === 'quality_rejected' ? 'Retake required has been recorded for this pending face.' : 'Pending face dismissed. Original capture history is preserved.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not update pending face review.');
    } finally {
      setPendingActionId(null);
    }
  };

  return <div className='space-y-4 text-sm'>
    <div>
      <p className='text-[11px] font-black uppercase tracking-[0.14em] text-cyan-300'>TTECH | MX PATROL</p>
      <h3 className='mt-1 text-lg font-black uppercase tracking-[0.08em] text-white'>Biometric Management</h3>
      <p className='mt-1 text-xs text-slate-400'>Connected to the existing TTECH native enrollment, test capture, attendance and review tables. Automatic attendance approval remains disabled.</p>
    </div>
    <MetricGrid items={overview} />
    <div className='flex flex-wrap gap-2'>
      {[['guards', 'Guards'], ['captures', 'Captures'], ['attendance', 'Attendance']].map(([key, label]) => <button key={key} type='button' onClick={() => setActiveView(key as any)} className={(activeView === key ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100' : 'border-white/10 bg-black/20 text-slate-300') + ' rounded-full border px-3 py-1.5 text-xs font-black uppercase tracking-[0.1em]'}>{label}</button>)}
      <button type='button' onClick={() => setActiveView('testing')} className={(activeView === 'testing' ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100' : 'border-white/10 bg-black/20 text-slate-300') + ' rounded-full border px-3 py-1.5 text-xs font-black uppercase tracking-[0.1em]'}>Testing / Diagnostics</button>
    </div>
    {notice ? <p className='rounded-lg border border-cyan-400/20 bg-cyan-400/10 p-3 text-xs text-cyan-100'>{notice}</p> : null}
    {activeView === 'guards' ? <section className='space-y-3 rounded-xl border border-white/10 bg-black/20 p-3'>
      <div><b className='text-cyan-200'>Guard Enrollment</b><p className='mt-1 text-xs text-slate-400'>Facial Enrollment registers or re-enrolls a guard identity. It creates biometric templates only after backend confirmation and never creates attendance records.</p></div>
      <div className='flex flex-wrap gap-2'>
        <button type='button' onClick={() => setEnrollmentMode('new')} className={(enrollmentMode === 'new' ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100' : 'border-white/10 bg-black/20 text-slate-300') + ' rounded-full border px-3 py-1.5 text-xs font-black uppercase tracking-[0.1em]'}>Register New Guard</button>
        <button type='button' onClick={() => setEnrollmentMode('existing')} className={(enrollmentMode === 'existing' ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100' : 'border-white/10 bg-black/20 text-slate-300') + ' rounded-full border px-3 py-1.5 text-xs font-black uppercase tracking-[0.1em]'}>Select Existing Guard</button>
      </div>
      {enrollmentMode === 'new' ? <div className='grid gap-2 rounded-lg border border-cyan-400/15 bg-slate-950/45 p-3 md:grid-cols-2'>
        <label className='space-y-1 text-xs text-slate-300'>Full name<input type='text' value={newGuard.fullName} onChange={(event) => setNewGuard((prev) => ({ ...prev, fullName: event.target.value }))} className='w-full rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-300/60' placeholder='Guard full name' /></label>
        <label className='space-y-1 text-xs text-slate-300'>Employee number<input type='text' value={newGuard.employeeNumber} onChange={(event) => setNewGuard((prev) => ({ ...prev, employeeNumber: event.target.value }))} className='w-full rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-300/60' placeholder='Employee number' /></label>
        <div className='rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-400'><span className='block uppercase tracking-[0.12em] text-slate-500'>Assigned company</span><b className='text-slate-200'>{companyId ? 'Current company' : 'Select company/site first'}</b></div>
        <div className='rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-400'><span className='block uppercase tracking-[0.12em] text-slate-500'>Assigned site</span><b className='text-slate-200'>{siteId ? site : 'Company-level guard'}</b><span className='ml-2 text-emerald-300'>Active</span></div>
        <button type='button' disabled={busy || !companyId} onClick={createBiometricGuard} className='rounded-lg bg-cyan-400 px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-black disabled:opacity-50 md:col-span-2'>{busy ? 'Registering...' : 'Next: Facial Enrollment'}</button>
      </div> : null}
      {enrollmentMode === 'existing' ? <div className='grid gap-2 md:grid-cols-[1fr_auto]'>
        <select value={selectedGuardId} onChange={(event) => setSelectedGuardId(event.target.value)} className='rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-white'>
          <option value=''>Select guard</option>
          {guardRows.map((guard) => <option key={guard.id} value={guard.id}>{guard.full_name ?? guard.badge_number ?? guard.id} - {guard.badge_number ?? 'no employee number'} - {guard.biometric_enrollment_status ?? 'not_enrolled'}</option>)}
        </select>
        <span className='rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-400'>{selectedGuardId ? 'Ready for facial samples' : 'Choose a guard'}</span>
        {guardRows.length === 0 ? <p className='rounded-lg border border-amber-400/20 bg-amber-400/10 p-2 text-xs text-amber-100 md:col-span-2'>No registered guards are available for this company/site. Use Register New Guard first.</p> : null}
      </div> : null}
      <div className='space-y-3 rounded-lg border border-cyan-400/15 bg-slate-950/35 p-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <b className='text-xs uppercase tracking-[0.12em] text-cyan-200'>Facial Samples</b>
          <span className='text-xs text-slate-400'>{selectedCaptureRows.length} RG360 selected / {sampleFiles.length} uploaded</span>
        </div>
        <p className='text-xs text-slate-400'>Use the Captures tab to choose verified RG360 photographs, or upload 2-6 supervised JPEG samples here. MX Patrol will not enroll a guard from evidence that has no visible private preview.</p>
        {selectedCaptureRows.length ? <div className='grid gap-2 md:grid-cols-2'>{selectedCaptureRows.map((row) => <div key={row.id} className='grid grid-cols-[72px_1fr_auto] items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/10 p-2 text-xs'>
          <span className='h-16 overflow-hidden rounded-md border border-white/10 bg-black/30'>{pendingEvidenceUrls[row.id] ? <img src={pendingEvidenceUrls[row.id]} alt='Selected RG360 enrollment sample' className='h-full w-full object-cover' /> : <span className='flex h-full items-center justify-center px-1 text-center text-[9px] text-amber-200'>PHOTO UNAVAILABLE - RETAKE REQUIRED</span>}</span>
          <span className='min-w-0'><b className='block truncate text-slate-100'>{row.device_identifier ?? 'RG360'} - {row.sites?.name ?? site}</b><span className='block text-slate-400'>{assistantDate(row.captured_at)} {assistantTime(row.captured_at)}</span><span className='block text-emerald-200'>Selected for enrollment</span></span>
          <button type='button' onClick={() => setSelectedCaptureSampleIds((current) => current.filter((id) => id !== row.id))} className='rounded-md border border-white/10 px-2 py-1 font-bold text-slate-200'>Remove</button>
        </div>)}</div> : <p className='rounded-lg border border-white/10 bg-black/20 p-2 text-xs text-slate-500'>No RG360 captures selected. Open Captures to review evidence first.</p>}
        {enrollmentMode === 'new' ? <p className='rounded-lg border border-amber-400/20 bg-amber-400/10 p-2 text-xs text-amber-100'>Step 1: save the guard with Next: Facial Enrollment. Step 2: select or upload 2-6 supervised samples and press Register Facial Biometric.</p> : null}
        {enrollmentMode === 'existing' && selectedGuardId && enrollmentSampleCount > 0 && enrollmentSampleCount < 2 ? <p className='rounded-lg border border-amber-400/20 bg-amber-400/10 p-2 text-xs text-amber-100'>At least two supervised samples are required. Add one more RG360 capture or uploaded photograph before submitting.</p> : null}
        <div className='grid gap-2 md:grid-cols-[1fr_auto]'>
          <input ref={sampleInputRef} type='file' accept='image/jpeg,image/jpg' multiple onChange={(event) => setSampleFiles(Array.from(event.target.files ?? []).slice(0, 6))} className='rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 file:mr-3 file:rounded-md file:border-0 file:bg-cyan-400 file:px-2 file:py-1 file:text-xs file:font-bold file:text-black' />
          <button type='button' disabled={busy || enrollmentMode === 'new' || !selectedGuardId || enrollmentSampleCount < 2} onClick={enrollGuard} className='rounded-lg bg-cyan-400 px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-black disabled:opacity-50'>{busy ? 'Registering...' : enrolledGuardIds.has(String(selectedGuardId)) ? 'Re-enroll Facial Biometric' : 'Register Facial Biometric'}</button>
        </div>
      </div>
      <div className='grid gap-3 lg:grid-cols-2'>
        <div className='space-y-2'>
          <b className='text-xs uppercase tracking-[0.12em] text-amber-200'>Pending Enrollment</b>
          {pendingEnrollmentGuards.length === 0 ? <p className='text-xs text-slate-400'>No guards are waiting for facial enrollment.</p> : pendingEnrollmentGuards.slice(0, 12).map((guard) => <button key={guard.id} type='button' onClick={() => { setSelectedGuardId(String(guard.id)); setEnrollmentMode('existing'); setNotice('Pending guard selected. Upload supervised facial samples to complete enrollment.'); }} className='flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/15 bg-slate-950/45 p-3 text-left text-xs'>
            <span><b className='text-white'>{guard.full_name ?? 'Unnamed guard'}</b><span className='ml-2 text-slate-400'>{guard.badge_number ?? 'no employee number'}</span></span>
            <span className='text-amber-200'>Facial enrollment required</span>
          </button>)}
        </div>
        <div className='space-y-2'>
          <b className='text-xs uppercase tracking-[0.12em] text-emerald-200'>Enrolled Guards</b>
          {activeEnrollmentRows.length === 0 ? <p className='text-xs text-slate-400'>No active biometric enrollments found.</p> : activeEnrollmentRows.slice(0, 12).map((row) => {
            const guard = guardById.get(String(row.guard_id));
            return <div key={row.id} className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/55 p-3 text-xs'>
              <span><b className='text-white'>{guard?.full_name ?? String(row.guard_id).slice(0, 8)}</b><span className='ml-2 text-slate-400'>{row.provider_name} · {row.sample_count ?? 0} samples · {row.enrollment_status}</span></span>
              <span className='flex flex-wrap gap-2'>
                <button type='button' disabled={busy} onClick={() => { setSelectedGuardId(String(row.guard_id)); setEnrollmentMode('existing'); setNotice('Guard selected for re-enrollment. Upload fresh supervised samples.'); }} className='rounded-md border border-cyan-400/30 px-2 py-1 font-bold text-cyan-200'>Re-enroll</button>
                <button type='button' disabled={busy} onClick={() => revokeEnrollment(String(row.id))} className='rounded-md border border-rose-400/30 px-2 py-1 font-bold text-rose-200'>Revoke</button>
              </span>
            </div>;
          })}
        </div>
      </div>
    </section> : null}
    {activeView === 'captures' ? <section className='space-y-3 rounded-xl border border-cyan-400/15 bg-black/20 p-3'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div><b className='text-cyan-200'>Capture Inbox</b><p className='mt-1 text-xs text-slate-400'>One supervisor inbox for RG360 facial photographs. Missing photographs are retake required and cannot be used for enrollment.</p></div>
        <span className='rounded-full border border-cyan-400/25 px-2 py-1 text-xs font-black text-cyan-100'>{captureInboxRows.length} Shown</span>
      </div>
      <div className='flex flex-wrap gap-2'>
        {[['pending', 'Pending'], ['enrollment_used', 'Used for Enrollment'], ['dismissed', 'Dismissed'], ['retake_required', 'Retake Required']].map(([key, label]) => <button key={key} type='button' onClick={() => setCaptureHistoryFilter(key as BiometricCaptureHistoryFilter)} className={(captureHistoryFilter === key ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100' : 'border-white/10 bg-black/20 text-slate-300') + ' rounded-full border px-2 py-1 text-[11px] font-black uppercase tracking-[0.08em]'}>{label}</button>)}
      </div>
      {captureInboxRows.length === 0 ? <p className='text-xs text-slate-400'>No RG360 biometric captures match this view.</p> : <div className='grid gap-3 lg:grid-cols-2'>
        {captureInboxRows.slice(0, 10).map((row, index) => {
          const previewAvailable = Boolean(pendingEvidenceUrls[row.id]);
          const eligible = isEligibleEnrollmentCapture(row) && previewAvailable;
          const selected = selectedCaptureSampleIds.includes(String(row.id));
          const status = !previewAvailable ? 'PHOTO UNAVAILABLE - RETAKE REQUIRED' : enrollmentCaptureLabel(row);
          return <button key={row.id} type='button' onClick={() => { setSelectedPendingCaptureId(String(row.id)); setReviewPhotoUrl(pendingEvidenceUrls[row.id] ?? null); setEvidencePreviewError(pendingEvidenceUrls[row.id] ? null : 'PHOTO UNAVAILABLE - RETAKE REQUIRED. Click Open Evidence to retry signed access or request a retake.'); }} className={(selectedPendingCaptureId === row.id ? 'border-cyan-300/60 bg-cyan-400/10' : selected ? 'border-emerald-300/50 bg-emerald-400/10' : eligible ? 'border-white/10 bg-slate-950/45' : 'border-amber-400/20 bg-amber-400/5') + ' grid grid-cols-[96px_1fr] gap-3 rounded-xl border p-3 text-left text-xs'}>
            <span className='h-24 overflow-hidden rounded-lg border border-white/10 bg-black/30'>{previewAvailable ? <img src={pendingEvidenceUrls[row.id]} alt='Biometric capture evidence preview' className='h-full w-full object-cover' loading='lazy' /> : <span className='flex h-full items-center justify-center px-2 text-center text-[10px] text-amber-200'>PHOTO UNAVAILABLE<br />RETAKE REQUIRED</span>}</span>
            <span className='min-w-0 space-y-1'>
              <b className='block truncate text-cyan-100'>Capture #{String(index + 1).padStart(3, '0')}</b>
              <span className='block text-slate-400'>{row.device_identifier ?? 'RG360'} - {row.sites?.name ?? site}</span>
              <span className='block text-slate-400'>{assistantDate(row.captured_at)} {assistantTime(row.captured_at)}</span>
              <span className={eligible ? 'block text-emerald-200' : 'block text-amber-200'}>{status}</span>
              <span className='block text-slate-500'>Quality: {row.image_quality_status ?? 'unknown'} - Review: {biometricCaptureLifecycleLabel(row)}</span>
            </span>
          </button>;
        })}
      </div>}
      {selectedInboxCapture ? <div className='space-y-3 rounded-xl border border-cyan-400/20 bg-slate-950/50 p-3 text-xs'>
        <div className='flex flex-wrap items-start justify-between gap-2'>
          <div><b className='text-cyan-100'>Capture Detail</b><p className='mt-1 text-slate-400'>{selectedInboxCapture.device_identifier ?? 'RG360'} - {selectedInboxCapture.sites?.name ?? site} - {assistantDate(selectedInboxCapture.captured_at)} {assistantTime(selectedInboxCapture.captured_at)}</p></div>
          <button type='button' onClick={() => { setSelectedPendingCaptureId(''); setEvidencePreviewError(null); }} className='rounded-md border border-white/10 px-2 py-1 font-bold text-slate-200'>Close</button>
        </div>
        {reviewPhotoUrl ? <img src={reviewPhotoUrl} alt='Selected private biometric evidence' className='max-h-72 rounded-lg border border-white/10 object-contain' /> : <p className='rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 font-bold text-amber-100'>{evidencePreviewError ?? 'PHOTO UNAVAILABLE - RETAKE REQUIRED. This capture cannot be enrolled until private evidence opens successfully.'}</p>}
        <div className='grid gap-2 rounded-lg border border-white/10 bg-black/20 p-3 sm:grid-cols-2'>
          <span><b className='text-slate-200'>Overall status</b><br /><span className={isEligibleEnrollmentCapture(selectedInboxCapture) && reviewPhotoUrl ? 'text-emerald-200' : 'text-amber-200'}>{reviewPhotoUrl ? enrollmentCaptureLabel(selectedInboxCapture) : 'Retake Required'}</span></span>
          <span><b className='text-slate-200'>Technical result</b><br /><span className='text-slate-400'>{pendingFaceStatus(selectedInboxCapture)}</span></span>
          <span><b className='text-slate-200'>Quality</b><br /><span className='text-slate-400'>{selectedInboxCapture.image_quality_status ?? 'unknown'}</span></span>
          <span><b className='text-slate-200'>Lifecycle</b><br /><span className='text-slate-400'>{biometricCaptureLifecycleLabel(selectedInboxCapture)}</span></span>
        </div>
        <div className='grid gap-2 sm:grid-cols-2'>
          <button type='button' onClick={() => beginEnrollmentFromPendingFace(selectedInboxCapture, 'existing')} className='rounded-lg border border-cyan-400/30 px-3 py-2 font-bold text-cyan-200'>Existing Guard / Select Guard</button>
          <button type='button' onClick={() => beginEnrollmentFromPendingFace(selectedInboxCapture, 'new')} className='rounded-lg border border-emerald-400/30 px-3 py-2 font-bold text-emerald-200'>Register New Guard</button>
          <button type='button' onClick={() => openEvidence(biometricCaptureEvidencePath(selectedInboxCapture))} className='rounded-lg border border-white/10 px-3 py-2 font-bold text-slate-200'>Open Evidence</button>
          <button type='button' disabled={pendingActionId === selectedInboxCapture.id} onClick={() => updatePendingFaceReview(selectedInboxCapture, 'quality_rejected', 'Retake required from unified Capture Inbox review.')} className='rounded-lg border border-amber-400/30 px-3 py-2 font-bold text-amber-200 disabled:opacity-50'>Request Retake</button>
          <button type='button' disabled={pendingActionId === selectedInboxCapture.id} onClick={() => updatePendingFaceReview(selectedInboxCapture, 'ignore', window.prompt('Dismiss reason for this capture?') || 'Dismissed from unified Capture Inbox review.')} className='rounded-lg border border-rose-400/30 px-3 py-2 font-bold text-rose-200 disabled:opacity-50 sm:col-span-2'>Dismiss with Reason</button>
        </div>
        <p className='text-[11px] text-slate-500'>Actions are only available in this detail view. The original RG360 capture and audit history remain preserved.</p>
      </div> : null}
    </section> : null}
    {activeView === 'testing' ? <section className='space-y-2 rounded-xl border border-white/10 bg-black/20 p-3'>
      <b className='text-cyan-200'>Biometric Testing</b>
      {testRows.length === 0 ? <p className='text-xs text-slate-400'>No RG360 biometric test captures yet.</p> : testRows.slice(0, 14).map((row) => <div key={row.id} className='grid gap-2 rounded-lg border border-white/10 bg-slate-950/55 p-3 text-xs md:grid-cols-[1.2fr_1fr_1fr_1fr]'>
        <span><b>{row.test_capture_identifier}</b><br /><span className='text-slate-500'>{assistantDate(row.captured_at)} {assistantTime(row.captured_at)}</span></span>
        <span>Candidate<br /><b className='text-cyan-200'>{row.candidate_guard_id ? String(row.candidate_guard_id).slice(0, 8) : 'none'}</b></span>
        <span>Score<br /><b>{row.similarity_score == null ? '-' : Number(row.similarity_score).toFixed(3)}</b></span>
        <span>Status<br /><b>{String(row.outcome_status ?? 'review_required').replace(/_/g, ' ')}</b></span>
      </div>)}
    </section> : null}
    {activeView === 'attendance' ? <section className='space-y-2 rounded-xl border border-white/10 bg-black/20 p-3'>
      <b className='text-cyan-200'>Attendance Attempts</b>
      {attendanceRows.length === 0 ? <p className='text-xs text-slate-400'>No attendance attempts found.</p> : attendanceRows.slice(0, 14).map((row) => <div key={row.id} className='grid gap-2 rounded-lg border border-white/10 bg-slate-950/55 p-3 text-xs md:grid-cols-[1fr_1fr_1fr_1fr]'>
        <span><b>{row.guards?.full_name ?? String(row.guard_id ?? 'Unknown').slice(0, 8)}</b><br /><span className='text-slate-500'>{row.sites?.name ?? site}</span></span>
        <span>{row.event_type}<br /><b>{assistantDate(row.captured_at)} {assistantTime(row.captured_at)}</b></span>
        <span>Device<br /><b>{row.device_identifier}</b></span>
        <span>Verification<br /><b className={row.verification_status === 'verified' ? 'text-emerald-200' : 'text-amber-200'}>{String(row.verification_status).replace(/_/g, ' ')}</b></span>
      </div>)}
      <div className='mt-3 space-y-2 rounded-xl border border-white/10 bg-black/20 p-3'>
        <b className='text-cyan-200'>Supervisor Reviews</b>
        {reviewRows.length === 0 ? <p className='text-xs text-slate-400'>No pending biometric attendance reviews.</p> : reviewRows.slice(0, 8).map((row) => <div key={row.id} className='flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-slate-950/55 p-3 text-xs'>
          <span><b>{row.guards?.full_name ?? String(row.guard_id ?? 'Unknown').slice(0, 8)}</b><span className='ml-2 text-slate-400'>{row.device_identifier} - {String(row.verification_status).replace(/_/g, ' ')}</span></span>
          <button type='button' onClick={() => { setActiveView('captures'); openEvidence(row.photo_reference, row.provider_result?.evidence_path); }} className='rounded-md border border-cyan-400/30 px-2 py-1 font-bold text-cyan-200'>Open Evidence</button>
        </div>)}
      </div>
    </section> : null}
  </div>;
}

function BiometricEvaluationPanel({ site }: { site: string }) {
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedGuardByCapture, setSelectedGuardByCapture] = useState<Record<string, string>>({});
  const [outcomeByCapture, setOutcomeByCapture] = useState<Record<string, string>>({});
  const captures = useQuery({
    queryKey: ['biometric_test_captures', site],
    queryFn: async () => {
      const client = supabase as any;
      const { data, error } = await client
        .from('biometric_test_captures')
        .select('id, test_capture_identifier, candidate_guard_id, actual_guard_id, similarity_score, candidate_margin, candidate_count, image_quality_status, outcome_status, review_outcome, processing_duration_ms, captured_at, device_identifier, test_session_id, liveness_status')
        .order('captured_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
  const guards = useQuery({
    queryKey: ['biometric_test_guard_labels'],
    queryFn: async () => {
      const { data, error } = await supabase.from('guards').select('id, full_name, badge_number, biometric_enrollment_status').eq('is_active', true).order('full_name').limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });

  const rows = (captures.data ?? []) as any[];
  const labeled = rows.filter((row) => row.review_outcome && row.review_outcome !== 'unlabeled' && row.review_outcome !== 'ignore');
  const count = Math.max(labeled.length, 1);
  const metric = (name: string) => labeled.filter((row) => row.review_outcome === name).length / count;
  const detectionFailures = rows.filter((row) => ['poor_quality', 'failed'].includes(String(row.outcome_status))).length / Math.max(rows.length, 1);
  const qualityRejected = rows.filter((row) => String(row.image_quality_status) !== 'passed').length / Math.max(rows.length, 1);
  const latencies = rows.map((row) => Number(row.processing_duration_ms)).filter(Number.isFinite).sort((a, b) => a - b);
  const percentile = (p: number) => latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor((latencies.length - 1) * p))] : null;
  const pct = (value: number) => Math.round(value * 1000) / 10 + '%';

  const saveLabel = async (row: any) => {
    const actualGuardId = selectedGuardByCapture[row.id] || row.actual_guard_id || null;
    const reviewOutcome = outcomeByCapture[row.id] || row.review_outcome || 'unlabeled';
    setSavingId(row.id);
    try {
      const client = supabase as any;
      const { error } = await client.from('biometric_test_captures').update({ actual_guard_id: actualGuardId || null, review_outcome: reviewOutcome, labeled_at: new Date().toISOString() }).eq('id', row.id);
      if (error) throw error;
      await captures.refetch();
    } finally {
      setSavingId(null);
    }
  };

  return <div className='space-y-3'>
    <p className='text-slate-300'><b>Biometric Test Evaluation</b> is isolated from live attendance for <b>{site}</b>. Captures remain review-only and never display VERIFIED.</p>
    <div className='grid gap-2 text-xs sm:grid-cols-3'>
      <div className='rounded-lg border border-cyan-400/15 bg-black/20 p-3'><b className='text-cyan-200'>Correct ID rate</b><p className='mt-1 text-lg font-black text-white'>{pct(metric('correct_identification'))}</p></div>
      <div className='rounded-lg border border-rose-400/15 bg-black/20 p-3'><b className='text-rose-200'>False ID rate</b><p className='mt-1 text-lg font-black text-white'>{pct(metric('false_identification'))}</p></div>
      <div className='rounded-lg border border-amber-400/15 bg-black/20 p-3'><b className='text-amber-200'>False rejection</b><p className='mt-1 text-lg font-black text-white'>{pct(metric('false_rejection'))}</p></div>
      <div className='rounded-lg border border-white/10 bg-black/20 p-3'><b className='text-slate-200'>Ambiguous</b><p className='mt-1 text-lg font-black text-white'>{pct(metric('ambiguous'))}</p></div>
      <div className='rounded-lg border border-white/10 bg-black/20 p-3'><b className='text-slate-200'>Detection failure</b><p className='mt-1 text-lg font-black text-white'>{pct(detectionFailures)}</p></div>
      <div className='rounded-lg border border-white/10 bg-black/20 p-3'><b className='text-slate-200'>Quality rejected</b><p className='mt-1 text-lg font-black text-white'>{pct(qualityRejected)}</p></div>
    </div>
    <div className='rounded-lg border border-emerald-400/15 bg-black/20 p-3 text-xs text-slate-300'>
      <b className='text-emerald-200'>Threshold calibration</b>
      <p className='mt-1'>Similarity distributions are recorded as raw capture data. Candidate thresholds and margins can be evaluated here, but production thresholds are not changed automatically.</p>
      <p className='mt-1'>Latency p50: {percentile(0.5) ?? '-'} ms · p95: {percentile(0.95) ?? '-'} ms · labeled captures: {labeled.length} / {rows.length}</p>
    </div>
    <div className='space-y-2'>
      {captures.isLoading ? <p className='text-slate-400'>Loading biometric test captures...</p> : rows.length === 0 ? <p className='text-slate-400'>No RG360 biometric test captures yet. Enable test mode on a paired RG360 and capture with Volume Up.</p> : rows.slice(0, 12).map((row) => <div key={row.id} className='rounded-xl border border-white/10 bg-black/25 p-3 text-xs'>
        <div className='flex flex-wrap items-start justify-between gap-2'>
          <div>
            <b className='text-cyan-200'>{row.test_capture_identifier}</b>
            <p className='text-slate-400'>{row.device_identifier} · {assistantDate(row.captured_at)} {assistantTime(row.captured_at)} · {row.test_session_id ?? 'no session'}</p>
          </div>
          <span className='rounded-full border border-cyan-400/20 px-2 py-1 font-bold uppercase text-cyan-200'>{String(row.outcome_status).replace(/_/g, ' ')}</span>
        </div>
        <div className='mt-2 grid gap-2 sm:grid-cols-4'>
          <span>Candidate: <b>{row.candidate_guard_id ? String(row.candidate_guard_id).slice(0, 8) : 'none'}</b></span>
          <span>Similarity: <b>{row.similarity_score == null ? '-' : Number(row.similarity_score).toFixed(3)}</b></span>
          <span>Quality: <b>{row.image_quality_status ?? '-'}</b></span>
          <span>Duration: <b>{row.processing_duration_ms ?? '-'} ms</b></span>
        </div>
        <div className='mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]'>
          <select value={selectedGuardByCapture[row.id] ?? row.actual_guard_id ?? ''} onChange={(event) => setSelectedGuardByCapture((current) => ({ ...current, [row.id]: event.target.value }))} className='rounded-lg border border-white/10 bg-slate-950/80 px-2 py-2 text-white'>
            <option value=''>Actual identity unknown</option>
            {(guards.data ?? []).map((guard: any) => <option key={guard.id} value={guard.id}>{guard.full_name ?? guard.badge_number ?? guard.id}</option>)}
          </select>
          <select value={outcomeByCapture[row.id] ?? row.review_outcome ?? 'unlabeled'} onChange={(event) => setOutcomeByCapture((current) => ({ ...current, [row.id]: event.target.value }))} className='rounded-lg border border-white/10 bg-slate-950/80 px-2 py-2 text-white'>
            <option value='unlabeled'>Unlabeled</option>
            <option value='correct_identification'>Correct identification</option>
            <option value='false_identification'>False identification</option>
            <option value='false_rejection'>False rejection</option>
            <option value='ambiguous'>Ambiguous</option>
            <option value='face_detection_failed'>Face detection failed</option>
            <option value='quality_rejected'>Quality rejected</option>
            <option value='spoof_test'>Spoof / replay test</option>
            <option value='ignore'>Ignore</option>
          </select>
          <button type='button' disabled={savingId === row.id} onClick={() => saveLabel(row)} className='rounded-lg border border-cyan-400/30 px-3 py-2 font-bold text-cyan-200 disabled:opacity-50'>{savingId === row.id ? 'Saving...' : 'Save Label'}</button>
        </div>
      </div>)}
    </div>
    <p className='text-xs text-slate-500'>Liveness limitation: printed-photo and phone-screen replay tests must be labeled by authorized testers. The current still-image heuristic is research-only.</p>
  </div>;
}

// Datalogs go straight into the Datalog Report: this is a read-only list with no review step.
function CurrentDatalogEntries({ rows, total, periodLabel, showDate, deviceName }: { rows: DatalogSubmission[]; total: number; periodLabel: string; showDate: boolean; deviceName: (identifier?: string | null) => string | null }) {
  const entries = rows.map((entry) => {
    const label = String(entry.checkpoints?.data_log_label ?? entry.responses_json?.label ?? 'Datalog');
    const value = String(entry.datalog_value ?? entry.responses_json?.datalog_value ?? '-');
    const when = [showDate ? assistantDate(entry.submitted_at) : null, assistantTime(entry.submitted_at) ?? '--:--'].filter(Boolean).join(' ');
    const scan = entry.scan_logs;
    const gps = scan?.gps_lat != null && scan?.gps_lng != null ? `GPS ${Number(scan.gps_lat).toFixed(5)}, ${Number(scan.gps_lng).toFixed(5)}` : null;
    const details = [deviceName(scan?.device_identifier), gps].filter(Boolean).join(' · ');
    return { label: `${entry.checkpoints?.name ?? 'Checkpoint'} - ${when}`, value: `${label}: ${value}${details ? ` (${details})` : ''}` };
  });
  return <div><MetricGrid items={[['Entries · ' + periodLabel, total], ['Checkpoints', new Set(rows.map((row) => row.checkpoint_id).filter(Boolean)).size]]} />{total > rows.length ? <p className='mt-2 text-xs text-slate-400'>Showing the newest {rows.length} of {total}. The Datalog Report lists every entry.</p> : null}<ReportRows rows={entries} empty={'No Datalog entries captured for this site · ' + periodLabel + '.'} /></div>;
}
function Summary({ devices, alerts, incidents, patrols, scans }: { devices: any[]; alerts: any[]; incidents: any[]; patrols: AssistantPatrolRow[]; scans: any[] }) { return <MetricGrid items={[['Devices Online', devices.filter((row) => row.status === 'online').length], ['Devices Offline', devices.filter((row) => row.status === 'offline').length], ['Active Patrols', patrols.filter((row) => ['active', 'in_progress'].includes(String(row.status))).length], ['Completed', filterPatrols(patrols, 'completed').length], ['Incidents', incidents.length], ['SOS', alerts.filter((row: any) => row.type === 'panic_button' && !row.is_read).length], ['Scans', scans.length]]} />; }
function Attention({ devices, alerts, patrols }: { devices: any[]; alerts: any[]; patrols: AssistantPatrolRow[] }) { return <MetricGrid items={[['Open Alerts', alerts.filter((row: any) => !row.is_read).length], ['SOS Alerts', alerts.filter((row: any) => row.type === 'panic_button').length], ['Offline Devices', devices.filter((row) => row.status === 'offline').length], ['Missed Patrols', filterPatrols(patrols, 'missed').length]]} />; }
function DeviceList({ devices, offlineOnly }: { devices: any[]; offlineOnly?: boolean }) { const rows = offlineOnly ? devices.filter((row) => row.status === 'offline') : devices; if (!rows.length) return <p>{offlineOnly ? 'All devices are online.' : 'No devices found for this site.'}</p>; return <div className='space-y-2'>{rows.slice(0, 10).map((device) => <div key={device.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'><b>{device.device_name ?? device.device_identifier ?? 'Device'}</b><p className='text-slate-400'>{device.device_identifier ? `${device.device_identifier} - ` : ''}{device.status ?? 'unknown'}</p></div>)}</div>; }
function IncidentList({ rows }: { rows: any[] }) {
  const [evidenceFor, setEvidenceFor] = useState<string | null>(null);
  if (!rows.length) return <p>No incidents match this view for the active site.</p>;
  return <div className='space-y-2'>{rows.slice(0, 8).map((incident) => <div key={incident.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'>
    <b>{incident.title ?? incident.incident_type ?? 'Incident'}</b>
    <p className='text-slate-400'>{incident.severity ?? 'normal'} - {incident.resolved ? 'Resolved' : 'Open'} - {assistantDate(incident.created_at) ?? ''}</p>
    <button type='button' className='mt-2 text-xs font-semibold text-cyan-300 underline-offset-2 hover:underline' onClick={() => setEvidenceFor((current) => current === incident.id ? null : incident.id)}>{evidenceFor === incident.id ? 'Hide attached evidence' : 'View attached evidence'}</button>
    {evidenceFor === incident.id ? <div className='mt-2'><IncidentEvidence incidentId={incident.id} companyId={incident.company_id} /></div> : null}
  </div>)}</div>;
}
function DemoCheckpointManagement({ siteId, siteName, initialHistory = false }: { siteId: string | null; siteName: string; initialHistory?: boolean }) {
  const { isPlatformOwner } = usePlatformAdmin();
  const [showHistory, setShowHistory] = useState(initialHistory);
  const [historyPage, setHistoryPage] = useState(0);
  const catalog = useQuery({
    queryKey: ['assistant_demo_checkpoints', DEMO_COMPANY_ID, siteId],
    enabled: isPlatformOwner,
    queryFn: async () => {
      let query = supabase.from('checkpoints').select('id, name, location_lat, location_lng', { count: 'exact' }).eq('company_id', DEMO_COMPANY_ID);
      if (siteId) query = query.eq('site_id', siteId);
      const { data, error, count } = await query.order('sort_order').order('id').limit(200);
      if (error) throw error;
      if ((count ?? 0) > (data?.length ?? 0)) throw new Error('This view exceeds the relocation limit. Select a single site to continue.');
      return data ?? [];
    },
  });
  const history = useQuery({
    queryKey: ['assistant_demo_location_history', DEMO_COMPANY_ID, siteId, historyPage],
    enabled: isPlatformOwner && showHistory,
    queryFn: async () => {
      let query = supabase.from('checkpoint_audit_logs').select('id, checkpoint_id, created_at, previous_values, new_values, checkpoints(name)', { count: 'exact' })
        .eq('company_id', DEMO_COMPANY_ID).eq('action', 'demo_location_updated');
      if (siteId) query = query.eq('site_id', siteId);
      const { data, error, count } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).range(historyPage * 20, historyPage * 20 + 19);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
  });
  if (!isPlatformOwner) return <p>Only platform owners can manage demonstration checkpoint locations.</p>;
  const coordinateText = (value: unknown) => {
    const coords = value as { location_lat?: number; location_lng?: number } | null;
    return coords?.location_lat != null && coords?.location_lng != null ? `${coords.location_lat}, ${coords.location_lng}` : 'Not recorded';
  };
  return <section className='space-y-3 rounded-xl border border-cyan-400/30 bg-slate-950/70 p-3'>
    <p className='font-bold text-cyan-200'>Demo Checkpoint Management</p>
    <p className='text-xs text-slate-400'>MonitorMax · {siteName}</p>
    <p className='text-xs text-slate-300'>Capture GPS on this phone or computer at the demonstration venue, then review and confirm. Registrations and past scans stay unchanged.</p>
    {catalog.isLoading ? <p>Loading demonstration checkpoints...</p> : catalog.isError ? <p role='alert'>{catalog.error.message}</p> : <div className='flex flex-wrap gap-2'>
      <DemoLocationDialog checkpoints={catalog.data ?? []} triggerLabel='Relocate all demo checkpoints' selectAllOnOpen />
      <DemoLocationDialog checkpoints={catalog.data ?? []} triggerLabel='Update individual checkpoint location' />
    </div>}
    <Button variant='outline' onClick={() => setShowHistory((value) => !value)}>{showHistory ? 'Hide previous locations' : 'View previous locations'}</Button>
    {showHistory && <div className='space-y-2'>
      {history.isLoading ? <p>Loading previous locations...</p> : history.isError ? <p role='alert'>Previous locations could not be loaded: {history.error.message}</p> : !history.data?.rows.length ? <p>No previous location changes are visible for this site.</p> : history.data.rows.map((row) => <div key={row.id} className='rounded-lg border border-white/10 p-2 text-xs'>
        <b>{row.checkpoints?.name ?? row.checkpoint_id ?? 'Checkpoint'}</b>
        <p>{assistantDate(row.created_at)} · {assistantTime(row.created_at)}</p>
        <p>Previous: {coordinateText(row.previous_values)}</p><p>New: {coordinateText(row.new_values)}</p>
      </div>)}
      <div className='flex items-center gap-2'>
        <Button size='sm' variant='outline' disabled={historyPage === 0 || history.isFetching} onClick={() => setHistoryPage((page) => page - 1)}>Previous changes</Button>
        <span className='text-xs'>Page {historyPage + 1}</span>
        <Button size='sm' variant='outline' disabled={history.isFetching || (historyPage + 1) * 20 >= (history.data?.total ?? 0)} onClick={() => setHistoryPage((page) => page + 1)}>Next changes</Button>
      </div>
    </div>}
  </section>;
}

function CheckpointList({ rows }: { rows: any[] }) { if (!rows.length) return <p>No checkpoints match this view for the active site.</p>; return <div className='space-y-2'>{rows.slice(0, 12).map((row) => <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'><b>{row.name}</b><p className='text-slate-400'>NFC: {row.nfc_tag_id ? 'Assigned' : 'Awaiting assignment'}</p></div>)}</div>; }

function drilldownLateMinutes(row: AssistantPatrolRow): number | null {
  if (!row.scheduled_start || !row.actual_start) return null;
  const diff = new Date(row.actual_start).getTime() - new Date(row.scheduled_start).getTime();
  if (!Number.isFinite(diff) || diff <= 0) return null;
  return Math.round(diff / 60000);
}

function PatrolSessionDrilldown({ rows, kind }: { rows: AssistantPatrolRow[]; kind: 'late' | 'missed' }) {
  const statuses = PATROL_STATUS_GROUPS[kind] as readonly string[];
  const selected = rows
    .filter((row) => statuses.includes(String(row.status)))
    .sort((a, b) => String(a.patrol_name ?? 'Patrol').localeCompare(String(b.patrol_name ?? 'Patrol')) || new Date(a.scheduled_start ?? 0).getTime() - new Date(b.scheduled_start ?? 0).getTime());

  if (!selected.length) {
    const empty = kind === 'late' ? 'No late patrol sessions found for the selected period.' : 'No missed patrol sessions found for the selected period.';
    return <div><p className='text-slate-300'>Period: Today</p><p className='mt-3'>{empty}</p><p className='mt-3 text-slate-400'>Type back to return.</p></div>;
  }

  const patrolNames = Array.from(new Set(selected.map((row) => row.patrol_name ?? 'Patrol')));
  return <div className='space-y-4'>
    <p className='text-slate-300'>Period: Today</p>
    {patrolNames.map((patrol) => {
      const patrolRows = selected.filter((row) => (row.patrol_name ?? 'Patrol') === patrol);
      return <div key={patrol} className='space-y-2'>
        <p className='font-bold text-emerald-300'>{patrol}</p>
        {patrolRows.map((row) => {
          const scheduled = assistantTime(row.scheduled_start) ?? 'Unknown time';
          const minutes = drilldownLateMinutes(row);
          const label = kind === 'late'
            ? scheduled + ' session - ' + (minutes == null ? 'Late' : minutes + ' min late')
            : scheduled + ' session - Missed';
          return <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3 font-mono text-sm text-slate-100'>{label}</div>;
        })}
      </div>;
    })}
    <p className='text-slate-400'>Type back to return.</p>
  </div>;
}
function PatrolSessionSummary({ rows, group, site }: { rows: AssistantPatrolRow[]; group: PatrolStatusGroup; site: string }) {
  const sections = summarizePatrolSessions(rows, group);
  const totals = patrolSummaryTotals(sections, group);
  if (!sections.length) {
    const empty = group === 'completed'
      ? 'No completed patrol sessions found for the selected period.'
      : group === 'incomplete'
        ? 'No incomplete patrol sessions.'
        : group === 'late'
          ? 'No late patrol sessions.'
          : 'No missed patrol sessions.';
    return <div><p className='text-slate-300'>Period: Today</p><p className='mt-3'>{empty}</p><p className='mt-3 text-slate-400'>View Reports for detailed session evidence.</p></div>;
  }
  return <div className='space-y-3'>
    <p className='text-slate-300'>Period: Today</p>
    {sections.map((section) => <div key={section.site_id ?? section.site_name} className='space-y-2'>
      {!section.site_id || section.site_name !== site ? <p className='font-bold text-emerald-300'>{section.site_name}</p> : null}
      {section.rows.map((row) => <div key={row.site_id + row.patrol_id} className='flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/70 p-3'>
        <span className='min-w-0 truncate font-bold'>{row.patrol_name}</span>
        <span className='shrink-0 text-sm text-emerald-300'>{patrolStatusSummaryLine(row, group)}</span>
      </div>)}
    </div>)}
    <p className='font-bold text-slate-100'>{group === 'completed' ? 'Total: ' + totals.matching + ' / ' + totals.expected + ' sessions completed' : 'Total ' + group + ' sessions: ' + totals.matching}</p>
    <p className='text-slate-400'>View Reports for detailed session evidence.</p>
  </div>;
}
function PatrolList({ rows, variant }: { rows: AssistantPatrolRow[]; variant?: 'missed' | 'late' | 'incomplete' }) {
  if (!rows.length) return <p>No matching patrols for the active site.</p>;
  return <div className='space-y-2'>{rows.slice(0, 10).map((row) => {
    const view = describePatrol(row);
    return <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'>
      <b>{view.patrol}</b>
      <p className='text-slate-400'>{view.site} - {view.date}</p>
      <p className='text-emerald-200'>Scheduled: {view.scheduledTime}{view.scheduledWindow ? ` (window ${view.scheduledWindow})` : ''}</p>
      <p className='text-slate-300'>Status: {variant === 'missed' ? 'Missed' : view.status}</p>
      {variant === 'late' ? <p className='text-amber-200'>Actual start: {view.actualStart ?? 'not started'}{view.lateBy ? ` - Late by ${view.lateBy}` : ''}</p> : null}
      {variant !== 'missed' ? <p className='text-slate-300'>Checkpoints: {view.checkpoints}{view.missedCheckpoints ? ` - ${view.missedCheckpoints} missed` : ''}</p> : null}
    </div>;
  })}</div>;
}

function MissedCheckpointList({ rows, loading }: { rows: MissedCheckpointRow[]; loading: boolean }) {
  if (loading) return <p>Loading missed checkpoints...</p>;
  if (!rows.length) return <p>No missed checkpoints for the active site.</p>;
  return <div className='space-y-2'>{rows.map((row) => {
    const session = row.patrol_sessions;
    return <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'>
      <b>{row.checkpoints?.name ?? row.checkpoint_name_snapshot ?? 'Checkpoint'}</b>
      <p className='text-slate-400'>Patrol: {session?.patrol_routes?.name ?? 'Session'} - {session?.sites?.name ?? 'Site'}</p>
      <p className='text-slate-300'>{assistantDate(row.scheduled_at ?? session?.scheduled_start) ?? 'Unknown date'} - Expected: {assistantTime(row.scheduled_at ?? session?.scheduled_start) ?? 'Unknown'}</p>
      <p className='text-rose-200'>Status: {String(row.status ?? 'missed')}</p>
    </div>;
  })}</div>;
}

function SavedReports({ jobs, loading }: { jobs: Array<{ id: string; report_type: string; status: string; date_range: string; created_at: string; sites?: { name: string } | null; ai_reports?: { summary_text: string | null; generated_at: string | null } | null }>; loading: boolean }) {
  if (loading) return <p>Loading reports...</p>;
  if (!jobs.length) return <p>No reports have been generated yet. Choose <b>Generate Patrol Report</b> to create one.</p>;
  return <div className='space-y-2'>{jobs.slice(0, 8).map((job) => <div key={job.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'>
    <b>{job.report_type.replace(/_/g, ' ')}</b>
    <p className='text-slate-400'>{job.sites?.name ?? 'All sites'} - {job.date_range} - {job.status}</p>
    <p className='text-slate-400'>{assistantDate(job.ai_reports?.generated_at ?? job.created_at)} {assistantTime(job.ai_reports?.generated_at ?? job.created_at)}</p>
    {job.ai_reports?.summary_text ? <p className='mt-1 text-slate-200'>{job.ai_reports.summary_text.slice(0, 400)}</p> : null}
  </div>)}</div>;
}

function WhatsAppAuthorizationPanel({ rows, users, siteId, loading, onCreate, onRevoke }: { rows: any[]; users: Array<{ id: string; name: string; phone?: string | null; role?: string | null }>; siteId: string | null; loading: boolean; onCreate: (input: { target_user_id?: string; target_user?: string; display_name: string; phone: string; access_type: string }) => Promise<string>; onRevoke: (authorizationId: string) => Promise<string> }) {
  const [userId, setUserId] = useState(users[0]?.id ?? 'manual');
  const selectedUser = users.find((user) => user.id === userId) ?? null;
  const [displayName, setDisplayName] = useState(selectedUser?.name ?? '');
  const [phone, setPhone] = useState(selectedUser?.phone ?? '');
  const [accessType, setAccessType] = useState('user');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const user = users.find((row) => row.id === userId);
    if (!user) return;
    setDisplayName(user.name);
    setPhone(user.phone ?? '');
  }, [userId, users]);

  const create = async () => {
    if (!siteId) return setNotice('Choose a site before authorizing WhatsApp access.');
    if (!displayName.trim()) return setNotice('Choose or type a user name.');
    if (!phone.trim()) return setNotice('Enter the WhatsApp number with country code.');
    setBusy(true);
    setNotice(null);
    try {
      const summary = await onCreate({ target_user_id: selectedUser?.id, target_user: selectedUser?.name ?? displayName.trim(), display_name: displayName.trim(), phone: phone.trim(), access_type: accessType });
      setNotice(summary);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not authorize WhatsApp number.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (row: any) => {
    const label = row.display_name ?? row.masked_phone ?? row.phone ?? 'this number';
    if (!confirm('Revoke WhatsApp access for ' + label + '?')) return;
    setBusy(true);
    setNotice(null);
    try {
      const summary = await onRevoke(String(row.id));
      setNotice(summary);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not revoke WhatsApp access.');
    } finally {
      setBusy(false);
    }
  };

  return <div className='space-y-4'>
    <div className='rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-4'>
      <b>Authorize WhatsApp access</b>
      <div className='mt-3 grid gap-2 md:grid-cols-2'>
        <label className='text-xs text-slate-300'>User
          <select value={userId} onChange={(event) => setUserId(event.target.value)} className='mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2 text-white'>
            <option value='manual'>Manual name</option>
            {users.map((user) => <option key={user.id} value={user.id}>{user.name}{user.role ? ' (' + user.role + ')' : ''}</option>)}
          </select>
        </label>
        <label className='text-xs text-slate-300'>Access
          <select value={accessType} onChange={(event) => setAccessType(event.target.value)} className='mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2 text-white'>
            <option value='user'>User Mode</option>
            <option value='management'>Management Mode</option>
          </select>
        </label>
        <label className='text-xs text-slate-300'>Display name
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} className='mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2 text-white' placeholder='John Doe' />
        </label>
        <label className='text-xs text-slate-300'>WhatsApp number
          <input value={phone} onChange={(event) => setPhone(event.target.value)} className='mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2 text-white' placeholder='+26771234567' />
        </label>
      </div>
      <button type='button' onClick={create} disabled={busy || !siteId} className='mt-3 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-black text-black disabled:opacity-50'>{busy ? 'Working...' : 'Create Link Code'}</button>
      {notice ? <p className='mt-3 text-sm text-emerald-100'>{notice}</p> : null}
    </div>
    <div>
      <b>Authorized numbers</b>
      {loading ? <p className='mt-2 text-slate-400'>Loading WhatsApp authorizations...</p> : !rows.length ? <p className='mt-2 text-slate-400'>No WhatsApp numbers are authorized for this site yet.</p> : <div className='mt-2 space-y-2'>{rows.slice(0, 20).map((row) => <div key={row.id} className='flex flex-col gap-3 rounded-xl border border-white/10 bg-slate-950/70 p-3 md:flex-row md:items-center md:justify-between'><div><b>{row.display_name ?? 'Unknown user'}</b><p className='text-slate-400'>{row.masked_phone ?? row.phone ?? 'Not linked'} - {row.status ?? 'unknown'}{row.access_type ? ' - ' + row.access_type : ''}</p>{row.link_code ? <p className='font-mono text-emerald-200'>Code: {row.link_code}</p> : null}{row.link_code_expires_at ? <p className='text-xs text-slate-500'>Expires: {assistantDate(row.link_code_expires_at)} {assistantTime(row.link_code_expires_at)}</p> : null}</div><button type='button' onClick={() => revoke(row)} disabled={busy || row.status === 'revoked'} className='rounded-lg border border-red-400/30 px-3 py-2 text-sm font-bold text-red-200 disabled:opacity-40'>Revoke</button></div>)}</div>}
    </div>
  </div>;
}
function ConfigList({ kind, siteId }: { kind: 'routes' | 'schedules'; siteId: string | null }) {
  const { data, isLoading } = useQuery({
    queryKey: ['assistant_config', kind, siteId],
    enabled: !!siteId,
    queryFn: async () => {
      const table = kind === 'routes' ? 'patrol_routes' : 'patrol_schedules';
      const columns = kind === 'routes' ? 'id, name, status' : 'id, name, status, start_time, end_time, frequency_type, next_run_at';
      const { data: rows, error } = await supabase.from(table).select(columns).eq('site_id', siteId!).limit(20);
      if (error) throw error;
      return (rows ?? []) as any[];
    },
  });
  if (isLoading) return <p>Loading...</p>;
  if (!data?.length) return <p>Nothing configured for the active site yet.</p>;
  return <div className='space-y-2'>{data.map((row) => <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3'><b>{row.name}</b><p className='text-slate-400'>{row.status ?? 'active'}{row.start_time ? ` - ${row.start_time}${row.end_time ? ` - ${row.end_time}` : ''}` : ''}{row.frequency_type ? ` - ${row.frequency_type}` : ''}</p></div>)}</div>;
}

const PATROL_PERFORMANCE_TITLES: Record<PatrolPerformanceBucket, string> = {
  completed: 'COMPLETED PATROLS',
  late: 'LATE PATROLS',
  incomplete: 'INCOMPLETE PATROLS',
  missed: 'MISSED PATROLS',
};

const PATROL_PERFORMANCE_STYLE: Record<PatrolPerformanceBucket, { label: string; tone: string }> = {
  completed: { label: 'Completed', tone: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' },
  late: { label: 'Late', tone: 'border-yellow-300/40 bg-yellow-300/10 text-yellow-200' },
  incomplete: { label: 'Incomplete', tone: 'border-orange-400/40 bg-orange-400/10 text-orange-200' },
  missed: { label: 'Missed', tone: 'border-rose-400/40 bg-rose-400/10 text-rose-200' },
};

function PatrolPerformancePanel({ rows, loading, period, onOpen }: { rows: AssistantPatrolRow[]; loading: boolean; period: DashboardPeriod; onOpen: (bucket: PatrolPerformanceBucket, rows: AssistantPatrolRow[]) => void }) {
  const { groups, counts, total } = patrolPerformanceInRange(rows, period.fromMs, period.toMs);
  return <div aria-label={'Patrol performance ' + period.label}>
    <div className='flex items-center justify-between gap-2'>
      <p className='mx-rail-heading'>Patrol Performance</p>
      <span className='rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-200'>Total {loading ? '…' : total}</span>
    </div>
    <div className='mt-3 grid grid-cols-4 gap-2'>
      {PATROL_PERFORMANCE_BUCKETS.map((bucket) => (
        <button key={bucket} type='button' onClick={() => onOpen(bucket, groups[bucket])} className={'rounded-lg border px-1 py-2 text-center ' + PATROL_PERFORMANCE_STYLE[bucket].tone}>
          <span className='block text-lg font-bold leading-none'>{loading ? '…' : counts[bucket]}</span>
          <span className='mt-1 block text-[10px] font-semibold uppercase tracking-wide'>{PATROL_PERFORMANCE_STYLE[bucket].label}</span>
        </button>
      ))}
    </div>
  </div>;
}

function PatrolPerformanceList({ rows, bucket, periodLabel }: { rows: AssistantPatrolRow[]; bucket: PatrolPerformanceBucket; periodLabel: string }) {
  if (!rows.length) return <p>No {PATROL_PERFORMANCE_STYLE[bucket].label.toLowerCase()} patrol sessions · {periodLabel}.</p>;
  const sorted = [...rows].sort((a, b) => new Date(a.scheduled_start ?? 0).getTime() - new Date(b.scheduled_start ?? 0).getTime());
  return <div className='space-y-2'>
    <p className='text-slate-300'>Period: {periodLabel} ({sorted.length})</p>
    {sorted.map((row) => <div key={row.id} className='rounded-xl border border-white/10 bg-slate-950/70 p-3 font-mono text-sm text-slate-100'>{patrolHeadline(row)}</div>)}
  </div>;
}
