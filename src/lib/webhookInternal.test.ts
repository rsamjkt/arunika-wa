import http from "node:http";
import os from "node:os";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isSafeExternalUrl, safeFetch } from "./urlSafety";
import { allowedInternalIp } from "./webhookInternal";

const URL_OK = "http://10.20.30.40/api/wabot/webhook";
const allow = (v: string) => vi.stubEnv("WEBHOOK_INTERNAL_ALLOW", v);
afterEach(() => vi.unstubAllEnvs());

describe("allowedInternalIp", () => {
  it("tertutup bila tidak diatur", () => {
    allow("");
    expect(allowedInternalIp("rs", URL_OK)).toBeNull();
  });

  it("hanya untuk akun dan URL yang persis sama", () => {
    allow(`lain|http://10.9.9.9/x, rs|${URL_OK}`);
    expect(allowedInternalIp("rs", URL_OK)).toBe("10.20.30.40");
    expect(allowedInternalIp("rs", "http://10.20.30.40:80/api/wabot/webhook")).toBe("10.20.30.40");
    for (const owner of ["", "lain", "RS", "rs|x"]) expect(allowedInternalIp(owner, URL_OK)).toBeNull();
    for (const u of [
      "https://10.20.30.40/api/wabot/webhook",
      "http://10.20.30.40:8080/api/wabot/webhook",
      "http://10.20.30.41/api/wabot/webhook",
      "http://10.20.30.40/",
      "http://10.20.30.40/api/wabot/webhook/",
      "http://10.20.30.40/api/wabot/webhook/../../admin",
      "http://10.20.30.40/api/wabot/webhook?x=1",
      "http://10.20.30.40/api/wabot/webhook#x",
      "http://a:b@10.20.30.40/api/wabot/webhook",
      "http://10.20.30.40@evil.example/api/wabot/webhook",
      "http://10.20.30.40.evil.example/api/wabot/webhook",
      "bukan url",
    ]) expect(allowedInternalIp("rs", u), u).toBeNull();
  });

  it("entri berbahaya di environment tetap ditolak", () => {
    for (const u of [
      "http://127.0.0.1:3000/api/x",
      "http://localhost:3000/api/x",
      "http://169.254.169.254/latest/meta-data",
      "http://100.64.0.1/x",
      "http://0.0.0.0/x",
      "http://[::1]/x",
      "http://[::ffff:10.0.0.1]/x",
      "http://simrs.internal/x",
      "http://10.0.0.1/",
      "http://10.0.0.1",
      "file:///etc/passwd",
      "*",
    ]) {
      allow(`rs|${u}`);
      expect(allowedInternalIp("rs", u), u).toBeNull();
    }
  });
});

describe("safeFetch dengan izin internal", () => {
  it("izin untuk satu IP tidak membuka IP atau nama lain", async () => {
    for (const u of ["http://10.0.0.9/x", "http://127.0.0.1:1/x", "http://169.254.169.254/x", "http://localhost:1/x"]) {
      const r = await safeFetch(u, { allowInternalIp: "10.20.30.40" });
      expect(r.error, u).toMatch(/internal/i);
    }
  });

  it("pemeriksaan umum untuk fitur lain tidak berubah", async () => {
    allow(`rs|${URL_OK}`);
    expect(await isSafeExternalUrl(URL_OK)).toBe(false);
    expect((await safeFetch(URL_OK)).error).toMatch(/internal/i);
  });

  const lan = Object.values(os.networkInterfaces()).flat()
    .find((i) => i?.family === "IPv4" && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address))?.address;

  it.skipIf(!lan)("mengirim ke IP yang diizinkan dan tidak mengikuti pengalihan", async () => {
    const hits: string[] = [];
    const srv = http.createServer((req, res) => {
      hits.push(req.url ?? "");
      if (req.url === "/alih") res.writeHead(302, { Location: "/rahasia" }).end();
      else res.end("ok");
    });
    await new Promise<void>((r) => srv.listen(0, lan, r));
    const base = `http://${lan}:${(srv.address() as AddressInfo).port}`;
    try {
      allow(`rs|${base}/masuk`);
      const ip = allowedInternalIp("rs", `${base}/masuk`);
      expect((await safeFetch(`${base}/masuk`, { method: "POST", body: "{}", allowInternalIp: ip })).ok).toBe(true);
      expect((await safeFetch(`${base}/masuk`, { method: "POST", body: "{}" })).ok).toBe(false);
      const alih = await safeFetch(`${base}/alih`, { allowInternalIp: ip });
      expect(alih.redirect).toBe(true);
      expect(hits).toEqual(["/masuk", "/alih"]);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });
});
