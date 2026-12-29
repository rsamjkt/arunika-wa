import { NextRequest, NextResponse } from "next/server";
import { getWebhookConfig, regenerateWebhookSecret, updateWebhookConfig } from "@/lib/webhookConfig";
import { getRecentWebhookDeliveries } from "@/lib/webhookLog";
import { requireFeature } from "@/lib/authz";
import { getOwnedSessionNames } from "@/lib/tenancy";
import { getEffectiveTenantId } from "@/lib/users";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isSafeExternalUrl } from "@/lib/urlSafety";
import { allowedInternalIp } from "@/lib/webhookInternal";

export async function GET() {
  const { user, response } = await requireFeature("webhook");
  if (response) return response;
  const tenantId = getEffectiveTenantId(user!);
  return NextResponse.json({
    ...getWebhookConfig(tenantId),
    availableSessions: getOwnedSessionNames(tenantId),
    recentDeliveries: getRecentWebhookDeliveries(tenantId, 20),
  });
}

export async function PUT(req: NextRequest) {
  const { user, response } = await requireFeature("webhook");
  if (response) return response;

  const { body, response: parseError } = await parseJsonBody(req);
  if (parseError) return parseError;
  const { url, events, sessions, enabled } = body!;
  // This app fetches `url` server-side on every matching WA event (see
  // webhookConfig.ts::send()) — an unvalidated tenant-supplied URL here is
  // a direct SSRF into this server's own network position, unlike the
  // send-media routes where the URL is merely forwarded to WAHA. Reject
  // anything pointing at a loopback/private/link-local/metadata address.
  // Satu-satunya pengecualian: URL persis yang didaftarkan pengelola server
  // untuk akun ini di WEBHOOK_INTERNAL_ALLOW (lihat webhookInternal.ts).
  const tenantId = getEffectiveTenantId(user!);
  if (typeof url === "string" && url.length > 0 && !allowedInternalIp(tenantId, url) && !(await isSafeExternalUrl(url))) {
    return NextResponse.json(
      { error: "URL webhook tidak valid atau menunjuk ke alamat internal" },
      { status: 400 },
    );
  }
  if (sessions !== undefined) {
    const owned = getOwnedSessionNames(tenantId);
    if (!Array.isArray(sessions) || !sessions.every((s) => typeof s === "string" && owned.includes(s))) {
      return NextResponse.json({ error: "Perangkat tidak dikenali" }, { status: 400 });
    }
  }
  // Ke alamat internal, perangkat wajib dipilih: jangan sampai chat nomor lain ikut terkirim.
  const current = getWebhookConfig(tenantId);
  const nextUrl = typeof url === "string" ? url : current.url;
  const nextSessions: string[] = Array.isArray(sessions) ? sessions : current.sessions;
  if (allowedInternalIp(tenantId, nextUrl) && nextSessions.length === 0) {
    return NextResponse.json({ error: "Pilih perangkat yang diteruskan ke alamat internal ini" }, { status: 400 });
  }
  const next = updateWebhookConfig(tenantId, {
    sessions: Array.isArray(sessions) ? sessions : undefined,
    url: typeof url === "string" ? url : undefined,
    events: Array.isArray(events) ? events : undefined,
    enabled: typeof enabled === "boolean" ? enabled : undefined,
  });
  return NextResponse.json(next);
}

export async function POST() {
  const { user, response } = await requireFeature("webhook");
  if (response) return response;

  const next = regenerateWebhookSecret(getEffectiveTenantId(user!));
  return NextResponse.json(next);
}
