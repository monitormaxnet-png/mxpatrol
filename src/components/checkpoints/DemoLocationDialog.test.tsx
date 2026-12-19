import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/integrations/supabase/client";
import { LocationCaptureError, getCurrentLocation } from "@/lib/deviceGeolocation";
import { DemoLocationDialog } from "./DemoLocationDialog";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/lib/deviceGeolocation", async (original) => ({ ...(await original<typeof import("@/lib/deviceGeolocation")>()), getCurrentLocation: vi.fn() }));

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

describe("assistant demo relocation", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  const checkpoints = [
    { id: "one", name: "Gate", location_lat: -24.65, location_lng: 25.98 },
    { id: "two", name: "Kitchen", location_lat: -24.66, location_lng: 25.99 },
  ];
  const renderDialog = (bulk = true) => render(<QueryClientProvider client={new QueryClient()}>
    <DemoLocationDialog checkpoints={checkpoints} triggerLabel="Relocate all demo checkpoints" selectAllOnOpen={bulk} />
  </QueryClientProvider>);
  it("selects all checkpoints and captures one GPS position before confirming a single bulk request", async () => {
    vi.mocked(getCurrentLocation).mockResolvedValue({ lat: -24.7, lng: 26, accuracy: 8, source: "web" });
    vi.mocked(supabase.rpc).mockResolvedValue({ error: null } as any);
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Relocate all demo checkpoints" }));
    expect(screen.getByLabelText("Select Gate")).toBeChecked();
    expect(screen.getByLabelText("Select Kitchen")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Set selected to my current GPS" }));
    await waitFor(() => expect(screen.getByLabelText("Kitchen latitude")).toHaveValue(-24.7));
    expect(getCurrentLocation).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("accurate to ±8 m");
    expect(supabase.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirm new locations (2)" }));
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith("relocate_demo_checkpoints", { p_updates: [
      { checkpoint_id: "one", lat: -24.7, lng: 26 }, { checkpoint_id: "two", lat: -24.7, lng: 26 },
    ] }));
  });
  it("updates only the individually selected checkpoint", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ error: null } as any);
    renderDialog(false);
    fireEvent.click(screen.getByRole("button", { name: "Relocate all demo checkpoints" }));
    fireEvent.click(screen.getByLabelText("Select Gate"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm new locations (1)" }));
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith("relocate_demo_checkpoints", { p_updates: [{ checkpoint_id: "one", lat: -24.65, lng: 25.98 }] }));
  });
  it("does not write when GPS is unavailable or the owner cancels", async () => {
    vi.mocked(getCurrentLocation).mockRejectedValue(new LocationCaptureError("denied"));
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Relocate all demo checkpoints" }));
    fireEvent.click(screen.getByRole("button", { name: "Set selected to my current GPS" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Location permission is blocked"));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(getCurrentLocation).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Set selected to my current GPS" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
  it("blocks confirmation while a selected checkpoint has blank or invalid coordinates", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Relocate all demo checkpoints" }));
    fireEvent.change(screen.getByLabelText("Gate latitude"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Confirm new locations (2)" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Gate latitude"), { target: { value: "-24.71" } });
    expect(screen.getByRole("button", { name: "Confirm new locations (2)" })).toBeEnabled();
  });
});

it("ignores a location fix that arrives after the dialog was closed and reopened", async () => {
  let release: (value: { lat: number; lng: number; accuracy: number; source: "web" }) => void = () => undefined;
  vi.mocked(getCurrentLocation).mockReturnValue(new Promise((resolve) => { release = resolve; }));
  render(<QueryClientProvider client={new QueryClient()}>
    <DemoLocationDialog checkpoints={[{ id: "one", name: "Gate", location_lat: -24.65, location_lng: 25.98 }]} selectAllOnOpen />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Update Demo Location" }));
  fireEvent.click(screen.getByRole("button", { name: "Set selected to my current GPS" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Update Demo Location" }));
  release({ lat: -1, lng: 1, accuracy: 5, source: "web" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Set selected to my current GPS" })).toBeEnabled());
  expect(screen.getByLabelText("Gate latitude")).toHaveValue(-24.65);
  expect(screen.queryByRole("status")).toBeNull();
});
