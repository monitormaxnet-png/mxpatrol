import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({ status: undefined as undefined | ((s: string) => void), deviceReads: 0 }));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/usePatrolScanData", () => ({ useCompanyId: () => ({ data: "c1" }) }));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    const b: any = {};
    for (const m of ["select", "eq", "not", "order", "limit", "in", "gte", "lte", "or"]) b[m] = () => b;
    b.then = (resolve: (v: unknown) => void) => {
      if (table === "devices") state.deviceReads += 1;
      resolve({ data: table === "devices" ? [{ id: "d1", device_identifier: "RG-1", device_name: "RG-1", status: "online", current_gps_lat: -24.6, current_gps_lng: 25.9, current_gps_accuracy: 5, last_seen_at: "2026-12-15T09:00:00Z" }] : [], error: null });
    };
    return b;
  };
  const channel: any = { on: () => channel, subscribe: (cb: (s: string) => void) => { state.status = cb; return channel; } };
  return { supabase: { from: builder, channel: () => channel, removeChannel: vi.fn() } };
});

import { useDevicePositions } from "@/hooks/useDeviceMapData";

describe("live map reconnection", () => {
  it("reloads device positions when the live channel (re)connects", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useDevicePositions(), { wrapper });
    await waitFor(() => expect(result.current.data?.length).toBe(1));
    const before = state.deviceReads;

    act(() => state.status?.("SUBSCRIBED"));
    await waitFor(() => expect(state.deviceReads).toBe(before + 1));

    act(() => state.status?.("CHANNEL_ERROR"));
    act(() => state.status?.("SUBSCRIBED"));
    await waitFor(() => expect(state.deviceReads).toBe(before + 2));
  });
});
