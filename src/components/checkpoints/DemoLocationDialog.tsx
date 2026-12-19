import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, LocateFixed, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { GpsCaptureStatus } from "@/components/checkpoints/GpsCaptureStatus";
import { useGpsCapture } from "@/hooks/useGpsCapture";
import { buildDemoRelocationPayload } from "@/lib/demoCheckpoints";

type DemoCheckpoint = { id: string; name: string; location_lat: number | null; location_lng: number | null };
type Coords = Record<string, { lat: string; lng: string }>;

export function DemoLocationDialog({ checkpoints, triggerLabel = "Update Demo Location", selectAllOnOpen = false }: {
  checkpoints: DemoCheckpoint[]; triggerLabel?: string; selectAllOnOpen?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [coords, setCoords] = useState<Coords>({});
  const [gpsBusy, setGpsBusy] = useState<string | null>(null);
  const [lastCapture, setLastCapture] = useState<{ ids: string[]; busyKey: string } | null>(null);
  const gps = useGpsCapture();
  const [saving, setSaving] = useState(false);

  // A dialog can open before the catalog arrives. Seed late rows without
  // overwriting coordinates the owner has already edited or captured.
  useEffect(() => {
    if (!open) return;
    setCoords((cur) => {
      const missing = checkpoints.filter((cp) => !cur[cp.id]);
      if (!missing.length) return cur;
      return { ...cur, ...Object.fromEntries(missing.map((cp) => [cp.id, {
        lat: cp.location_lat?.toString() ?? "",
        lng: cp.location_lng?.toString() ?? "",
      }])) };
    });
  }, [open, checkpoints]);

  const onOpenChange = (next: boolean) => {
    if (next) {
      gps.reset();
      setLastCapture(null);
      setSelected(new Set(selectAllOnOpen ? checkpoints.map((cp) => cp.id) : []));
      setCoords(Object.fromEntries(checkpoints.map((cp) => [cp.id, { lat: cp.location_lat?.toString() ?? "", lng: cp.location_lng?.toString() ?? "" }])));
    } else {
      gps.reset();
      setGpsBusy(null);
    }
    setOpen(next);
  };
  const toggle = (id: string) => setSelected((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const allSelected = checkpoints.length > 0 && selected.size === checkpoints.length;
  const setCoord = (id: string, key: "lat" | "lng", value: string) => setCoords((cur) => ({ ...cur, [id]: { ...(cur[id] ?? { lat: "", lng: "" }), [key]: value } }));

  const capture = async (ids: string[], busyKey: string) => {
    if (!ids.length) { toast.error("Select at least one demonstration checkpoint"); return; }
    setGpsBusy(busyKey);
    setLastCapture({ ids, busyKey });
    const location = await gps.capture();
    setGpsBusy(null);
    if (!location) return;
    const fix = { lat: location.lat.toFixed(7), lng: location.lng.toFixed(7) };
    setCoords((cur) => ({ ...cur, ...Object.fromEntries(ids.map((id) => [id, fix])) }));
    setSelected((cur) => new Set([...cur, ...ids]));
  };
  const retryCapture = lastCapture ? () => void capture(lastCapture.ids, lastCapture.busyKey) : undefined;
  const draft = buildDemoRelocationPayload([...selected].map((id) => ({ checkpoint_id: id, lat: coords[id]?.lat ?? "", lng: coords[id]?.lng ?? "" })));

  const confirm = async () => {
    const payload = draft;
    if (payload.ok === false) { toast.error(payload.error); return; }
    setSaving(true);
    const { error } = await supabase.rpc("relocate_demo_checkpoints", { p_updates: payload.updates });
    setSaving(false);
    if (error) { toast.error("Location update failed: " + error.message); return; }
    toast.success(`${payload.updates.length} demonstration checkpoint${payload.updates.length === 1 ? "" : "s"} relocated`);
    await Promise.all(["checkpoints", "assistant_owner_scoped_dashboard", "assistant_demo_checkpoints", "assistant_demo_location_history", "scanner-checkpoints"].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] })));

    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" className="border-cyan-400/40 text-cyan-200 hover:bg-cyan-400/10"><LocateFixed className="h-4 w-4" /> {triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-1rem)] overflow-y-auto border-white/10 bg-[#050914] text-slate-200 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Update Demo Location</DialogTitle>
          <DialogDescription className="text-slate-400">Move demonstration checkpoints to this venue. NFC tags, checkpoint records, routes, schedules and past scans are kept. Every change is recorded in the audit log.</DialogDescription>
        </DialogHeader>
        {checkpoints.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 bg-slate-950/60 p-6 text-center text-sm text-slate-400">No demonstration checkpoints yet. Register them with the demo device and its physical NFC tags first.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 p-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(checkpoints.map((cp) => cp.id)))} className="h-4 w-4 accent-emerald-400" />
                Select all ({selected.size}/{checkpoints.length})
              </label>
              <Button size="sm" variant="outline" disabled={gpsBusy !== null || selected.size === 0} onClick={() => void capture([...selected], "bulk")}>
                {gpsBusy === "bulk" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />} Set selected to my current GPS
              </Button>
            </div>
            <GpsCaptureStatus state={gps.state} onRetry={retryCapture} />
            {checkpoints.map((cp) => (
              <div key={cp.id} className={`rounded-xl border p-3 ${selected.has(cp.id) ? "border-emerald-400/40 bg-emerald-400/5" : "border-white/10 bg-slate-950/70"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex min-w-0 items-center gap-2">
                    <input type="checkbox" aria-label={`Select ${cp.name}`} checked={selected.has(cp.id)} onChange={() => toggle(cp.id)} className="h-4 w-4 accent-emerald-400" />
                    <span className="truncate font-black text-white">{cp.name}</span>
                  </label>
                  <Button size="sm" variant="outline" disabled={gpsBusy !== null} onClick={() => void capture([cp.id], cp.id)}>
                    {gpsBusy === cp.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />} Use my GPS
                  </Button>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-500">Current: {cp.location_lat != null && cp.location_lng != null ? `${cp.location_lat}, ${cp.location_lng}` : "not set"}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <Input type="number" step="any" aria-label={`${cp.name} latitude`} placeholder="Latitude" value={coords[cp.id]?.lat ?? ""} onChange={(e) => setCoord(cp.id, "lat", e.target.value)} className="border-white/10 bg-black/40 font-mono text-xs" />
                  <Input type="number" step="any" aria-label={`${cp.name} longitude`} placeholder="Longitude" value={coords[cp.id]?.lng ?? ""} onChange={(e) => setCoord(cp.id, "lng", e.target.value)} className="border-white/10 bg-black/40 font-mono text-xs" />
                </div>
              </div>
            ))}
            {selected.size > 0 && draft.ok === false && <p className="text-xs text-amber-200">Every selected checkpoint needs a valid latitude and longitude before you can confirm.</p>}
            <div className="flex gap-2 border-t border-white/10 pt-3">
              <Button variant="outline" className="flex-1" disabled={saving} onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button className="flex-1 bg-emerald-500 text-black hover:bg-emerald-400" disabled={saving || gpsBusy !== null || draft.ok === false} onClick={() => void confirm()}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Confirm new locations ({selected.size})
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
