import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { DemoLocationDialog } from "./DemoLocationDialog";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/lib/deviceGeolocation", () => ({ ensureLocationPermission: vi.fn(), getDeviceLocation: vi.fn() }));

describe("demo location catalog loading", () => {
  it("initializes late checkpoint coordinates without overwriting owner edits on refetch", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (checkpoints: Parameters<typeof DemoLocationDialog>[0]["checkpoints"]) => (
      <QueryClientProvider client={client}><DemoLocationDialog checkpoints={checkpoints} /></QueryClientProvider>
    );
    const view = render(wrap([]));
    fireEvent.click(screen.getByRole("button", { name: "Update Demo Location" }));
    const cp = { id: "checkpoint", name: "Registered checkpoint", location_lat: -24.65, location_lng: 25.98 };
    view.rerender(wrap([cp]));
    await waitFor(() => expect(screen.getByLabelText("Registered checkpoint latitude")).toHaveValue(-24.65));
    expect(screen.getByLabelText("Registered checkpoint longitude")).toHaveValue(25.98);
    fireEvent.change(screen.getByLabelText("Registered checkpoint latitude"), { target: { value: "-24.66" } });
    view.rerender(wrap([{ ...cp }]));
    expect(screen.getByLabelText("Registered checkpoint latitude")).toHaveValue(-24.66);
  });
});