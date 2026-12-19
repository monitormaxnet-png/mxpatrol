import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LOW_ACCURACY_METRES } from "@/lib/deviceGeolocation";
import type { GpsCaptureState } from "@/hooks/useGpsCapture";

const STEPS: Record<string, string> = {
  permission: "Step 1 of 2 · Requesting location permission…",
  acquiring: "Step 2 of 2 · Acquiring a GPS fix…",
  fallback: "Step 2 of 2 · Precise fix is slow, trying the network location…",
};

export function GpsCaptureStatus({ state, onRetry }: { state: GpsCaptureState; onRetry?: () => void }) {
  if (state.phase === "idle") return null;
  if (state.phase === "error") {
    return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-400/30 bg-red-400/10 p-2 text-xs text-red-200">
      <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" /> {state.message}</span>
      {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>Retry</Button>}
    </div>;
  }
  if (state.phase === "done") {
    const metres = state.accuracy == null ? null : Math.round(state.accuracy);
    const low = metres != null && metres > LOW_ACCURACY_METRES;
    return <div role="status" className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-xs ${low ? "border-amber-400/30 bg-amber-400/10 text-amber-200" : "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"}`}>
      <span className="flex items-center gap-2">{low ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
        {metres == null ? "Position captured. Accuracy was not reported." : `Position captured, accurate to ±${metres} m.`}{low ? " Low accuracy: move outdoors and retry, or correct the values." : " Review, then confirm to save."}</span>
      {low && onRetry && <Button size="sm" variant="outline" onClick={onRetry}>Retry</Button>}
    </div>;
  }
  return <p role="status" className="flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 p-2 text-xs text-cyan-100"><Loader2 className="h-4 w-4 shrink-0 animate-spin" /> {STEPS[state.phase]}</p>;
}
