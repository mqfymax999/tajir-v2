import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useLocation,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { PackagePlus, ScanBarcode, Smartphone } from "lucide-react";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { ActivationGate } from "../components/pos/ActivationGate";
import { ExchangeRateInput } from "../components/pos/ExchangeRateInput";
import { SettingsDialog } from "../components/pos/SettingsDialog";
import { LowStockDialog } from "../components/pos/LowStockDialog";
import { MobileScannerPage } from "../components/pos/MobileScanner";
import { OwnerApp } from "../components/pos/OwnerApp";
import { OwnerMessageDialog, RemoteLockScreen } from "../components/pos/OwnerControlLayer";
import { ThemeColors } from "../components/pos/ThemeColors";
import { Toaster } from "../components/ui/sonner";
import { initializePosSync, pollOwnerControl, usePosState } from "../lib/pos/store";
import {
  getOwnerMode,
  getServerOwnerMode,
  subscribeOwnerMode,
} from "../lib/pos/owner-session";
import "../lib/pos/install";
import { registerOfflineSupport } from "../lib/pwa-register";
import { getServerSyncStatus, getSyncStatus, subscribeSync } from "../lib/pos/sync";
import { Button } from "../components/ui/button";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { toggleFinancialPrivacy, useFinancialPrivacy } from "../lib/pos/privacy";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#1e3160" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "نقطة البيع" },
      { title: "نقطة البيع" },
      { name: "description", content: "نظام نقطة البيع وإدارة المنتجات." },
      { property: "og:title", content: "نقطة البيع" },
      {
        property: "og:description",
        content: "نظام نقطة البيع وإدارة المنتجات.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(new URLSearchParams(location.search).get("mode")!=="owner")return;var n=(localStorage.getItem("pos-owner-store-name-v1")||"").trim();var t=n?"إدارة - "+n:"إدارة المتجر";document.title=t;var m=document.querySelector('link[rel="manifest"]');if(m)m.href="/manifest-owner.json";var i=document.querySelector('link[rel="icon"]');if(i)i.href="/owner-icon.svg";var a=document.querySelector('link[rel="apple-touch-icon"]');if(a)a.href="/owner-icon.svg";var mt=document.querySelector('meta[name="apple-mobile-web-app-title"]');if(mt)mt.setAttribute("content",t);}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const navLink =
  "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-primary-foreground/80 transition-colors hover:bg-primary-foreground/10";
const navActive = { className: "bg-primary-foreground !text-primary hover:bg-primary-foreground" };

function PosSyncInitializer() {
  useEffect(() => {
    void initializePosSync();
    const retry = () => {
      void initializePosSync(true);
    };
    window.addEventListener("online", retry);
    // The owner's remote commands: checked every 30 s, only while this screen is visible.
    const poll = () => {
      if (document.visibilityState === "visible") void pollOwnerControl();
    };
    const timer = window.setInterval(poll, 30_000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    void registerOfflineSupport();
  }, []);
  const location = useLocation();
  const ownerMode = useSyncExternalStore(subscribeOwnerMode, getOwnerMode, getServerOwnerMode);
  const { settings } = usePosState();
  const isOwner = ownerMode || new URLSearchParams(location.searchStr).get("mode") === "owner";

  useEffect(() => {
    const cleanStoreName = settings?.storeName?.trim() || "المتجر";
    const dynamicTitle = isOwner ? `إدارة - ${cleanStoreName}` : cleanStoreName;
    document.title = dynamicTitle;

    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute("content", dynamicTitle);

    const manifestObj = {
      name: dynamicTitle,
      short_name: dynamicTitle,
      start_url: isOwner ? "/?mode=owner" : "/",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: settings?.colors?.primary || "#1e3160",
      icons: [
        {
          src: `${window.location.origin}/favicon.svg`,
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any maskable",
        },
        {
          src: `${window.location.origin}/apple-touch-icon.png`,
          sizes: "180x180",
          type: "image/png",
          purpose: "any",
        },
      ],
    };

    const blob = new Blob([JSON.stringify(manifestObj)], { type: "application/manifest+json" });
    const blobUrl = URL.createObjectURL(blob);
    const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    if (manifestLink) {
      manifestLink.href = blobUrl;
    }
    return () => URL.revokeObjectURL(blobUrl);
  }, [isOwner, settings?.storeName, settings?.colors?.primary]);

  const scannerPeer = new URLSearchParams(location.searchStr).get("scanner");
  if (scannerPeer !== null) {
    return (
      <QueryClientProvider client={queryClient}>
        <MobileScannerPage peerId={scannerPeer} />
        <Toaster dir="rtl" position="top-center" richColors />
      </QueryClientProvider>
    );
  }
  if (isOwner) {
    return (
      <QueryClientProvider client={queryClient}>
        <OwnerApp />
        <Toaster dir="rtl" position="top-center" richColors />
      </QueryClientProvider>
    );
  }
  return <StoreApplication queryClient={queryClient} />;
}

function StoreApplication({ queryClient }: { queryClient: QueryClient }) {
  const { settings, control } = usePosState();
  const { storeName } = settings;
  const numbersHidden = useFinancialPrivacy();
  const syncStatus = useSyncExternalStore(subscribeSync, getSyncStatus, getServerSyncStatus);

  return (
    <QueryClientProvider client={queryClient}>
      <ActivationGate>
        <PosSyncInitializer />
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <ThemeColors />
        <OwnerMessageDialog />
        {control.locked ? (
          <RemoteLockScreen />
        ) : (
        <div className="min-h-screen bg-background">
          <header className="sticky top-0 z-40 bg-primary text-primary-foreground shadow-md">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                {settings.showHeaderLogo && (settings.storeLogo || settings.receipt.logo) ? (
                  <img
                    src={settings.storeLogo || settings.receipt.logo || ""}
                    alt={storeName}
                    className="size-10 shrink-0 rounded-full object-cover ring-2 ring-primary-foreground/20"
                  />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/10">
                    <Smartphone className="size-5" aria-hidden />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold leading-tight">{storeName}</p>
                  {syncStatus === "offline" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-auto px-0 py-0.5 text-xs text-primary-foreground/85 hover:bg-transparent hover:text-primary-foreground"
                      onClick={() => {
                        void initializePosSync(true);
                      }}
                    >
                      إعادة إرسال التغييرات
                    </Button>
                  )}
                </div>
              </div>
              <ExchangeRateInput />
              <LowStockDialog />
              <Button
                type="button"
                variant="ghost"
                className="bg-primary-foreground/10 font-bold text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground"
                aria-pressed={numbersHidden}
                onClick={toggleFinancialPrivacy}
              >
                {numbersHidden ? "إظهار الأرقام" : "إخفاء الأرقام"}
              </Button>
              <SettingsDialog />
              <nav
                aria-label="الشاشات"
                className="flex gap-1 rounded-lg bg-primary-foreground/10 p-1"
              >
                <Link
                  to="/"
                  activeOptions={{ exact: true }}
                  className={navLink}
                  activeProps={navActive}
                >
                  <PackagePlus className="size-4" aria-hidden />
                  المنتجات والباركود
                </Link>
                <Link to="/cashier" className={navLink} activeProps={navActive}>
                  <ScanBarcode className="size-4" aria-hidden />
                  نقطة البيع
                </Link>
              </nav>
            </div>
          </header>
          <Outlet />
        </div>
        )}
      </ActivationGate>
      <Toaster dir="rtl" position="top-center" richColors />
    </QueryClientProvider>
  );
}
