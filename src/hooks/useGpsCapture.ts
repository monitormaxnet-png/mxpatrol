import { useCallback, useRef, useState } from "react";
import { describeLocationError, getCurrentLocation, type DeviceLocation, type LocationStage } from "@/lib/deviceGeolocation";

export type GpsCaptureState =
  | { phase: "idle" }
  | { phase: LocationStage }
  | { phase: "done"; accuracy: number | null }
  | { phase: "error"; message: string };

/** Runs one operator-initiated location capture and exposes each step for on-screen feedback. */
export function useGpsCapture() {
  const [state, setState] = useState<GpsCaptureState>({ phase: "idle" });
  // A reset (dialog closed or reopened) abandons any capture still in flight, so a late
  // fix can never land in a different checkpoint's form.
  const sequence = useRef(0);
  const capture = useCallback(async (): Promise<DeviceLocation | null> => {
    const run = ++sequence.current;
    const current = () => sequence.current === run;
    setState({ phase: "permission" });
    try {
      const location = await getCurrentLocation({ maxAgeMs: 5000, onStage: (phase) => { if (current()) setState({ phase }); } });
      if (!current()) return null;
      setState({ phase: "done", accuracy: location.accuracy });
      return location;
    } catch (error) {
      if (current()) setState({ phase: "error", message: describeLocationError(error) });
      return null;
    }
  }, []);
  const reset = useCallback(() => { sequence.current += 1; setState({ phase: "idle" }); }, []);
  const busy = state.phase === "permission" || state.phase === "acquiring" || state.phase === "fallback";
  return { state, busy, capture, reset };
}
