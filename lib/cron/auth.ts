import { jsonResponse } from "@/lib/licensing/http";

export function authorizeCron(request: Request): Response | null {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return jsonResponse({ ok: false, error: "CRON_SECRET is not configured." }, 500);
  }
  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${secret}`) {
    return jsonResponse({ ok: false, error: "Unauthorized." }, 401);
  }
  return null;
}