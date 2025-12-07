// utils.js

/**
 * Updates the global status bar element.
 */
export function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

/**
 * Standard debounce wrapper.
 */
export function debounce(func, wait) {
  let timeout;
  return function (...args) {
    const context = this;
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(context, args), wait);
  };
}

/**
 * Wraps an async function with button state management.
 */
export function withButtonBusy(buttonId, busyLabel, fn) {
  return (async () => {
    const btn = document.getElementById(buttonId);
    let originalText = null;
    let originalDisabled = null;

    if (btn) {
      originalText = btn.textContent;
      originalDisabled = btn.disabled;
      btn.disabled = true;
      if (busyLabel) btn.textContent = busyLabel;
    }

    try {
      return await fn();
    } finally {
      if (btn) {
        btn.disabled = originalDisabled ?? false;
        if (originalText != null) btn.textContent = originalText;
      }
    }
  })();
}

/**
 * Mobile input tweaks
 */
export function setupMobileInputTweaks() {
  if (window._mobileInputTweaksInitialized) return;
  window._mobileInputTweaksInitialized = true;

  document.addEventListener("focusin", (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
      return;
    }
    if (window.innerWidth >= 768) return;

    setTimeout(() => {
      try {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (e) {
        el.scrollIntoView();
      }
    }, 250);
  });

  const tweakAttrs = (el) => {
    if (!el) return;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;

    el.setAttribute("autocomplete", "off");
    el.setAttribute("autocorrect", "off");
    el.setAttribute("autocapitalize", "none");
    el.setAttribute("spellcheck", "false");

    if (!el.type || el.type === "text" || el.type === "search") {
      el.setAttribute("inputmode", "text");
    }
  };

  document.querySelectorAll("input, textarea").forEach((node) => tweakAttrs(node));

  const observer = new MutationObserver((mutations) => {
    mutations.forEach((m) => {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node.matches && (node.matches("input") || node.matches("textarea"))) {
          tweakAttrs(node);
        }
        node.querySelectorAll && node.querySelectorAll("input, textarea").forEach(tweakAttrs);
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}