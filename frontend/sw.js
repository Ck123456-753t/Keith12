"use strict";

const CACHE_PREFIX = "primetask-workspace-";
const CACHE_NAME = "primetask-workspace-v6";
const MANIFEST_PATH = "/offline-precache.json";

function isProtectedPath(pathname) {
  return (
    /^\/dashboard\/admin(?:\/|$)/i.test(pathname) ||
    /^\/dashboard\/services\/[^/]+\/admin(?:\/|$)/i.test(pathname) ||
    /^\/operators?(?:\/|$)/i.test(pathname)
  );
}

function isApiPath(pathname) {
  return /^\/api(?:\/|$)/i.test(pathname);
}

function isSafeResponse(response) {
  if (!response || !response.ok || response.type === "opaque") {
    return false;
  }

  const control = (
    response.headers.get("Cache-Control") || ""
  ).toLowerCase();

  if (
    control.includes("no-store") ||
    control.includes("private") ||
    control.includes("no-cache")
  ) {
    return false;
  }

  return true;
}

async function getManifest() {
  const cache = await caches.open(CACHE_NAME);

  let response = await cache.match(MANIFEST_PATH);

  if (!response) {
    response = await fetch(MANIFEST_PATH, {
      cache: "no-store",
      credentials: "omit"
    });
  }

  if (!response || !response.ok) {
    throw new Error("Offline manifest unavailable.");
  }

  const manifest = await response.json();

  if (
    !manifest ||
    !Array.isArray(manifest.pages) ||
    !Array.isArray(manifest.assets)
  ) {
    throw new Error("Invalid offline manifest.");
  }

  return {
    pages: manifest.pages.filter(path =>
      typeof path === "string" &&
      path.startsWith("/") &&
      !isProtectedPath(path) &&
      !isApiPath(path)
    ),
    assets: manifest.assets.filter(path =>
      typeof path === "string" &&
      path.startsWith("/") &&
      !isProtectedPath(path) &&
      !isApiPath(path) &&
      path !== "/sw.js"
    )
  };
}

function canonicalPagePath(pathname, pages) {
  if (pathname === "/" && pages.includes("/index.html")) {
    return "/index.html";
  }

  if (pages.includes(pathname)) {
    return pathname;
  }

  const cleanPath = pathname.replace(/\/$/, "");

  const htmlPath = cleanPath + ".html";
  if (pages.includes(htmlPath)) {
    return htmlPath;
  }

  const indexPath = cleanPath + "/index.html";
  if (pages.includes(indexPath)) {
    return indexPath;
  }

  return null;
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Save the manifest first so it survives worker restarts.
    const manifestResponse = await fetch(MANIFEST_PATH, {
      cache: "reload",
      credentials: "omit"
    });

    if (!isSafeResponse(manifestResponse)) {
      throw new Error("Could not download offline manifest.");
    }

    await cache.put(MANIFEST_PATH, manifestResponse.clone());

    const manifest = await manifestResponse.json();

    const resources = [
      ...manifest.pages,
      ...manifest.assets
    ].filter(path =>
      typeof path === "string" &&
      path.startsWith("/") &&
      !isProtectedPath(path) &&
      !isApiPath(path) &&
      path !== "/sw.js" &&
      path !== MANIFEST_PATH
    );

    let saved = 0;
    let failed = 0;

    await Promise.all(resources.map(async path => {
      try {
        const response = await fetch(path, {
          cache: "reload",
          credentials: "omit"
        });

        if (!isSafeResponse(response)) {
          throw new Error("Unsafe or unavailable response");
        }

        await cache.put(path, response);
        saved++;
      } catch (error) {
        failed++;
        console.warn("Offline resource not cached:", path, error);
      }
    }));

    console.log(
      `PrimeTask offline cache: ${saved}/${resources.length} resources saved; ${failed} failed.`
    );

    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();

    await Promise.all(
      keys
        .filter(key =>
          key.startsWith(CACHE_PREFIX) &&
          key !== CACHE_NAME
        )
        .map(key => caches.delete(key))
    );

    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Never intercept APIs, protected routes or authorization requests.
  if (
    isApiPath(url.pathname) ||
    isProtectedPath(url.pathname) ||
    request.headers.has("Authorization")
  ) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const manifest = await getManifest();
        const pagePath = canonicalPagePath(
          url.pathname,
          manifest.pages
        );

        try {
          const response = await fetch(request);

          if (
            pagePath &&
            !url.search &&
            isSafeResponse(response) &&
            (response.headers.get("Content-Type") || "")
              .toLowerCase()
              .includes("text/html")
          ) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(pagePath, response.clone());
          }

          return response;
        } catch (error) {
          // Do not serve cached pages for token-bearing URLs.
          if (url.search || !pagePath) {
            return (
              await caches.match("/offline.html") ||
              Response.error()
            );
          }

          return (
            await caches.match(pagePath) ||
            await caches.match("/offline.html") ||
            Response.error()
          );
        }
      } catch (error) {
        return (
          await caches.match("/offline.html") ||
          Response.error()
        );
      }
    })());

    return;
  }

  // Cache eligible static resources from nested frontend directories.
  if (
    /\.(?:css|js|png|jpe?g|svg|webp|ico|woff2?|ttf)$/i.test(url.pathname) ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith((async () => {
      const cached = await caches.match(request);

      if (cached) {
        return cached;
      }

      try {
        const response = await fetch(request);

        if (isSafeResponse(response)) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }

        return response;
      } catch (error) {
        return Response.error();
      }
    })());
  }
});

// Preserve existing push notification functionality.
self.addEventListener("push", event => {
  let payload = {};

  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = {
      body: event.data
        ? event.data.text()
        : "You have a new account notification."
    };
  }

  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.slice(0, 120)
      : "PrimeTask Workspace";

  const body =
    typeof payload.body === "string" && payload.body.trim()
      ? payload.body.slice(0, 240)
      : "You have a new account notification.";

  let target = "/dashboard/";

  if (
    typeof payload.url === "string" &&
    payload.url.startsWith("/") &&
    !payload.url.startsWith("//")
  ) {
    const parsed = new URL(payload.url, self.location.origin);

    if (!isProtectedPath(parsed.pathname)) {
      target = parsed.pathname + parsed.search;
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: new URL("/assets/primetask-logo.png", self.location.origin).href,
      badge: new URL("/assets/notification-badge.svg", self.location.origin).href,
      tag: payload.notificationId
        ? `ptw-${String(payload.notificationId).slice(0, 100)}`
        : "ptw-account",
      data: { url: target },
      renotify: false
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();

  const target = new URL(
    event.notification.data && event.notification.data.url
      ? event.notification.data.url
      : "/dashboard/",
    self.location.origin
  );

  if (isProtectedPath(target.pathname)) {
    target.pathname = "/dashboard/";
    target.search = "";
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    for (const client of windows) {
      if (
        client.url.startsWith(self.location.origin) &&
        "focus" in client
      ) {
        await client.navigate(target.href);
        return client.focus();
      }
    }

    return self.clients.openWindow(target.href);
  })());
});
