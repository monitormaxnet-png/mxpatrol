import { useCallback, useState } from "react";
import { describeLocationError, getCurrentLocation, type DeviceLocation, type LocationStage } from "@/lib/deviceGeolocation";

export type GpsCaptureState =
  | { phase: "idle" }
  | { phase: LocationStage }
  | { phase: "done"; accuracy: number | null }
  | { phase: "error"; message: string };

/** Runs one operator-initiated location capture and exposes each step for on-screen feedback. */
export function useGpsCapture() {
  const [state, setState] = useState<GpsCaptureState>({ phase: "idle" });
  const capture = useCallback(async (): Promise<DeviceLocation | null> => {
    setState({ phase: "permission" });
    try {
      const location = await getCurrentLocation({ maxAgeMs: 5000, onStage: (phase) => setState({ phase }) });
      setState({ phase: "done", accuracy: location.accuracy });
      return location;
    } catch (error) {
      setState({ phase: "error", message: describeLocationError(error) });
      return null;
    }
  }, []);
  const reset = useCallback(() => setState({ phase: "idle" }), []);
  const busy = state.phase === "permission" || state.phase === "acquiring" || state.phase === "fallback";
  return { state, busy, capture, reset };
}
