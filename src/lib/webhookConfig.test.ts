import { beforeEach, describe, expect, it, vi } from "vitest";

const fakeFiles = new Map<string, unknown>();
vi.mock("./store", () => ({
  readJson: (file: string, fallback: unknown) => (fakeFiles.has(file) ? fakeFiles.get(file) : fallback),
  writeJson: (file: string, data: unknown) => {
    fakeFiles.set(file, data);
  },
}));

vi.mock("./webhookLog", () => ({ logWebhookDelivery: vi.fn() }));
vi.mock("./notifications", () => ({ createNotification: vi.fn() }));

// Mock only `safeFetch` (the network seam); keep the rest of urlSafety real.
vi.mock("./urlSafety", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./urlSafety")>();
  return { ...actual, safeFetch: vi.fn() };
});

import * as urlSafety from "./urlSafety";
import { deliverOutboundWebhook, isHandledByWebhook, testOutboundWebhook, updateWebhookConfig } from "./webhookConfig";

beforeEach(() => {
  fakeFiles.clear();
  vi.mocked(urlSafety.safeFetch).mockReset();
});

describe("webhook send() behaviour", () => {
  it("delivers to a legitimate public URL", async () => {
    vi.mocked(urlSafety.safeFetch).mockResolvedValue({ ok: true, status: 200, redirect: false, text: "" });
    updateWebhookConfig("tenant-3", { url: "https://example.com/webhook", enabled: true });
    const result = await testOutboundWebhook("tenant-3");
    expect(urlSafety.safeFetch).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
  });

  it("treats a redirect response as a failed (not followed) delivery", async () => {
    vi.mocked(urlSafety.safeFetch).mockResolvedValue({ ok: false, status: 302, redirect: true, text: "" });
    updateWebhookConfig("tenant-4", { url: "https://example.com/webhook", enabled: true });
    const result = await testOutboundWebhook("tenant-4");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/redirect/i);
  });

  it("surfaces safeFetch's internal-address rejection", async () => {
    vi.mocked(urlSafety.safeFetch).mockResolvedValue({
      ok: false,
      status: 0,
      redirect: false,
      text: "",
      error: "URL menunjuk alamat internal / tidak valid",
    });
    updateWebhookConfig("tenant-1", { url: "http://169.254.169.254/latest/meta-data/", enabled: true });
    const result = await testOutboundWebhook("tenant-1");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/internal/i);
  });
});

describe("penerusan per perangkat", () => {
  const kirim = async (session?: string) => {
    vi.mocked(urlSafety.safeFetch).mockClear().mockResolvedValue({ ok: true, status: 200, redirect: false, text: "" });
    await deliverOutboundWebhook("rs", "message", { event: "message", session }, session);
    return vi.mocked(urlSafety.safeFetch).mock.calls.length;
  };

  it("hanya meneruskan perangkat terpilih", async () => {
    updateWebhookConfig("rs", { url: "https://example.com/w", enabled: true, sessions: ["cs"] });
    expect(await kirim("cs")).toBe(1);
    expect(await kirim("pribadi")).toBe(0);
    expect(await kirim(undefined)).toBe(0);
  });

  it("konfigurasi lama tanpa daftar perangkat tetap meneruskan semuanya", async () => {
    fakeFiles.set("webhook-config.json", { rs: { url: "https://example.com/w", events: ["message"], enabled: true, secret: "x" } });
    expect(await kirim("apa saja")).toBe(1);
    expect(isHandledByWebhook("rs", "apa saja")).toBe(false);
  });

  it("bot bawaan berhenti hanya untuk perangkat terpilih selama webhook aktif", () => {
    updateWebhookConfig("rs", { url: "https://example.com/w", enabled: true, sessions: ["cs"] });
    expect(isHandledByWebhook("rs", "cs")).toBe(true);
    expect(isHandledByWebhook("rs", "pribadi")).toBe(false);
    expect(isHandledByWebhook("lain", "cs")).toBe(false);
    updateWebhookConfig("rs", { events: ["message.ack"] });
    expect(isHandledByWebhook("rs", "cs")).toBe(false);
    updateWebhookConfig("rs", { events: ["message"], enabled: false });
    expect(isHandledByWebhook("rs", "cs")).toBe(false);
  });
});

describe("izin alamat internal", () => {
  it("diperiksa ulang tiap pengiriman dan terikat pada akun", async () => {
    vi.mocked(urlSafety.safeFetch).mockResolvedValue({ ok: true, status: 200, redirect: false, text: "" });
    const url = "http://10.20.30.40/api/wabot/webhook";
    for (const t of ["rs", "sekolah"]) updateWebhookConfig(t, { url, enabled: true });
    const izin = async (t: string) => {
      await testOutboundWebhook(t);
      return vi.mocked(urlSafety.safeFetch).mock.lastCall?.[1]?.allowInternalIp;
    };
    vi.stubEnv("WEBHOOK_INTERNAL_ALLOW", `rs|${url}`);
    expect(await izin("rs")).toBe("10.20.30.40");
    expect(await izin("sekolah")).toBeNull();
    vi.stubEnv("WEBHOOK_INTERNAL_ALLOW", "");
    expect(await izin("rs")).toBeNull();
    vi.unstubAllEnvs();
  });
});

describe("safeFetch real SSRF guard (literal internal addresses, no network)", () => {
  it("rejects cloud-metadata, localhost, and private ranges", async () => {
    const real = await vi.importActual<typeof import("./urlSafety")>("./urlSafety");
    expect((await real.safeFetch("http://169.254.169.254/latest/meta-data/")).ok).toBe(false);
    expect((await real.safeFetch("http://localhost:5432/admin")).ok).toBe(false);
    expect((await real.safeFetch("http://10.0.0.5/")).ok).toBe(false);
    expect((await real.safeFetch("http://[::1]/")).ok).toBe(false);
  });
});
