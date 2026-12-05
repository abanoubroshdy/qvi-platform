import { AdminNeyoraDataView } from "@/components/admin/AdminNeyoraDataView";
import { buildPageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export const metadata = buildPageMetadata({
  title: "Neyora Data",
  description: "Neyora training telemetry and client diagnostics.",
  path: "/admin/neyora",
});

export default function AdminNeyoraPage() {
  return <AdminNeyoraDataView />;
}