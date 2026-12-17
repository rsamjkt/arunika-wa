import { describe, expect, it } from "vitest";
import { isHttpsRequest } from "./cookieSecurity";

const h = (init: Record<string, string> = {}) => new Headers(init);

describe("isHttpsRequest", () => {
  it("lewat Caddy (X-Forwarded-Proto https) → secure", () => {
    expect(isHttpsRequest(h({ "x-forwarded-proto": "https" }), new URL("http://127.0.0.1:4000/api/auth/login"))).toBe(true);
  });

  it("akses langsung http://ip:4000 tanpa header → tidak secure", () => {
    expect(isHttpsRequest(h(), new URL("http://10.10.1.7:4000/api/auth/login"))).toBe(false);
  });

  it("X-Forwarded-Proto http mengalahkan URL", () => {
    expect(isHttpsRequest(h({ "x-forwarded-proto": "http" }), new URL("https://10.10.1.7/api/auth/login"))).toBe(false);
  });

  it("rantai proxy: pakai nilai pertama, tak peka huruf besar", () => {
    expect(isHttpsRequest(h({ "x-forwarded-proto": "HTTPS, http" }), new URL("http://127.0.0.1:4000/"))).toBe(true);
  });

  it("tanpa header, URL https → secure", () => {
    expect(isHttpsRequest(h(), new URL("https://connect.arunify.id/api/auth/login"))).toBe(true);
  });
});
