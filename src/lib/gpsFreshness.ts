// How the Live Map describes a device position.
export type GpsFreshness = "current" | "last_known" | "unavailable";

/** A position counts as current while it is at most this old; the RG360 reports about once a minute. */
export const CURRENT_GPS_MAX_AGE_MS = 5 * 60 * 1000;

export function gpsFreshness(reportedAt: string | null | undefined, nowMs: number, hasCoordinates = true): GpsFreshness {
  if (!hasCoordinates) return "unavailable";
  const at = reportedAt ? new Date(reportedAt).getTime() : NaN;
  if (!Number.isFinite(at)) return "last_known";
  return nowMs - at <= CURRENT_GPS_MAX_AGE_MS ? "current" : "last_known";
}

export const GPS_FRESHNESS_LABEL: Record<GpsFreshness, string> = {
  current: "Current location",
  last_known: "Last known location",
  unavailable: "GPS unavailable",
};
