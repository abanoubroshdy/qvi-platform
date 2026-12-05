"use client";

import { useEffect } from "react";

export function AdminPwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const register = async () => {
      try {
        await navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" });
      } catch {
        // Install prompt may still work when registration fails (e.g. local HTTP).
      }
    };
    void register();
  }, []);

  return null;
}