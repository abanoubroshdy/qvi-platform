import Link from "next/link";

export const metadata = {
  title: "Offline",
  robots: { index: false, follow: false },
};

export default function AdminOfflinePage() {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-lg flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <p className="text-lg font-semibold" dir="rtl">
        أنت غير متصل
      </p>
      <p className="text-lg font-semibold">You are offline</p>
      <p className="text-sm text-muted-foreground" dir="rtl">
        تحقق من الاتصال ثم أعد فتح لوحة الإدارة.
      </p>
      <p className="text-sm text-muted-foreground">Check your connection, then reopen the admin dashboard.</p>
      <Link
        href="/admin"
        className="mt-2 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
      >
        /admin
      </Link>
    </div>
  );
}