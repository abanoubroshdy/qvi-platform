import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AdminPwaRegister } from "@/components/admin/AdminPwaRegister";
import { AdminShell } from "@/components/admin/AdminShell";

export const viewport: Viewport = {
  themeColor: "#4338CA",
};

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  manifest: "/admin/manifest.webmanifest",
  applicationName: "QVI Admin",
  appleWebApp: {
    capable: true,
    title: "QVI Admin",
    statusBarStyle: "black-translucent",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AdminPwaRegister />
      <AdminShell>{children}</AdminShell>
    </>
  );
}