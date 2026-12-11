"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Loader2, X } from "lucide-react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatAdminDateTime } from "@/lib/admin/format";
import { cn } from "@/lib/utils";

type TabId = "training" | "consent" | "errors" | "media" | "exports" | "corrections";

type TrainingRow = {
  id: string;
  email: string;
  model_target: string;
  status: string;
  size_bytes: number | null;
  sample_count: number | null;
  app_version: string | null;
  created_at: string;
  completed_at: string | null;
  metadata: Record<string, unknown>;
  r2_key: string;
  content_type: string;
};

type ConsentRow = {
  id: string;
  email: string | null;
  training_metadata_consent: boolean;
  training_audio_consent: boolean;
  chat_data_consent: boolean;
  chat_license_mode: string | null;
};

type DeletionRow = {
  id: string;
  email: string | null;
  status: string;
  due_by: string;
  created_at: string;
  install_id: string | null;
};

type ClientErrorRow = {
  id: string;
  email: string | null;
  error_code: string;
  message: string;
  app_version: string | null;
  os: string | null;
  created_at: string;
  details: Record<string, unknown>;
};

type MediaRow = {
  id: string;
  email: string;
  media_kind: "audio" | "midi";
  content_type: string;
  size_bytes: number | null;
  created_at: string;
};

type ExportPackageRow = {
  id: string;
  period_label: string;
  cutoff_from: string;
  cutoff_to: string;
  status: string;
  manifest: {
    record_counts?: Record<string, number>;
    parts?: { byte_size: number }[];
    audio_zip?: { byte_size: number };
  };
  created_at: string;
  downloaded_at: string | null;
  download_confirmed_at: string | null;
  expires_at: string;
  error: string | null;
};

type ExportDownloadLinks = {
  manifest: { url: string; filename: string };
  parts: { url: string; filename: string; byte_size: number; sha256: string }[];
  audio: { url: string; filename: string } | null;
  expires_at: string;
};

type TrainingFilters = {
  status: string;
  modelTarget: string;
  email: string;
  since: string;
  until: string;
};

const emptyTrainingFilters: TrainingFilters = {
  status: "",
  modelTarget: "",
  email: "",
  since: "",
  until: "",
};

function formatBytes(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function packageTotalBytes(manifest: ExportPackageRow["manifest"]): number {
  const parts = manifest.parts ?? [];
  const audio = manifest.audio_zip?.byte_size ?? 0;
  return parts.reduce((sum, p) => sum + (p.byte_size ?? 0), audio);
}

function periodMonthLabel(periodLabel: string, localeTag: string): string {
  const [y, m] = periodLabel.split("-").map(Number);
  if (!y || !m) return periodLabel;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat(localeTag, { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

export function AdminNeyoraDataView() {
  const { copy, locale, t } = useI18n();
  const nd = copy.adminDashboard.neyoraData;
  const localeTag = locale === "ar" ? "ar" : "en";

  const [tab, setTab] = useState<TabId>("training");
  const [loading, setLoading] = useState(true);

  const [trainingRows, setTrainingRows] = useState<TrainingRow[]>([]);
  const [trainingTotal, setTrainingTotal] = useState(0);
  const [trainingOffset, setTrainingOffset] = useState(0);
  const [draftTrainingFilters, setDraftTrainingFilters] = useState<TrainingFilters>(emptyTrainingFilters);
  const [appliedTrainingFilters, setAppliedTrainingFilters] = useState<TrainingFilters>(emptyTrainingFilters);
  const [aggregates, setAggregates] = useState<{
    byStatus: Record<string, number>;
    byTarget: Record<string, number>;
  }>({ byStatus: {}, byTarget: {} });
  const [metadataRow, setMetadataRow] = useState<TrainingRow | null>(null);

  const [consentRows, setConsentRows] = useState<ConsentRow[]>([]);
  const [deletionRows, setDeletionRows] = useState<DeletionRow[]>([]);

  const [errorRows, setErrorRows] = useState<ClientErrorRow[]>([]);
  const [errorTotal, setErrorTotal] = useState(0);
  const [errorOffset, setErrorOffset] = useState(0);
  const [errorCodeFilter, setErrorCodeFilter] = useState("");
  const [appliedErrorCode, setAppliedErrorCode] = useState("");
  const [byErrorCode, setByErrorCode] = useState<Record<string, number>>({});
  const [errorDetails, setErrorDetails] = useState<ClientErrorRow | null>(null);

  const [mediaRows, setMediaRows] = useState<MediaRow[]>([]);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [mediaLoadingId, setMediaLoadingId] = useState<string | null>(null);

  const [exportRows, setExportRows] = useState<ExportPackageRow[]>([]);
  const [exportActionId, setExportActionId] = useState<string | null>(null);
  const [exportLinks, setExportLinks] = useState<Record<string, ExportDownloadLinks>>({});

  const [correctionsSummary, setCorrectionsSummary] = useState<{
    total: number;
    by_field: Record<string, number>;
    top_pairs: { pair: string; count: number }[];
  } | null>(null);

  const limit = 50;

  const loadTraining = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(trainingOffset) });
    if (appliedTrainingFilters.status) params.set("status", appliedTrainingFilters.status);
    if (appliedTrainingFilters.modelTarget) params.set("model_target", appliedTrainingFilters.modelTarget);
    if (appliedTrainingFilters.email.trim()) params.set("email", appliedTrainingFilters.email.trim());
    if (appliedTrainingFilters.since) params.set("since", new Date(appliedTrainingFilters.since).toISOString());
    if (appliedTrainingFilters.until) params.set("until", new Date(appliedTrainingFilters.until).toISOString());
    const response = await fetch(`/api/admin/neyora/training-submissions?${params}`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as {
      submissions?: TrainingRow[];
      total?: number;
      aggregates?: { byStatus: Record<string, number>; byTarget: Record<string, number> };
    };
    setTrainingRows(body.submissions ?? []);
    setTrainingTotal(body.total ?? 0);
    setAggregates(body.aggregates ?? { byStatus: {}, byTarget: {} });
  }, [appliedTrainingFilters, trainingOffset]);

  const loadConsent = useCallback(async () => {
    const [consentRes, deletionRes] = await Promise.all([
      fetch("/api/admin/neyora/consent?limit=100&offset=0", { credentials: "include", cache: "no-store" }),
      fetch("/api/admin/neyora/deletion-requests?status=pending&limit=100&offset=0", {
        credentials: "include",
        cache: "no-store",
      }),
    ]);
    if (consentRes.ok) {
      const body = (await consentRes.json()) as { profiles?: ConsentRow[] };
      setConsentRows(body.profiles ?? []);
    }
    if (deletionRes.ok) {
      const body = (await deletionRes.json()) as { requests?: DeletionRow[] };
      setDeletionRows(body.requests ?? []);
    }
  }, []);

  const loadErrors = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(errorOffset) });
    if (appliedErrorCode.trim()) params.set("error_code", appliedErrorCode.trim());
    const response = await fetch(`/api/admin/neyora/client-errors?${params}`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as {
      errors?: ClientErrorRow[];
      total?: number;
      byErrorCode?: Record<string, number>;
    };
    setErrorRows(body.errors ?? []);
    setErrorTotal(body.total ?? 0);
    setByErrorCode(body.byErrorCode ?? {});
  }, [appliedErrorCode, errorOffset]);

  const loadExports = useCallback(async () => {
    const response = await fetch("/api/admin/neyora/export-packages?limit=24", {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as { packages?: ExportPackageRow[] };
    setExportRows(body.packages ?? []);
  }, []);

  const loadCorrections = useCallback(async () => {
    const response = await fetch("/api/admin/neyora/corrections", {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as {
      total?: number;
      by_field?: Record<string, number>;
      top_pairs?: { pair: string; count: number }[];
    };
    setCorrectionsSummary({
      total: body.total ?? 0,
      by_field: body.by_field ?? {},
      top_pairs: body.top_pairs ?? [],
    });
  }, []);

  const loadMedia = useCallback(async () => {
    const response = await fetch("/api/admin/neyora/media?limit=100&offset=0", {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as { items?: MediaRow[] };
    setMediaRows(body.items ?? []);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    if (tab === "training") await loadTraining();
    else if (tab === "consent") await loadConsent();
    else if (tab === "errors") await loadErrors();
    else if (tab === "exports") await loadExports();
    else if (tab === "corrections") await loadCorrections();
    else await loadMedia();
    setLoading(false);
  }, [tab, loadTraining, loadConsent, loadErrors, loadExports, loadCorrections, loadMedia]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function onTrainingFilterSubmit(event: FormEvent) {
    event.preventDefault();
    setTrainingOffset(0);
    setAppliedTrainingFilters(draftTrainingFilters);
  }

  function onErrorFilterSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorOffset(0);
    setAppliedErrorCode(errorCodeFilter);
  }

  async function issueExportLinks(id: string) {
    setExportActionId(id);
    const response = await fetch(`/api/admin/neyora/export-packages/${id}/download-urls`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });
    setExportActionId(null);
    if (!response.ok) return;
    const body = (await response.json()) as ExportDownloadLinks;
    setExportLinks((prev) => ({ ...prev, [id]: body }));
    void loadExports();
  }

  async function confirmExportDownload(id: string) {
    if (!window.confirm(nd.exportConfirmPrompt)) return;
    setExportActionId(id);
    await fetch(`/api/admin/neyora/export-packages/${id}/confirm-download`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });
    setExportActionId(null);
    setExportLinks((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    void loadExports();
  }

  async function presignMedia(id: string, kind: "audio" | "midi") {
    setMediaLoadingId(id);
    const response = await fetch(`/api/admin/neyora/submissions/${id}/presign`, {
      credentials: "include",
      cache: "no-store",
    });
    setMediaLoadingId(null);
    if (!response.ok) return;
    const body = (await response.json()) as { url?: string };
    if (!body.url) return;
    if (kind === "audio") {
      setMediaUrls((prev) => ({ ...prev, [id]: body.url! }));
    } else {
      window.open(body.url, "_blank", "noopener,noreferrer");
    }
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "training", label: nd.tabTraining },
    { id: "consent", label: nd.tabConsent },
    { id: "errors", label: nd.tabErrors },
    { id: "media", label: nd.tabMedia },
    { id: "exports", label: nd.tabExports },
    { id: "corrections", label: nd.tabCorrections },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{nd.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{nd.lead}</p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm transition-colors",
              tab === item.id
                ? "bg-primary/10 font-medium text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {nd.loading}
        </div>
      ) : null}

      {tab === "training" ? (
        <div className="space-y-4">
          <form
            onSubmit={onTrainingFilterSubmit}
            className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="space-y-1">
              <Label>{nd.status}</Label>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={draftTrainingFilters.status}
                onChange={(e) => setDraftTrainingFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="">{copy.adminDashboard.filterAll}</option>
                <option value="pending">pending</option>
                <option value="completed">completed</option>
                <option value="rejected">rejected</option>
                <option value="erasure_requested">erasure_requested</option>
                <option value="erased">erased</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>{nd.modelTarget}</Label>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={draftTrainingFilters.modelTarget}
                onChange={(e) => setDraftTrainingFilters((f) => ({ ...f, modelTarget: e.target.value }))}
              >
                <option value="">{copy.adminDashboard.filterAll}</option>
                <option value="lm">lm</option>
                <option value="composer">composer</option>
                <option value="performer">performer</option>
                <option value="rmvpe">rmvpe</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>{nd.email}</Label>
              <Input
                value={draftTrainingFilters.email}
                onChange={(e) => setDraftTrainingFilters((f) => ({ ...f, email: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label>{copy.adminDashboard.since}</Label>
              <Input
                type="datetime-local"
                value={draftTrainingFilters.since}
                onChange={(e) => setDraftTrainingFilters((f) => ({ ...f, since: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label>{copy.adminDashboard.until}</Label>
              <Input
                type="datetime-local"
                value={draftTrainingFilters.until}
                onChange={(e) => setDraftTrainingFilters((f) => ({ ...f, until: e.target.value }))}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit">{copy.adminDashboard.applyFilters}</Button>
            </div>
          </form>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-3 text-xs">
              <p className="mb-2 font-medium">{nd.countsByStatus}</p>
              <ul className="space-y-1 text-muted-foreground">
                {Object.entries(aggregates.byStatus).map(([key, value]) => (
                  <li key={key}>
                    {key}: {value}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-border bg-card p-3 text-xs">
              <p className="mb-2 font-medium">{nd.countsByTarget}</p>
              <ul className="space-y-1 text-muted-foreground">
                {Object.entries(aggregates.byTarget).map(([key, value]) => (
                  <li key={key}>
                    {key}: {value}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <DataTable
            headers={[nd.email, nd.modelTarget, nd.status, nd.size, nd.samples, nd.appVersion, nd.when, nd.metadata]}
            empty={trainingRows.length === 0}
            emptyLabel={copy.adminDashboard.noData}
          >
            {trainingRows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-3 py-2">{row.email}</td>
                <td className="px-3 py-2">{row.model_target}</td>
                <td className="px-3 py-2">{row.status}</td>
                <td className="px-3 py-2">{formatBytes(row.size_bytes)}</td>
                <td className="px-3 py-2">{row.sample_count ?? copy.adminDashboard.emDash}</td>
                <td className="px-3 py-2">{row.app_version ?? copy.adminDashboard.emDash}</td>
                <td className="px-3 py-2">{formatAdminDateTime(row.created_at, localeTag)}</td>
                <td className="px-3 py-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setMetadataRow(row)}>
                    {nd.viewMetadata}
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>

          <Pagination
            offset={trainingOffset}
            limit={limit}
            total={trainingTotal}
            onPrev={() => setTrainingOffset((o) => Math.max(0, o - limit))}
            onNext={() => setTrainingOffset((o) => o + limit)}
            labels={{ prev: copy.adminDashboard.prevPage, next: copy.adminDashboard.nextPage }}
          />
        </div>
      ) : null}

      {tab === "consent" ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-lg font-medium">{nd.consentTitle}</h2>
            <DataTable
              headers={[
                nd.email,
                nd.trainingMetadata,
                nd.trainingAudio,
                nd.chatData,
                nd.chatLicenseMode,
              ]}
              empty={consentRows.length === 0}
              emptyLabel={copy.adminDashboard.noData}
            >
              {consentRows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-3 py-2">{row.email ?? row.id}</td>
                  <td className="px-3 py-2">{row.training_metadata_consent ? copy.adminDashboard.yes : copy.adminDashboard.no}</td>
                  <td className="px-3 py-2">{row.training_audio_consent ? copy.adminDashboard.yes : copy.adminDashboard.no}</td>
                  <td className="px-3 py-2">{row.chat_data_consent ? copy.adminDashboard.yes : copy.adminDashboard.no}</td>
                  <td className="px-3 py-2">{row.chat_license_mode ?? copy.adminDashboard.emDash}</td>
                </tr>
              ))}
            </DataTable>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium">{nd.pendingDeletions}</h2>
            <DataTable
              headers={[nd.email, nd.status, nd.dueBy, nd.when, nd.installId]}
              empty={deletionRows.length === 0}
              emptyLabel={copy.adminDashboard.noData}
            >
              {deletionRows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="px-3 py-2">{row.email ?? copy.adminDashboard.emDash}</td>
                  <td className="px-3 py-2">{row.status}</td>
                  <td className="px-3 py-2">{formatAdminDateTime(row.due_by, localeTag)}</td>
                  <td className="px-3 py-2">{formatAdminDateTime(row.created_at, localeTag)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{row.install_id ?? copy.adminDashboard.emDash}</td>
                </tr>
              ))}
            </DataTable>
          </section>
        </div>
      ) : null}

      {tab === "errors" ? (
        <div className="space-y-4">
          <form onSubmit={onErrorFilterSubmit} className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4">
            <div className="space-y-1">
              <Label>{nd.errorCode}</Label>
              <Input value={errorCodeFilter} onChange={(e) => setErrorCodeFilter(e.target.value)} />
            </div>
            <Button type="submit">{copy.adminDashboard.applyFilters}</Button>
          </form>

          <div className="rounded-xl border border-border bg-card p-3 text-xs">
            <p className="mb-2 font-medium">{nd.errorsByCode}</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(byErrorCode)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 12)
                .map(([code, count]) => (
                  <button
                    key={code}
                    type="button"
                    className="rounded-md border border-border px-2 py-1 hover:bg-muted"
                    onClick={() => {
                      setErrorCodeFilter(code);
                      setAppliedErrorCode(code);
                      setErrorOffset(0);
                    }}
                  >
                    {code} ({count})
                  </button>
                ))}
            </div>
          </div>

          <DataTable
            headers={[nd.errorCode, nd.email, nd.appVersion, nd.os, nd.when, nd.details]}
            empty={errorRows.length === 0}
            emptyLabel={copy.adminDashboard.noData}
          >
            {errorRows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-3 py-2 font-mono text-xs">{row.error_code}</td>
                <td className="px-3 py-2">{row.email ?? copy.adminDashboard.emDash}</td>
                <td className="px-3 py-2">{row.app_version ?? copy.adminDashboard.emDash}</td>
                <td className="px-3 py-2">{row.os ?? copy.adminDashboard.emDash}</td>
                <td className="px-3 py-2">{formatAdminDateTime(row.created_at, localeTag)}</td>
                <td className="px-3 py-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => setErrorDetails(row)}>
                    {nd.viewDetails}
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>

          <Pagination
            offset={errorOffset}
            limit={limit}
            total={errorTotal}
            onPrev={() => setErrorOffset((o) => Math.max(0, o - limit))}
            onNext={() => setErrorOffset((o) => o + limit)}
            labels={{ prev: copy.adminDashboard.prevPage, next: copy.adminDashboard.nextPage }}
          />
        </div>
      ) : null}

      {tab === "corrections" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {nd.correctionsTotal}: {correctionsSummary?.total ?? 0}
            </p>
            <Button type="button" variant="outline" size="sm" asChild>
              <a href="/api/admin/neyora/corrections?export=jsonl" download>
                {nd.correctionsExport}
              </a>
            </Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold">{nd.correctionsByField}</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {Object.entries(correctionsSummary?.by_field ?? {}).map(([field, count]) => (
                  <li key={field}>
                    {field}: {count}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold">{nd.correctionsTopPairs}</h2>
              <ul className="mt-2 space-y-1 text-sm font-mono">
                {(correctionsSummary?.top_pairs ?? []).map((row) => (
                  <li key={row.pair}>
                    {row.pair} ({row.count})
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "exports" ? (
        <div className="space-y-4">
          <DataTable
            headers={[
              nd.exportPeriod,
              nd.exportStatus,
              nd.exportCounts,
              nd.exportTotalSize,
              nd.exportDownloaded,
              nd.exportExpires,
              "",
            ]}
            empty={exportRows.length === 0}
            emptyLabel={copy.adminDashboard.noData}
          >
            {exportRows.map((row) => {
              const monthLabel = periodMonthLabel(row.period_label, localeTag);
              const links = exportLinks[row.id];
              const counts = row.manifest?.record_counts ?? {};
              const countSummary = Object.entries(counts)
                .map(([key, value]) => `${key}: ${value}`)
                .join(", ");
              return (
                <tr key={row.id} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    <span className="font-medium">{row.period_label}</span>
                    <p className="text-xs text-muted-foreground">{monthLabel}</p>
                  </td>
                  <td className="px-3 py-2">
                    {row.status}
                    {row.status === "building" ? (
                      <p className="text-xs text-muted-foreground">{nd.exportBuilding}</p>
                    ) : null}
                    {row.status === "failed" && row.error ? (
                      <p className="text-xs text-destructive">{row.error.slice(0, 120)}</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 max-w-xs text-xs text-muted-foreground">{countSummary || copy.adminDashboard.emDash}</td>
                  <td className="px-3 py-2">{formatBytes(packageTotalBytes(row.manifest))}</td>
                  <td className="px-3 py-2 text-xs">
                    {row.download_confirmed_at
                      ? nd.exportConfirmed
                      : row.downloaded_at
                        ? formatAdminDateTime(row.downloaded_at, localeTag)
                        : nd.exportNotYet}
                  </td>
                  <td className="px-3 py-2 text-xs">{formatAdminDateTime(row.expires_at, localeTag)}</td>
                  <td className="px-3 py-2 space-y-2">
                    {row.status === "ready" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={exportActionId === row.id}
                          onClick={() => void issueExportLinks(row.id)}
                        >
                          {exportActionId === row.id ? nd.loading : t(nd.downloadMonthData, { month: monthLabel })}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={exportActionId === row.id || !row.downloaded_at}
                          onClick={() => void confirmExportDownload(row.id)}
                        >
                          {nd.exportConfirm}
                        </Button>
                        {links ? (
                          <div className="rounded-lg border border-border bg-muted/30 p-2 text-xs space-y-1">
                            <p className="font-medium">{nd.exportManifest}</p>
                            <a className="text-primary underline" href={links.manifest.url}>
                              {links.manifest.filename}
                            </a>
                            {links.parts.map((part) => (
                              <p key={part.sha256}>
                                <a className="text-primary underline" href={part.url}>
                                  {part.filename}
                                </a>{" "}
                                ({formatBytes(part.byte_size)})
                              </p>
                            ))}
                            {links.audio ? (
                              <p>
                                {nd.exportAudioZip}:{" "}
                                <a className="text-primary underline" href={links.audio.url}>
                                  {links.audio.filename}
                                </a>
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </div>
      ) : null}

      {tab === "media" ? (
        <div className="space-y-4">
          <DataTable
            headers={[nd.email, nd.mediaKind, nd.size, nd.when, nd.playback]}
            empty={mediaRows.length === 0}
            emptyLabel={copy.adminDashboard.noData}
          >
            {mediaRows.map((row) => (
              <tr key={row.id} className="border-t border-border align-top">
                <td className="px-3 py-2">{row.email}</td>
                <td className="px-3 py-2">{row.media_kind}</td>
                <td className="px-3 py-2">{formatBytes(row.size_bytes)}</td>
                <td className="px-3 py-2">{formatAdminDateTime(row.created_at, localeTag)}</td>
                <td className="px-3 py-2 space-y-2">
                  {row.media_kind === "audio" ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={mediaLoadingId === row.id}
                        onClick={() => void presignMedia(row.id, "audio")}
                      >
                        {mediaLoadingId === row.id ? nd.loading : nd.loadAudio}
                      </Button>
                      {mediaUrls[row.id] ? (
                        <audio controls preload="none" className="w-full max-w-md" src={mediaUrls[row.id]}>
                          <track kind="captions" />
                        </audio>
                      ) : null}
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={mediaLoadingId === row.id}
                      onClick={() => void presignMedia(row.id, "midi")}
                    >
                      {mediaLoadingId === row.id ? nd.loading : nd.downloadMidi}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </div>
      ) : null}

      {metadataRow ? (
        <DetailsDrawer title={nd.metadataTitle} onClose={() => setMetadataRow(null)}>
          <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(metadataRow.metadata, null, 2)}
          </pre>
          <p className="mt-3 text-xs text-muted-foreground">
            {nd.completedAt}:{" "}
            {metadataRow.completed_at
              ? formatAdminDateTime(metadataRow.completed_at, localeTag)
              : copy.adminDashboard.emDash}
          </p>
        </DetailsDrawer>
      ) : null}

      {errorDetails ? (
        <DetailsDrawer title={nd.errorDetailsTitle} onClose={() => setErrorDetails(null)}>
          <p className="text-sm font-medium">{errorDetails.message}</p>
          <pre className="mt-3 max-h-[70vh] overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(errorDetails.details, null, 2)}
          </pre>
        </DetailsDrawer>
      ) : null}
    </div>
  );
}

function DataTable({
  headers,
  children,
  empty,
  emptyLabel,
}: {
  headers: string[];
  children: ReactNode;
  empty: boolean;
  emptyLabel: string;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
          <tr>
            {headers.map((header) => (
              <th key={header} className="px-3 py-2 font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{empty ? <tr><td className="px-3 py-6 text-muted-foreground" colSpan={headers.length}>{emptyLabel}</td></tr> : children}</tbody>
      </table>
    </div>
  );
}

function Pagination({
  offset,
  limit,
  total,
  onPrev,
  onNext,
  labels,
}: {
  offset: number;
  limit: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  labels: { prev: string; next: string };
}) {
  const canPrev = offset > 0;
  const canNext = offset + limit < total;
  return (
    <div className="flex gap-2">
      <Button type="button" variant="outline" disabled={!canPrev} onClick={onPrev}>
        {labels.prev}
      </Button>
      <Button type="button" variant="outline" disabled={!canNext} onClick={onNext}>
        {labels.next}
      </Button>
    </div>
  );
}

function DetailsDrawer({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="flex h-full w-full max-w-lg flex-col rounded-2xl border border-border bg-background shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 hover:bg-muted" aria-label="Close">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-4">{children}</div>
      </div>
    </div>
  );
}