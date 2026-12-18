export const RELOAD_SCROLL_RESET_SCRIPT = `(() => {
  try {
    const nav = performance.getEntriesByType?.("navigation")?.[0];
    if (!nav || nav.type !== "reload") {
      return;
    }

    if (window.location.hash) {
      const targetId = decodeURIComponent(window.location.hash.slice(1));
      if (!targetId) {
        return;
      }
      // On streamed HTML reloads, Firefox can discard native fragment scrolling
      // before the target chunk arrives, leaving scrollY at 0. Restore the anchor
      // only if the browser did not scroll and the user has not interacted.
      let hashUserInteracted = false;
      const markHashUserInteracted = () => {
        hashUserInteracted = true;
      };
      const restoreHashAnchor = () => {
        if (hashUserInteracted || window.scrollY > 0 || !window.location.hash) {
          return;
        }
        const target = document.getElementById(targetId);
        if (!target) {
          return;
        }
        const rect = target.getBoundingClientRect();
        if (rect.top > 1 || rect.bottom < 0) {
          target.scrollIntoView({ behavior: "instant" });
        }
      };
      const cleanupHashListeners = () => {
        window.removeEventListener("wheel", markHashUserInteracted);
        window.removeEventListener("touchstart", markHashUserInteracted);
        window.removeEventListener("touchmove", markHashUserInteracted);
        window.removeEventListener("pointerdown", markHashUserInteracted);
      };
      window.addEventListener("wheel", markHashUserInteracted, { passive: true, once: true });
      window.addEventListener("touchstart", markHashUserInteracted, { passive: true, once: true });
      window.addEventListener("touchmove", markHashUserInteracted, { passive: true, once: true });
      window.addEventListener("pointerdown", markHashUserInteracted, { passive: true, once: true });
      if (document.readyState === "loading") {
        window.addEventListener("DOMContentLoaded", restoreHashAnchor, { once: true });
      } else {
        restoreHashAnchor();
      }
      if (document.readyState === "complete") {
        cleanupHashListeners();
      } else {
        window.addEventListener(
          "load",
          () => {
            restoreHashAnchor();
            cleanupHashListeners();
          },
          { once: true },
        );
      }
      return;
    }

    const prevRestoration =
      "scrollRestoration" in history ? history.scrollRestoration : undefined;
    if ("scrollRestoration" in history) {
      window.__petshopPrevScrollRestoration = prevRestoration;
      history.scrollRestoration = "manual";
    }

    window.__petshopReloadScrollResetPending = true;
    window.__petshopReloadScrollResetFinalized = false;
    window.__petshopReloadUserInteracted = false;
    window.__petshopReloadResetDoneAtLoad = false;

    let rafId = null;
    let fallbackTimerId = null;

    const resetTop = () => {
      if (!window.__petshopReloadUserInteracted && !window.location.hash) {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
    };

    const removeResetListeners = () => {
      window.removeEventListener("DOMContentLoaded", onDomContentLoaded);
      window.removeEventListener("pageshow", onDomContentLoaded);
      window.removeEventListener("load", onLoad);
      window.removeEventListener("wheel", onUserInput);
      window.removeEventListener("touchstart", onUserInput);
      window.removeEventListener("touchmove", onUserInput);
      window.removeEventListener("pointerdown", onUserInput);
      window.removeEventListener("keydown", onKeyDown);
    };

    const finalize = () => {
      if (window.__petshopReloadScrollResetFinalized) {
        return;
      }
      window.__petshopReloadScrollResetFinalized = true;
      window.__petshopReloadScrollResetPending = false;

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (fallbackTimerId !== null) {
        window.clearTimeout(fallbackTimerId);
        fallbackTimerId = null;
      }

      removeResetListeners();
      window.removeEventListener("pagehide", finalize);

      if ("scrollRestoration" in history) {
        const stored = window.__petshopPrevScrollRestoration;
        const target = stored !== undefined ? stored : prevRestoration;
        history.scrollRestoration = target === "manual" ? "manual" : "auto";
        delete window.__petshopPrevScrollRestoration;
      }

      delete window.__petshopCleanupHeadScrollListener;
      delete window.__petshopFinalizeReloadScrollReset;
      delete window.__petshopReloadUserInteracted;
    };

    const onUserInput = () => {
      window.__petshopReloadUserInteracted = true;
      finalize();
    };

    const onKeyDown = (e) => {
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "PageDown" ||
        e.key === "PageUp" ||
        e.key === " " ||
        e.key === "Space" ||
        e.key === "Home" ||
        e.key === "End"
      ) {
        onUserInput();
      }
    };

    const onDomContentLoaded = () => {
      resetTop();
    };

    const onLoad = () => {
      resetTop();
      window.__petshopReloadResetDoneAtLoad = true;
      removeResetListeners();
      if (typeof window.requestAnimationFrame === "function") {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          finalize();
        });
      } else {
        fallbackTimerId = window.setTimeout(() => {
          fallbackTimerId = null;
          finalize();
        }, 0);
      }
    };

    window.__petshopCleanupHeadScrollListener = removeResetListeners;
    window.__petshopFinalizeReloadScrollReset = finalize;

    resetTop();
    window.addEventListener("pagehide", finalize, { once: true });
    window.addEventListener("DOMContentLoaded", onDomContentLoaded, { once: true });
    window.addEventListener("pageshow", onDomContentLoaded, { once: true });
    window.addEventListener("wheel", onUserInput, { passive: true, once: true });
    window.addEventListener("touchstart", onUserInput, { passive: true, once: true });
    window.addEventListener("touchmove", onUserInput, { passive: true, once: true });
    window.addEventListener("pointerdown", onUserInput, { passive: true, once: true });
    window.addEventListener("keydown", onKeyDown, { passive: true });

    if (document.readyState === "complete") {
      onLoad();
    } else {
      window.addEventListener("load", onLoad, { once: true });
    }
  } catch {}
})();`

declare global {
  interface Window {
    __petshopPrevScrollRestoration?: ScrollRestoration
    __petshopReloadScrollResetPending?: boolean
    __petshopReloadScrollResetFinalized?: boolean
    __petshopReloadUserInteracted?: boolean
    __petshopReloadResetDoneAtLoad?: boolean
    __petshopCleanupHeadScrollListener?: () => void
    __petshopFinalizeReloadScrollReset?: () => void
  }
}
