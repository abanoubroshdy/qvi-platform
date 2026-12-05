# Neyora monthly telemetry export

Production ships gzip NDJSON export packages for offline model training, with **30-day raw retention** on Supabase rows and R2 upload objects.

## Schedule

| Job | Path | Cron (UTC) |
| --- | --- | --- |
| Monthly export | `GET /api/cron/neyora-monthly-export` | `0 0 28 * *` (28th 00:00) |
| Daily purge + erasure + export resume | `GET /api/cron/neyora-telemetry-purge` | `0 3 * * *` |

Both routes require `Authorization: Bearer <CRON_SECRET>` (same as existing crons).

The monthly job creates one row in `public.neyora_export_packages` (migration `0020_neyora_export_packages.sql`) per calendar month (`period_label` = `YYYY-MM`). The first package exports **everything** from the beginning of time through the run timestamp; later packages export `(previous.cutoff_to, current.cutoff_to]`.

Builds are **resumable**: large months continue on subsequent cron invocations (daily purge resumes `status = building`, monthly cron loops up to 40 batches per run).

## Exclusions

Any user present in `neyora_training_exclusions` (deletion requests) is omitted from NDJSON streams and audio zip assembly.

## Package layout (R2)

Prefix: `export-packages/{YYYY-MM}/`

| Object | Description |
| --- | --- |
| `manifest.json` | Cutoffs, per-type counts, part list with SHA-256 |
| `{type}.part-NNN.ndjson.gz` | Gzip NDJSON per record type (`chat_turn.v1`, `chat_turn_label.v1`, `correction.v1`, `training_submission.v1`, `client_error.v1`) |
| `audio.part-001.zip` | Optional rmvpe objects (up to 50 files per run; extend later if needed) |

Record typing is pluggable via `lib/neyora/export/classify.ts` (`metadata.record_type` / `metadata.schema` overrides defaults).

### Manifest (version 1)

- `cutoff_from`, `cutoff_to` — ISO timestamps for the export window
- `record_counts` — map of type → row count
- `parts[]` — `key`, `filename`, `record_type`, `part_index`, `byte_size`, `sha256`, `record_count`
- `audio_zip` — optional zip metadata
- `exclusions.deletion_request_user_ids` — count of excluded accounts

Parts target ≤500 MB uncompressed per file (`NEYORA_EXPORT_MAX_PART_BYTES`).

## Retention

| Data | Policy |
| --- | --- |
| Raw telemetry (DB + R2 uploads) | Deleted when `created_at` is older than **30 days** *and* not newer than the latest **`ready`** export `cutoff_to` |
| Export packages in R2 | Removed when admin confirms download, or when `expires_at` passes (30 days after package creation) |
| De-identified derivatives | May be retained after raw deletion (see privacy policy §14) |

**Edge case:** If the monthly export fails (`status = failed`), raw purge will **not** advance beyond the last successful `cutoff_to`, so data remains until a package succeeds.

## Admin download flow

`/admin/neyora` → **Monthly exports** tab:

1. **Download month …** — `POST /api/admin/neyora/export-packages/:id/download-urls` returns short-lived signed GET URLs (supports HTTP Range) for `manifest.json`, each NDJSON part, and the audio zip. Sets `downloaded_at` on first issue.
2. **Confirm downloaded** — `POST .../confirm-download` sets `download_confirmed_at` and deletes objects from R2.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `CRON_SECRET` | Yes (crons) | Bearer token for cron routes |
| `SUPABASE_URL` | Yes | Service client |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Service client |
| `R2_ACCOUNT_ID` | Yes | Telemetry bucket access |
| `R2_ACCESS_KEY_ID` | Yes | Telemetry bucket access |
| `R2_SECRET_ACCESS_KEY` | Yes | Telemetry bucket access |
| `R2_TELEMETRY_BUCKET` | Recommended | Dedicated telemetry bucket (falls back to `R2_BUCKET`) |

## R2 lifecycle (operations)

Update any Cloudflare R2 **lifecycle rules** that previously expired `lm/` or `training-submissions/` prefixes at ~18 months to **30 days**, or remove them and rely on the daily purge cron (preferred — purge respects export cutoffs).

Export package prefixes (`export-packages/`) are deleted by confirm-download or the daily purge when `expires_at` elapses; a separate lifecycle rule is optional backup.

## Manual migration

Apply in Supabase SQL editor (not automated in CI):

- `supabase/migrations/0020_neyora_export_packages.sql`

## Left for later

- Multi-invocation audio zip when rmvpe volume exceeds 50 files per month
- `correction.v1` with inline MIDI blobs once desktop schema ships
- Streaming manifest regeneration without loading entire R2 objects into memory for very large gzip batches