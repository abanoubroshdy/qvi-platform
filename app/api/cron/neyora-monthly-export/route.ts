import { authorizeCron } from "@/lib/cron/auth";
import { advanceExportBuild, ensureMonthlyExportPackage, runMonthlyExportCron } from "@/lib/neyora/export/build-export";
import { jsonResponse } from "@/lib/licensing/http";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_LOOPS = 40;

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ ok: false, error: "Service is not configured." }, 503);
  }

  const url = new URL(request.url);
  const resumeOnly = url.searchParams.get("resume") === "1";

  let packageId: string | null = null;
  let done = false;
  let loops = 0;

  if (!resumeOnly) {
    const started = await runMonthlyExportCron(client);
    packageId = started.package_id;
    done = started.done;
    loops += 1;
  } else {
    const { data: building } = await client
      .from("neyora_export_packages")
      .select("id")
      .eq("status", "building")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    packageId = (building as { id?: string } | null)?.id ?? null;
  }

  if (!packageId && !resumeOnly) {
    const cutoffTo = new Date();
    const pkg = await ensureMonthlyExportPackage(client, cutoffTo);
    packageId = pkg?.id ?? null;
  }

  while (packageId && !done && loops < MAX_LOOPS) {
    const step = await advanceExportBuild(client, packageId);
    done = step.done;
    loops += 1;
    if (!done) continue;
    break;
  }

  return jsonResponse({
    ok: true,
    package_id: packageId,
    done,
    loops,
  });
}