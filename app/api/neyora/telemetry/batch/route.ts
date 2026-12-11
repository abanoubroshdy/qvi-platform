import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { checkLicenseRateLimit, rateLimitKey } from "@/lib/licensing/rate-limit";
import { clientIp, jsonResponse } from "@/lib/licensing/http";
import { resolveNeyoraTelemetryPrincipal } from "@/lib/neyora/telemetry/auth";
import {
  TELEMETRY_BATCH_MAX_BYTES,
  TELEMETRY_BATCH_MAX_LINE_BYTES,
  TELEMETRY_BATCH_MAX_LINES,
  TELEMETRY_BATCH_MAX_UNCOMPRESSED_BYTES,
} from "@/lib/neyora/telemetry/constants";
import { parseGzipTelemetryBatch, readSchemaVersion } from "@/lib/neyora/telemetry/batch-ingest";
import {
  buildCorrectionMidiKey,
  correctionConsentAllowed,
  validateCorrectionV1Line,
} from "@/lib/neyora/telemetry/correction-ingest";
import { putR2TelemetryObject } from "@/lib/r2-presign";
import { gzipSync } from "node:zlib";
import { buildTrainingSubmissionKey } from "@/lib/neyora/telemetry/r2-config";
import { hasConsentForModel, type ProfileTrainingConsent } from "@/lib/neyora/telemetry/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!checkLicenseRateLimit(rateLimitKey(ip, "neyora-telemetry-batch"))) {
    return jsonResponse({ error: "Too many requests.", errorCode: "rate_limit" }, 429);
  }

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ error: "Service is not configured.", errorCode: "not_configured" }, 503);
  }

  const principal = await resolveNeyoraTelemetryPrincipal(client, request);
  if (!principal) {
    return jsonResponse({ error: "Unauthorized.", errorCode: "unauthorized" }, 401);
  }

  const bodyBytes = new Uint8Array(await request.arrayBuffer());
  const parsed = parseGzipTelemetryBatch(bodyBytes, {
    maxBytes: TELEMETRY_BATCH_MAX_BYTES,
    maxUncompressedBytes: TELEMETRY_BATCH_MAX_UNCOMPRESSED_BYTES,
    maxLines: TELEMETRY_BATCH_MAX_LINES,
    maxLineBytes: TELEMETRY_BATCH_MAX_LINE_BYTES,
  });
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error, errorCode: "invalid_request" }, 400);
  }

  const { data: profile } = await client
    .from("profiles")
    .select(
      "training_metadata_consent, training_audio_consent, chat_data_consent, correction_midi_consent, trial_terms_version",
    )
    .eq("id", principal.userId)
    .maybeSingle();

  const { data: license } = await client
    .from("licenses")
    .select("is_trial")
    .eq("id", principal.licenseId)
    .maybeSingle();

  const profileConsent = (profile ?? {}) as ProfileTrainingConsent;
  const chatAllowed = hasConsentForModel(profileConsent, "lm");

  const chatLines: string[] = [];
  let acceptedCorrections = 0;
  let rejectedNoConsent = 0;
  let rejectedChatNoConsent = 0;

  for (const lineText of parsed.batch.lines) {
    const schema = readSchemaVersion(lineText);
    if (schema === "correction.v1") {
      let record: unknown;
      try {
        record = JSON.parse(lineText) as unknown;
      } catch {
        continue;
      }
      const validated = validateCorrectionV1Line(record);
      if (!validated.ok) continue;

      let line = validated.value;
      const profileRow = {
        correction_midi_consent: profile?.correction_midi_consent === true,
        trial_terms_version: (profile?.trial_terms_version as string | null) ?? null,
      };
      const licenseRow = { is_trial: license?.is_trial === true };

      if (!correctionConsentAllowed(line, profileRow, licenseRow)) {
        rejectedNoConsent += 1;
        continue;
      }

      let midiPayload: { notes?: unknown[] } | undefined = line.midi;
      if (
        line.midi_included &&
        line.consent_basis === "paid_opt_in" &&
        !profileRow.correction_midi_consent
      ) {
        midiPayload = undefined;
        line = { ...line, midi: undefined, midi_included: false };
      }

      const correctionId = crypto.randomUUID();
      const createdAt = new Date();
      let midiR2Key: string | null = null;
      if (midiPayload?.notes?.length) {
        midiR2Key = buildCorrectionMidiKey(correctionId, createdAt);
        await putR2TelemetryObject({
          objectKey: midiR2Key,
          body: JSON.stringify(midiPayload),
          contentType: "application/json",
        });
      }

      const { error: insertError } = await client.from("neyora_corrections").insert({
        id: correctionId,
        account_id: principal.userId,
        install_id: line.install_id ?? null,
        created_at: createdAt.toISOString(),
        field: line.field,
        agent_value: line.agent_value,
        user_value: line.user_value,
        bar_start: line.bar_start,
        bar_end: line.bar_end,
        request_text: line.request_text,
        context: line.context ?? {},
        consent_basis: line.consent_basis,
        license_mode: line.license_mode,
        app_version: line.app_version,
        model_version: line.model_version,
        turn_id: line.turn_id,
        midi_r2_key: midiR2Key,
      });
      if (!insertError) acceptedCorrections += 1;
      continue;
    }

    if (
      schema === "chat_turn.v1" ||
      schema === "chat_turn_label.v1" ||
      schema === null
    ) {
      if (!chatAllowed) {
        rejectedChatNoConsent += 1;
        continue;
      }
      chatLines.push(lineText);
    }
  }

  let submissionId: string | null = null;
  if (chatLines.length > 0) {
    submissionId = crypto.randomUUID();
    const ndjson = `${chatLines.join("\n")}\n`;
    const gzip = gzipSync(Buffer.from(ndjson, "utf8"));
    const r2Key = buildTrainingSubmissionKey({
      modelTarget: "lm",
      userId: principal.userId,
      submissionId,
      contentType: "application/x-ndjson",
    });
    const storageKey = r2Key.replace(/\.ndjson$/, ".jsonl.gz");
    await putR2TelemetryObject({
      objectKey: storageKey,
      body: gzip,
      contentType: "application/gzip",
    });
    await client.from("neyora_training_submissions").insert({
      id: submissionId,
      user_id: principal.userId,
      email: principal.email,
      model_target: "lm",
      r2_key: storageKey,
      content_type: "application/gzip",
      status: "completed",
      size_bytes: gzip.byteLength,
      sha256: null,
      metadata: { schema: "chat_batch", line_count: chatLines.length },
      completed_at: new Date().toISOString(),
    });
  }

  return jsonResponse(
    {
      ok: true,
      lines: parsed.batch.rawLineCount,
      accepted_corrections: acceptedCorrections,
      rejected_no_consent: rejectedNoConsent,
      rejected_chat_no_consent: rejectedChatNoConsent,
      chat_submission_id: submissionId,
    },
    200,
  );
}