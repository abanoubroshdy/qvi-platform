# Neyora desktop client error reports

Desktop builds POST crash and handled errors to the platform for admin review. Rows are stored in `public.neyora_client_errors` (migration `0019_neyora_client_errors.sql`).

## Endpoint

`POST /api/neyora/telemetry/errors`

### Authentication

Same as other Neyora telemetry routes: send the active Neyora Pro **license JWT** in the `Authorization` header:

```http
Authorization: Bearer <license_jwt>
```

The server resolves the user from the token; `user_id` and `email` on the row come from the license, not from the body.

### Request body (JSON)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `error_code` | string | yes | Stable identifier (max 128 chars), e.g. `audio_engine_init_failed` |
| `message` | string | yes | Human-readable summary (max 8 000 chars) |
| `app_version` | string | no | Desktop build version (max 64 chars) |
| `os` | string | no | OS description (max 128 chars) |
| `stack` | string | no | Stack trace; stored under `details.stack` (max 32 000 chars) |
| `details` | object | no | Extra JSON; merged with `stack` into `details` jsonb |

### Success response

**201 Created**

```json
{
  "ok": true,
  "id": "uuid",
  "created_at": "2026-12-05T12:00:00.000Z"
}
```

### Error responses

| HTTP | `errorCode` | When |
| --- | --- | --- |
| 400 | `invalid_request` | Missing/invalid fields |
| 400 | `payload_too_large` | `details` too large |
| 401 | `unauthorized` | Missing/invalid license JWT |
| 429 | `rate_limit` | Per-IP rate limit (40/min, shared helper with other license routes) |
| 429 | `daily_quota_exceeded` | More than 200 reports per user per UTC day |
| 503 | `not_configured` | Supabase service role not configured |
| 500 | `server_error` | Insert failed |

### Example

```bash
curl -sS -X POST "$BASE_URL/api/neyora/telemetry/errors" \
  -H "Authorization: Bearer $NEYORA_LICENSE_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "error_code": "uncaught_exception",
    "message": "Null pointer in score renderer",
    "app_version": "0.9.2-beta",
    "os": "Windows 11 24H2",
    "stack": "at renderScore (main.js:120:4)\n..."
  }'
```

## Environment

Uses the same Supabase **service role** configuration as other `/api/neyora/telemetry/*` routes (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). No extra env vars for ingestion.

Admin UI reads errors via `/api/admin/neyora/client-errors` (site admin session only).