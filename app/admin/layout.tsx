import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AdminPwaRegister } from "@/components/admin/AdminPwaRegister";
import { AdminShell } from "@/components/admin/AdminShell";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  manifest: "/admin/manifest.webmanifest",
  themeColor: "#4338CA",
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