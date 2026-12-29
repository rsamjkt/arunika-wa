import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, unknown>();
vi.mock("@/lib/store", () => ({
  readJson: (f: string, d: unknown) => (files.has(f) ? files.get(f) : d),
  writeJson: (f: string, v: unknown) => void files.set(f, v),
}));
vi.mock("@/lib/authz", () => ({ requireFeature: async () => ({ user: { id: "rs" }, response: null }) }));
vi.mock("@/lib/users", () => ({ getEffectiveTenantId: (u: { id: string }) => u.id }));
vi.mock("@/lib/tenancy", () => ({ getOwnedSessionNames: () => ["cs", "pribadi"] }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn() }));

import { PUT } from "./route";

const LAN = "http://10.20.30.40/api/wabot/webhook";
const put = (body: unknown) =>
  PUT(new Request("http://x/api/webhook-config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as NextRequest);

beforeEach(() => {
  files.clear();
  vi.stubEnv("WEBHOOK_INTERNAL_ALLOW", `rs|${LAN}`);
});
afterEach(() => vi.unstubAllEnvs());

describe("PUT /api/webhook-config", () => {
  it("alamat internal menuntut perangkat dipilih, juga saat daftar dikosongkan kemudian", async () => {
    expect((await put({ url: LAN, enabled: true })).status).toBe(400);
    expect((await put({ url: LAN, enabled: true, sessions: ["cs"] })).status).toBe(200);
    expect((await put({ sessions: [] })).status).toBe(400);
  });

  it("menolak perangkat milik akun lain dan alamat internal yang tidak didaftarkan", async () => {
    expect((await put({ url: LAN, sessions: ["cs", "orang-lain"] })).status).toBe(400);
    expect((await put({ url: LAN, sessions: "cs" })).status).toBe(400);
    expect((await put({ url: "http://10.20.30.41/api/wabot/webhook", sessions: ["cs"] })).status).toBe(400);
    expect(files.has("webhook-config.json") && JSON.stringify(files.get("webhook-config.json"))).not.toContain("10.20.30.41");
  });
});
