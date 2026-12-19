import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect } from "react";
import type { Tables } from "@/integrations/supabase/types";
import { useCompanyId } from "@/hooks/usePatrolScanData";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { allDashboardRefreshQueryKeys, realtimeQueryKeys } from "@/lib/dashboardRefresh";

export function useGuards() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["guards"],
    queryFn: async () => {
      const { data, error } = await supabase.from("guards").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data as Tables<"guards">[];
    },
    enabled: !!user,
  });
}

export function useAlerts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["alerts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("alerts")
        .select("*, companies(name), guards(full_name, badge_number), sites(name), checkpoints(name), patrol_sessions(status, patrol_routes(name), patrol_templates(name))")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useScanLogs(siteId = "all") {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["scan_logs", siteId],
    queryFn: async () => {
      let query = supabase
        .from("scan_logs")
        .select("*, sites(name), guards(full_name, badge_number), checkpoints(name)")
        .order("scanned_at", { ascending: false })
        .limit(20);
      if (siteId !== "all") query = query.eq("site_id", siteId);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function usePatrols() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["patrols"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("patrols")
        .select("*, guards(full_name, badge_number)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useDevices(siteId = "all") {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["devices", siteId],
    queryFn: async () => {
      let query = supabase
        .from("devices")
        .select("*, sites(name), guards(full_name, badge_number)")
        .order("last_seen_at", { ascending: false });
      if (siteId !== "all") query = query.eq("site_id", siteId);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useCheckpoints(siteId = "all") {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["checkpoints", siteId],
    queryFn: async () => {
      let query = supabase.from("checkpoints").select("*, sites(name)").order("sort_order");
      if (siteId !== "all") query = query.eq("site_id", siteId);
      const { data, error } = await query;
      if (error) throw error;
      return data as Tables<"checkpoints">[];
    },
    enabled: !!user,
  });
}

export function useIncidents() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["incidents"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("incidents")
        .select("*, guards(full_name, badge_number)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useAIInsights() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["ai_insights"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_insights")
        .select("*")
        .order("created_at", { ascending: false })
        .neq("type", "camera_detection")
        .limit(5);
      if (error) throw error;
      return data as Tables<"ai_insights">[];
    },
    enabled: !!user,
  });
}

export function useRealtimeSubscriptions(selectedCompanyId?: string | null) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userId = user?.id;
  const { data: companyId, isLoading: companyLoading, isError: companyError } = useCompanyId();
  const { isPlatformAdmin, isLoading: platformLoading } = usePlatformAdmin();
  const watchedCompanyId = isPlatformAdmin && selectedCompanyId ? selectedCompanyId : companyId;

  useEffect(() => {
    if (!userId || companyLoading || platformLoading || companyError || (!companyId && !isPlatformAdmin)) return;

    const pending = new Set<string>();
    let timer: number | null = null;
    let subscribed = false;
    const flush = () => {
      timer = null;
      for (const key of pending) void queryClient.invalidateQueries({ queryKey: [key] });
      pending.clear();
    };
    const queue = (keys: string[]) => {
      for (const key of keys) pending.add(key);
      if (timer === null) timer = window.setTimeout(flush, 200);
    };
    const refreshVisible = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (!subscribed) supabase.realtime.connect();
      queue(allDashboardRefreshQueryKeys);
    };

    let channel = supabase.channel(`dashboard-realtime-${userId}`);
    for (const table of Object.keys(realtimeQueryKeys)) {
      const filter = watchedCompanyId ? { filter: `company_id=eq.${watchedCompanyId}` } : {};
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table, ...filter }, () => queue(realtimeQueryKeys[table]));
    }
    channel.subscribe((status) => {
      subscribed = status === "SUBSCRIBED";
      if (subscribed) refreshVisible();
    });

    window.addEventListener("online", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    const interval = window.setInterval(refreshVisible, 30_000);

    return () => {
      window.clearInterval(interval);
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("online", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
      void supabase.removeChannel(channel);
    };
  }, [companyError, companyId, watchedCompanyId, companyLoading, isPlatformAdmin, platformLoading, queryClient, userId]);
}

