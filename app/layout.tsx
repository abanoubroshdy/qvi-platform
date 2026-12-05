import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AppProviders } from "@/components/AppProviders";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { AdSenseHeadScript } from "@/components/AdSenseHeadScript";
import { CloudflareWebAnalyticsScript } from "@/components/CloudflareWebAnalyticsScript";
import { adsenseVerificationClient } from "@/lib/adsense";
import { localeFromPath } from "@/lib/i18n/locale-path";
import { pageMeta } from "@/lib/page-meta";
import { openGraphImage } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import "./globals.css";

/**
 * Type scale: 12 / 14 / 16 / 20 / 24 / 32 / 48, with comfortable line-heights.
 * Headings 600–700, body 400–500.
 * Latin uses Inter. Arabic glyphs fall through to IBM Plex Sans Arabic.
 * Fonts load at runtime via @import in globals.css (no next/font build fetch).
 */

const defaultOg = openGraphImage("/");

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: pageMeta.home.title,
    template: "%s | QVI",
  },
  description: siteConfig.description,
  keywords: [...siteConfig.keywords],
  authors: [{ name: siteConfig.fullName, url: siteConfig.url }],
  creator: siteConfig.name,
  publisher: siteConfig.fullName,
  applicationName: siteConfig.name,
  category: "music",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: siteConfig.fullName,
    title: pageMeta.home.title,
    description: siteConfig.description,
    images: [defaultOg],
  },
  twitter: {
    card: "summary_large_image",
    title: pageMeta.home.title,
    description: siteConfig.description,
    images: [defaultOg.url],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  other: {
    "google-adsense-account": adsenseVerificationClient(),
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8FAFC" },
    { media: "(prefers-color-scheme: dark)", color: "#0B1220" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pathname = headers().get("x-qvi-pathname") ?? "/";
  const locale = localeFromPath(pathname);
  const dir = locale === "ar" ? "rtl" : "ltr";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  return (
    <html lang={locale} dir={dir} data-locale={locale} suppressHydrationWarning>
      <head>
        {!isAdmin ? <link rel="manifest" href="/manifest.webmanifest" /> : null}
        <AdSenseHeadScript />
      </head>
      <body className="min-h-screen font-sans">
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/brand.css?v=13" />
        <AppProviders initialLocale={locale}>
          <div className="qvi-shell flex min-h-screen flex-col">
            <Header />
            <main className="flex-1">{children}</main>
            <Footer />
          </div>
        </AppProviders>
        <CloudflareWebAnalyticsScript />
      </body>
    </html>
  );
}
