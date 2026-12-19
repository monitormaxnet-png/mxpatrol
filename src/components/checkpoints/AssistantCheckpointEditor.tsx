import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, LocateFixed, Pencil, Power } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { GpsCaptureStatus } from "@/components/checkpoints/GpsCaptureStatus";
import { useAuth } from "@/contexts/AuthContext";
import { useGpsCapture } from "@/hooks/useGpsCapture";
import { supabase } from "@/integrations/supabase/client";
import { buildCheckpointPatch, checkpointToForm, type CheckpointEditForm, type EditableCheckpoint } from "@/lib/checkpointEdit";
import { normalizeNfcUid } from "@/lib/nfcUid";

type Row = EditableCheckpoint & { sites?: { name: string } | null };
type SiteOption = { id: string; name: string };

const PAGE_SIZE = 10;
const REFRESH_KEYS = ["checkpoints", "assistant_edit_checkpoints", "assistant_owner_scoped_dashboard", "assistant_demo_checkpoints", "assistant_workflow_options", "scanner-checkpoints"];
const isActive = (cp: Row) => cp.status !== "inactive";

export function AssistantCheckpointEditor({ companyId, siteId, siteName, sites }: {
  companyId: string | null; siteId: string | null; siteName: string; sites: SiteOption[];
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState<CheckpointEditForm | null>(null);
  const [replaceTag, setReplaceTag] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOff, setConfirmOff] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const gps = useGpsCapture();

  const term = search.trim();
  const catalog = useQuery({
    queryKey: ["assistant_edit_checkpoints", companyId, siteId, term, page],
    enabled: !!companyId,
    queryFn: async () => {
      let query = supabase.from("checkpoints")
        .select("id, company_id, name, nfc_tag_id, location_lat, location_lng, site_id, data_log_enabled, data_log_label, status, sites(name)", { count: "exact" })
        .eq("company_id", companyId!);
      if (siteId) query = query.eq("site_id", siteId);
      if (term) query = query.ilike("name", `%${term.replace(/[%_\\]/g, "\\$&")}%`);
      const { data, error, count } = await query.order("name").order("id").range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as Row[], total: count ?? 0 };
    },
  });

  const refresh = () => Promise.all(REFRESH_KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  const audit = (cp: Row, action: string, previous: Record<string, unknown>, next: Record<string, unknown>) =>
    supabase.from("checkpoint_audit_logs").insert({
      company_id: cp.company_id, site_id: cp.site_id ?? null, checkpoint_id: cp.id, action,
      previous_values: previous as never, new_values: next as never, user_id: user?.id ?? null, metadata: { source: "web_assistant" },
    });

  const openEdit = (cp: Row) => { setEditing(cp); setForm(checkpointToForm(cp)); setReplaceTag(false); gps.reset(); };
  const closeEdit = () => { setEditing(null); setForm(null); gps.reset(); };
  const patchForm = (patch: Partial<CheckpointEditForm>) => setForm((cur) => (cur ? { ...cur, ...patch } : cur));

  const captureMyGps = async () => {
    const location = await gps.capture();
    if (location) patchForm({ location_lat: location.lat.toFixed(7), location_lng: location.lng.toFixed(7) });
  };

  const draft = editing && form ? buildCheckpointPatch(editing, form) : null;
  const hasChanges = !!draft && draft.ok === true && Object.keys(draft.patch).length > 0;

  const save = async () => {
    if (!editing || !draft) return;
    if (draft.ok === false) { toast.error(draft.error); return; }
    if (!hasChanges) { toast.info("No changes to save"); return; }
    setSaving(true);
    try {
      if (draft.patch.nfc_tag_id) {
        const { data: others, error: lookupError } = await supabase.from("checkpoints").select("id, name, nfc_tag_id").eq("company_id", editing.company_id).neq("id", editing.id);
        if (lookupError) throw lookupError;
        const duplicate = (others ?? []).find((cp) => normalizeNfcUid(cp.nfc_tag_id) === draft.patch.nfc_tag_id);
        if (duplicate) { toast.error(`This NFC tag is already registered to "${duplicate.name}"`); return; }
      }
      const { data, error } = await supabase.from("checkpoints").update(draft.patch).eq("id", editing.id).eq("company_id", editing.company_id).select("id");
      if (error) throw error;
      if (!data?.length) { toast.error("You do not have permission to change this checkpoint"); return; }
      const { error: auditError } = await audit(editing, "updated", draft.previous, draft.patch);
      if (auditError) toast.warning("Checkpoint updated, but the change record could not be written");
      else toast.success("Checkpoint updated");
      closeEdit();
      await refresh();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      const message = (error as { message?: string } | null)?.message ?? "Unknown error";
      toast.error(code === "23505" ? "This NFC tag is already registered to another checkpoint" : "Checkpoint could not be saved: " + message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (cp: Row) => {
    const next = isActive(cp) ? "inactive" : "active";
    if (next === "inactive" && confirmOff !== cp.id) { setConfirmOff(cp.id); return; }
    setConfirmOff(null);
    setToggling(cp.id);
    const { data, error } = await supabase.from("checkpoints").update({ status: next }).eq("id", cp.id).eq("company_id", cp.company_id).select("id");
    const changed = !error && !!data?.length;
    const auditError = changed ? (await audit(cp, next === "inactive" ? "deactivated" : "activated", { status: cp.status }, { status: next })).error : null;
    setToggling(null);
    if (error) toast.error("Status could not be changed: " + error.message);
    else if (!data?.length) toast.error("You do not have permission to change this checkpoint");
    else {
      const done = next === "inactive" ? "Checkpoint deactivated" : "Checkpoint activated";
      if (auditError) toast.warning(done + ", but the change record could not be written"); else toast.success(done);
      await refresh();
    }
  };

  if (!companyId) return <p>Select a company first.</p>;
  const total = catalog.data?.total ?? 0;
  const rows = catalog.data?.rows ?? [];

  return <section className="space-y-3">
    <p className="text-xs text-slate-300">Edit a checkpoint for <b>{siteName}</b>, or switch it off without losing its scan history, NFC tag or routes. Every change is recorded.</p>
    <Input aria-label="Search checkpoints by name" placeholder="Search by checkpoint name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} className="border-white/10 bg-black/40 text-sm" />
    {catalog.isLoading ? <p>Loading checkpoints...</p>
      : catalog.isError ? <p role="alert">Checkpoints could not be loaded: {catalog.error.message}</p>
      : !rows.length ? <p>{term ? "No checkpoints match this search." : "No checkpoints are available to edit for this site with your account."}</p>
      : <div className="space-y-2">{rows.map((cp) => <div key={cp.id} className="rounded-xl border border-white/10 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <b className="break-words text-white">{cp.name}</b>
            <p className="text-xs text-slate-400">{cp.sites?.name ?? "Unassigned site"} · NFC: {normalizeNfcUid(cp.nfc_tag_id) ? "Assigned" : "Awaiting assignment"} · {isActive(cp) ? "Active" : "Inactive"}</p>
            <p className="font-mono text-[11px] text-slate-500">{cp.location_lat != null && cp.location_lng != null ? `${cp.location_lat}, ${cp.location_lng}` : "Location not set"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" aria-label={`Edit ${cp.name}`} onClick={() => openEdit(cp)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
            <Button size="sm" variant="outline" disabled={toggling !== null} aria-label={`${isActive(cp) ? (confirmOff === cp.id ? "Confirm deactivate" : "Deactivate") : "Activate"} ${cp.name}`} onClick={() => void toggleStatus(cp)}
              className={confirmOff === cp.id ? "border-amber-400/60 text-amber-200" : ""}>
              {toggling === cp.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Power className="h-3.5 w-3.5" />} {isActive(cp) ? (confirmOff === cp.id ? "Confirm deactivate" : "Deactivate") : "Activate"}
            </Button>
          </div>
        </div>
      </div>)}</div>}
    {total > PAGE_SIZE && <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={page === 0 || catalog.isFetching} onClick={() => setPage((p) => p - 1)}>Previous</Button>
      <span className="text-xs">Page {page + 1} of {Math.ceil(total / PAGE_SIZE)}</span>
      <Button size="sm" variant="outline" disabled={catalog.isFetching || (page + 1) * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)}>Next</Button>
    </div>}

    <Dialog open={!!editing} onOpenChange={(next) => { if (!next && !saving) closeEdit(); }}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-1rem)] overflow-y-auto border-white/10 bg-[#050914] text-slate-200 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Checkpoint</DialogTitle>
          <DialogDescription className="text-slate-400">Past scans keep the location and time they were recorded with.</DialogDescription>
        </DialogHeader>
        {editing && form && <div className="space-y-4">
          <div><Label htmlFor="cp-edit-name">Name</Label><Input id="cp-edit-name" value={form.name} onChange={(e) => patchForm({ name: e.target.value })} className="border-white/10 bg-black/40" /></div>
          <div>
            <Label>Site</Label>
            <Select value={form.site_id || "none"} onValueChange={(value) => patchForm({ site_id: value === "none" ? "" : value })}>
              <SelectTrigger aria-label="Site" className="border-white/10 bg-black/40"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">Unassigned</SelectItem>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Location</Label>
              <Button size="sm" variant="outline" disabled={gps.busy || saving} onClick={() => void captureMyGps()}>{gps.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />} Use my GPS</Button>
            </div>
            <GpsCaptureStatus state={gps.state} onRetry={() => void captureMyGps()} />
            <div className="grid gap-2 sm:grid-cols-2">
              <Input type="number" step="any" aria-label="Latitude" placeholder="Latitude" value={form.location_lat} onChange={(e) => patchForm({ location_lat: e.target.value })} className="border-white/10 bg-black/40 font-mono text-xs" />
              <Input type="number" step="any" aria-label="Longitude" placeholder="Longitude" value={form.location_lng} onChange={(e) => patchForm({ location_lng: e.target.value })} className="border-white/10 bg-black/40 font-mono text-xs" />
            </div>
          </div>
          <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><Label>NFC tag</Label><p className="font-mono text-xs text-slate-400">{normalizeNfcUid(editing.nfc_tag_id) || "Awaiting assignment"}</p></div>
              {!replaceTag && <Button size="sm" variant="outline" onClick={() => setReplaceTag(true)}>{normalizeNfcUid(editing.nfc_tag_id) ? "Replace NFC tag" : "Assign NFC tag"}</Button>}
            </div>
            {replaceTag && <>
              <Input aria-label="New NFC tag ID" placeholder="New tag ID, e.g. 04a1b2c3d4e5f6" value={form.nfc_tag_id} onChange={(e) => patchForm({ nfc_tag_id: e.target.value })} className="border-white/10 bg-black/40 font-mono text-xs" />
              <p className="text-xs text-amber-200">Type the ID read from the physical tag. The old tag stops matching this checkpoint as soon as you save.</p>
            </>}
          </div>
          <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between gap-2"><Label htmlFor="cp-edit-datalog">Ask for a datalog entry at this checkpoint</Label><Switch id="cp-edit-datalog" checked={form.data_log_enabled} onCheckedChange={(value) => patchForm({ data_log_enabled: value })} /></div>
            {form.data_log_enabled && <Input aria-label="Datalog label" placeholder="Meter Reading" value={form.data_log_label} onChange={(e) => patchForm({ data_log_label: e.target.value })} className="border-white/10 bg-black/40" />}
          </div>
          {draft?.ok === false && <p role="alert" className="text-xs text-amber-200">{draft.error}</p>}
          <div className="flex gap-2 border-t border-white/10 pt-3">
            <Button variant="outline" className="flex-1" disabled={saving} onClick={closeEdit}>Cancel</Button>
            <Button className="flex-1 bg-emerald-500 text-black hover:bg-emerald-400" disabled={saving || gps.busy || !hasChanges} onClick={() => void save()}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save changes</Button>
          </div>
        </div>}
      </DialogContent>
    </Dialog>
  </section>;
}
