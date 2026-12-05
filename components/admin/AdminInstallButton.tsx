"use client";

import { Download, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

export function AdminInstallButton({ className }: { className?: string }) {
  const { copy } = useI18n();
  const pwa = copy.adminDashboard.pwa;
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStandalone(isStandalone());

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferred(null);
      setStandalone(true);
      setManualOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const onInstallClick = useCallback(async () => {
    if (standalone) return;
    if (!deferred) {
      setManualOpen(true);
      return;
    }
    setBusy(true);
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === "accepted") {
        setDeferred(null);
        setStandalone(true);
      }
    } finally {
      setBusy(false);
    }
  }, [deferred, standalone]);

  if (standalone) {
    return (
      <span className={cn("text-xs text-muted-foreground", className)} role="status">
        {pwa.installed}
      </span>
    );
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={cn("gap-1.5", className)}
        disabled={busy}
        onClick={() => void onInstallClick()}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden />
        {busy ? pwa.installing : pwa.install}
      </Button>
      {manualOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-pwa-manual-title"
          onClick={() => setManualOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 id="admin-pwa-manual-title" className="text-base font-semibold">
                {pwa.manualTitle}
              </h2>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 shrink-0"
                aria-label={pwa.close}
                onClick={() => setManualOpen(false)}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <div className="space-y-4 text-sm text-muted-foreground">
              <div dir="rtl" className="space-y-1 rounded-xl bg-muted/50 p-3 text-foreground">
                <p className="font-medium text-foreground">{pwa.manualAndroidTitle}</p>
                <p>{pwa.manualAndroidBody}</p>
              </div>
              <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-foreground">
                <p className="font-medium text-foreground">{pwa.manualWindowsTitle}</p>
                <p>{pwa.manualWindowsBody}</p>
              </div>
              <p className="text-xs">{pwa.manualNote}</p>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}