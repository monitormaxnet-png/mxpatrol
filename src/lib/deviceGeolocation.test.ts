import { afterEach, describe, expect, it, vi } from "vitest";
import { LocationCaptureError, getCurrentLocation } from "./deviceGeolocation";

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock("@capacitor/geolocation", () => ({ Geolocation: {} }));

const stubGeolocation = (impl: (ok: PositionCallback, fail: PositionErrorCallback, options: PositionOptions) => void) => {
  const getCurrentPosition = vi.fn(impl);
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
  return getCurrentPosition;
};
const position = (accuracy: number) => ({ coords: { latitude: -24.6541, longitude: 25.9087, accuracy } }) as GeolocationPosition;

describe("browser location capture", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the browser's real position and accuracy outside the installed app", async () => {
    stubGeolocation((ok) => ok(position(7)));
    const stages: string[] = [];
    await expect(getCurrentLocation({ onStage: (stage) => stages.push(stage) })).resolves.toEqual({ lat: -24.6541, lng: 25.9087, accuracy: 7, source: "web" });
    expect(stages).toEqual(["permission", "acquiring"]);
  });
  it("falls back to the network location when the precise fix times out", async () => {
    const calls = stubGeolocation((ok, fail, options) => options.enableHighAccuracy ? fail({ code: 3 } as GeolocationPositionError) : ok(position(65)));
    await expect(getCurrentLocation()).resolves.toMatchObject({ accuracy: 65, source: "web" });
    expect(calls).toHaveBeenCalledTimes(2);
  });
  it("reports a blocked permission without retrying", async () => {
    const calls = stubGeolocation((_ok, fail) => fail({ code: 1 } as GeolocationPositionError));
    await expect(getCurrentLocation()).rejects.toMatchObject({ reason: "denied" });
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it("reports a timeout when no provider answers, and an unsupported browser", async () => {
    stubGeolocation((_ok, fail) => fail({ code: 3 } as GeolocationPositionError));
    await expect(getCurrentLocation()).rejects.toMatchObject({ reason: "timeout" });
    vi.stubGlobal("navigator", {});
    await expect(getCurrentLocation()).rejects.toBeInstanceOf(LocationCaptureError);
  });
});
