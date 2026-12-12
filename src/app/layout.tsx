import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "StockFlow",
  title: {
    default: "StockFlow — Inventory & Operations Management",
    template: "%s | StockFlow",
  },
  description:
    "Intelligent Inventory & Operations Management System (BBAT104 TQM — Q13 Faster Search & Retrieval)",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "StockFlow",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#090909" },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=window.localStorage.getItem("stockflow-theme");var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var t=(s==="dark"||s==="light")?s:(d?"dark":"light");document.documentElement.classList.toggle("dark",t==="dark");document.documentElement.style.colorScheme=t;}catch(e){}try{window.__stockflowDeferredPrompt=null;window.__stockflowAppInstalled=false;window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__stockflowDeferredPrompt=e;window.dispatchEvent(new CustomEvent("stockflow:beforeinstallprompt"));});window.addEventListener("appinstalled",function(){window.__stockflowDeferredPrompt=null;window.__stockflowAppInstalled=true;window.dispatchEvent(new CustomEvent("stockflow:appinstalled"));});}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
