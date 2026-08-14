"use client";

import { useEffect } from "react";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    if (process.env.NODE_ENV === "development") {
      const clearStaleDevelopmentWorker = async () => {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((registration) => registration.unregister()));

        if ("caches" in window) {
          const cacheNames = await window.caches.keys();
          await Promise.all(
            cacheNames
              .filter((cacheName) => cacheName.startsWith("temai-"))
              .map((cacheName) => window.caches.delete(cacheName)),
          );
        }

        if (
          navigator.serviceWorker.controller &&
          window.sessionStorage.getItem("temai-dev-worker-cleared") !== "1"
        ) {
          window.sessionStorage.setItem("temai-dev-worker-cleared", "1");
          window.location.reload();
        }
      };

      clearStaleDevelopmentWorker().catch(() => undefined);
      return;
    }

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => registration.update())
      .catch(() => undefined);
  }, []);
  return null;
}
