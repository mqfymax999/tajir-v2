// The only place the offline service worker is registered. It runs on the published site
// only: in previews, iframes and development it removes any worker left from an earlier visit.
const SW_URL = "/sw.js";
const PROJECT_ID = "854f7b4c-ac07-4820-8531-1c8fa33e9a06";
const LOVABLE_HOSTS = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;

function isPreviewHost(hostname: string): boolean {
  const label = hostname.split(".")[0] ?? "";
  const lovableHost = LOVABLE_HOSTS.some((suffix) => hostname.endsWith(suffix));
  return (
    (lovableHost && (PREVIEW_LABEL.test(label) || label === `project--${PROJECT_ID}-dev`)) ||
    ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"].some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    )
  );
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function unregisterAppWorkers(): Promise<void> {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations
      .filter((registration) =>
        [registration.active, registration.waiting, registration.installing].some(
          (worker) => worker && new URL(worker.scriptURL).pathname === SW_URL,
        ),
      )
      .map((registration) => registration.unregister()),
  );
}

export async function registerOfflineSupport(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    const refused =
      !import.meta.env.PROD ||
      inIframe() ||
      isPreviewHost(window.location.hostname.toLowerCase()) ||
      new URLSearchParams(window.location.search).get("sw") === "off";
    if (refused) {
      await unregisterAppWorkers();
      return;
    }
    const registration = await navigator.serviceWorker.register(SW_URL);
    // The worker only keeps pages loaded after it took control, so keep this first page too.
    try {
      const cache = await caches.open(`workbox-runtime-${registration.scope}`);
      if (!(await cache.match(window.location.pathname))) await cache.add(window.location.pathname);
    } catch {
      // The page is kept at the next visit instead.
    }
  } catch (error) {
    console.error("Offline support could not start", error);
  }
}
