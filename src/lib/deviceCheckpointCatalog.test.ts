import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync("supabase/functions/device-checkpoints/index.ts", "utf8");
const code = ts.transpile(source.replace(/^import .*;\n/gm, ""), { target: ts.ScriptTarget.ES2022 });
const company = "11111111-1111-4111-8111-111111111111";
const payload = { device_identifier: "device1", company_id: company };
type Row = Record<string, unknown>;

function setup({ signed = true, verified = true, deviceCompany = company, revoked = false, userCompany = company, user = true, pages = [[{ id: "cp1" }], []] as Row[][] } = {}) {
  let handler!: (request: Request) => Promise<Response>;
  let page = 0;
  const tables: string[] = [];
  const filters: unknown[][] = [];
  const verifier = vi.fn(async ({ payload: received }: { payload: unknown }) => ({ ok: verified && JSON.stringify(received) === JSON.stringify(payload) }));
  const client = {
    auth: { getUser: async () => ({ data: { user: user ? { id: "u1" } : null }, error: null }) },
    from: (table: string) => {
      tables.push(table);
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "order", "limit", "gt"]) builder[method] = (...args: unknown[]) => { filters.push([table, method, ...args]); return builder; };
      const result = () => table === "devices"
        ? { data: { id: "d1", company_id: deviceCompany, pairing_status: "paired", device_identifier: "device1", public_key: signed ? "key" : null, secure_mode_enabled: signed, secure_mode_status: revoked ? "revoked" : "active" }, error: null }
        : table === "profiles" ? { data: { company_id: userCompany }, error: null }
        : { data: pages[page++] ?? [], error: null };
      builder.maybeSingle = async () => result();
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve);
      return builder;
    },
  };
  runInNewContext(code, {
    createClient: () => client, corsHeaders: {}, z, verifyStrictDeviceRequest: verifier,
    Deno: { env: { get: () => "not-a-secret" }, serve: (fn: typeof handler) => { handler = fn; } }, Response,
  });
  const request = (body = { ...payload, device_auth: { signature: "test-signature" } }) => handler(new Request("https://example.test", { method: "POST", body: JSON.stringify(body) }));
  return { request, tables, filters, verifier };
}

describe("authenticated device checkpoint catalog", () => {
  it("verifies the exact client payload order and pages through the full company catalog", async () => {
    const { request, verifier, filters } = setup({ pages: [[{ id: "cp1" }], [{ id: "cp2" }], []] });
    const response = await request();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, company_id: company, checkpoints: [{ id: "cp1" }, { id: "cp2" }] });
    expect(verifier).toHaveBeenCalledWith(expect.objectContaining({ action: "checkpoint_catalog", payload }));
    expect(filters.filter((filter) => filter[0] === "checkpoints" && filter[1] === "eq")).toEqual(Array(3).fill(["checkpoints", "eq", "company_id", company]));
    expect(filters).toContainEqual(["checkpoints", "gt", "id", "cp1"]);
  });
  it.each([{ verified: false }, { deviceCompany: "other" }, { revoked: true }])("refuses unauthorized device access before reading checkpoints: %j", async (options) => {
    const { request, tables } = setup(options);
    expect((await request()).status).toBe(403);
    expect(tables).not.toContain("checkpoints");
  });
  it("does not expose a legacy device catalog to an unsigned anonymous caller", async () => {
    const { request, tables } = setup({ signed: false, user: false });
    expect((await request()).status).toBe(401);
    expect(tables).not.toContain("checkpoints");
  });
  it("requires the legacy user's company to match and keeps its RLS reader", async () => {
    const denied = setup({ signed: false, userCompany: "other" });
    expect((await denied.request()).status).toBe(403);
    const allowed = setup({ signed: false });
    expect((await allowed.request()).status).toBe(200);
    expect(allowed.tables).toContain("profiles");
  });
  it("rejects malformed input", async () => {
    const { request, tables } = setup();
    expect((await request({ ...payload, company_id: "bad", device_auth: { signature: "test" } })).status).toBe(400);
    expect(tables).toEqual([]);
  });
});