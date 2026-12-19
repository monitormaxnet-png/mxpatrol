import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

export type DeviceLocation = {
  lat: number;
  lng: number;
  accuracy: number | null;
  source: "native" | "web";
};

const highAccuracyLocationOptions = {
  enableHighAccuracy: true,
  timeout: 30000,
  maximumAge: 30000,
};

const fallbackLocationOptions = {
  enableHighAccuracy: false,
  timeout: 20000,
  maximumAge: 120000,
};

const GEOLOCATION_TIMEOUT_CODE = "OS-PLUG-GLOC-0010";

const isLocationTimeoutError = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  return "code" in error && error.code === GEOLOCATION_TIMEOUT_CODE;
};

const hasLocationPermission = (permission: string | undefined) =>
  permission === "granted" || permission === "limited";

let permissionGranted = false;
let lastLocation: DeviceLocation | null = null;
let lastLocationAt = 0;
let inFlightLocation: Promise<DeviceLocation> | null = null;

export async function ensureLocationPermission(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  if (permissionGranted) {
    return;
  }

  const currentPermission = await Geolocation.checkPermissions();

  if (
    hasLocationPermission(currentPermission.location) ||
    hasLocationPermission(currentPermission.coarseLocation)
  ) {
    permissionGranted = true;
    return;
  }

  const requestedPermission = await Geolocation.requestPermissions();

  if (
    !hasLocationPermission(requestedPermission.location) &&
    !hasLocationPermission(requestedPermission.coarseLocation)
  ) {
    throw new Error("Location permission denied");
  }

  permissionGranted = true;
}

export function getCachedDeviceLocation(maxAgeMs = 30000): DeviceLocation | null {
  if (!lastLocation || Date.now() - lastLocationAt > maxAgeMs) {
    return null;
  }

  return lastLocation;
}

const toDeviceLocation = (position: Awaited<ReturnType<typeof Geolocation.getCurrentPosition>>): DeviceLocation => ({
  lat: position.coords.latitude,
  lng: position.coords.longitude,
  accuracy: position.coords.accuracy ?? null,
  source: "native",
});

const rememberLocation = (location: DeviceLocation) => {
  lastLocation = location;
  lastLocationAt = Date.now();
  return location;
};

export async function getDeviceLocation({ maxAgeMs = 30000 } = {}): Promise<DeviceLocation> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("Native GPS is only available in the installed app");
  }

  const cached = getCachedDeviceLocation(maxAgeMs);
  if (cached) {
    return cached;
  }

  if (inFlightLocation) {
    return inFlightLocation;
  }

  await ensureLocationPermission();

  inFlightLocation = Geolocation.getCurrentPosition(highAccuracyLocationOptions)
    .catch((highAccuracyError) => {
      if (!isLocationTimeoutError(highAccuracyError)) {
        throw highAccuracyError;
      }

      console.warn("[Geolocation] High-accuracy GPS timed out; retrying with fallback provider", highAccuracyError);
      return Geolocation.getCurrentPosition(fallbackLocationOptions);
    })
    .then(toDeviceLocation)
    .then(rememberLocation)
    .finally(() => {
      inFlightLocation = null;
    });

  return inFlightLocation;
}

export type LocationStage = "permission" | "acquiring" | "fallback";
export type LocationFailure = "unsupported" | "insecure" | "denied" | "unavailable" | "timeout";

const LOCATION_FAILURE_MESSAGES: Record<LocationFailure, string> = {
  unsupported: "This browser cannot provide a location. Enter the coordinates manually.",
  insecure: "Location only works on a secure (https) page. Open the app from its secure address and try again.",
  denied: "Location permission is blocked. Allow location for this app in the browser or phone settings, then retry.",
  unavailable: "No location fix is available here. Move outdoors or switch on GPS, then retry.",
  timeout: "The location fix timed out. Move to a spot with a clearer sky view and retry.",
};

export class LocationCaptureError extends Error {
  reason: LocationFailure;
  constructor(reason: LocationFailure) {
    super(LOCATION_FAILURE_MESSAGES[reason]);
    this.name = "LocationCaptureError";
    this.reason = reason;
  }
}

export const describeLocationError = (error: unknown) =>
  error instanceof LocationCaptureError ? error.message : LOCATION_FAILURE_MESSAGES.unavailable;

/** Readings worse than this are flagged so the operator can retry before saving. */
export const LOW_ACCURACY_METRES = 50;

const WEB_HIGH_ACCURACY_TIMEOUT_MS = 10_000;
const WEB_FALLBACK_TIMEOUT_MS = 20_000;

const readWebPosition = (options: PositionOptions) =>
  new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));

const webFailure = (error: unknown): LocationFailure => {
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: number }).code : undefined;
  return code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable";
};

async function getWebLocation(maxAgeMs: number, onStage?: (stage: LocationStage) => void): Promise<DeviceLocation> {
  if (typeof navigator === "undefined" || !navigator.geolocation) throw new LocationCaptureError("unsupported");
  if (typeof window !== "undefined" && window.isSecureContext === false) throw new LocationCaptureError("insecure");
  onStage?.("permission");
  const permission = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
  if (permission?.state === "denied") throw new LocationCaptureError("denied");
  onStage?.("acquiring");
  let position: GeolocationPosition;
  try {
    position = await readWebPosition({ enableHighAccuracy: true, timeout: WEB_HIGH_ACCURACY_TIMEOUT_MS, maximumAge: maxAgeMs });
  } catch (highAccuracyError) {
    if (webFailure(highAccuracyError) === "denied") throw new LocationCaptureError("denied");
    onStage?.("fallback");
    try {
      position = await readWebPosition({ enableHighAccuracy: false, timeout: WEB_FALLBACK_TIMEOUT_MS, maximumAge: maxAgeMs });
    } catch (fallbackError) {
      throw new LocationCaptureError(webFailure(fallbackError));
    }
  }
  return { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy ?? null, source: "web" };
}

/**
 * Operator-initiated location capture for the dashboard and assistant: the installed app uses
 * its native GPS, every browser uses the browser's own location service. Background device
 * listeners keep calling getDeviceLocation so a dashboard never prompts for location unasked.
 */
export async function getCurrentLocation({ maxAgeMs = 5000, onStage }: { maxAgeMs?: number; onStage?: (stage: LocationStage) => void } = {}): Promise<DeviceLocation> {
  if (!Capacitor.isNativePlatform()) return getWebLocation(maxAgeMs, onStage);
  onStage?.("permission");
  try {
    await ensureLocationPermission();
  } catch {
    throw new LocationCaptureError("denied");
  }
  onStage?.("acquiring");
  try {
    return await getDeviceLocation({ maxAgeMs });
  } catch (error) {
    throw new LocationCaptureError(isLocationTimeoutError(error) ? "timeout" : "unavailable");
  }
}
