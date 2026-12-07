const VERSION_META = 'meta[name="mx-patrol-version"]';

function hasUnsavedInput() {
  const active = document.activeElement;
  if (active?.matches("input, textarea, select, [contenteditable='true']")) return true;
  return [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type='hidden']), textarea")]
    .some((input) => input.value !== input.defaultValue);
}

export function startPwaUpdates(reload = () => window.location.reload()) {
  if (!("serviceWorker" in navigator)) return;

  const currentVersion = document.querySelector<HTMLMetaElement>(VERSION_META)?.content;
  let hadController = Boolean(navigator.serviceWorker.controller);
  let refreshPending = false;
  let checking = false;

  const refreshIfSafe = () => {
    if (!refreshPending || document.visibilityState !== "visible" || !navigator.onLine || hasUnsavedInput()) return;
    refreshPending = false;
    reload();
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    refreshPending = true;
    refreshIfSafe();
  });

  const checkForUpdate = async () => {
    if (checking || !navigator.onLine) return;
    checking = true;
    try {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
      if (currentVersion) {
        const response = await fetch("/app-version.json", { cache: "no-store" });
        if (response.ok) {
          const { version } = await response.json() as { version?: string };
          if (version && version !== currentVersion) {
            await registration.update();
          }
        }
      }
      refreshIfSafe();
    } catch (error) {
      console.warn("[PWA] Update check deferred", error);
    } finally {
      checking = false;
    }
  };

  const onLoad = () => { void checkForUpdate(); };
  const onOnline = () => { void checkForUpdate(); };
  const onFocus = () => { void checkForUpdate(); refreshIfSafe(); };
  const onVisible = () => {
    if (document.visibilityState === "visible") void checkForUpdate();
  };
  window.addEventListener("load", onLoad, { once: true });
  window.addEventListener("online", onOnline);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisible);
  document.addEventListener("focusout", refreshIfSafe);
  return () => {
    window.removeEventListener("load", onLoad);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisible);
    document.removeEventListener("focusout", refreshIfSafe);
  };
}
