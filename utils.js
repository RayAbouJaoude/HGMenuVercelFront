// utils.js
// Shared UI utilities for HG Menu Planner

/**
 * Updates the global status bar element.
 */
function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

/**
 * Standard debounce wrapper to delay execution of heavy functions (like search).
 */
function debounce(func, wait) {
  let timeout;
  return function (...args) {
    const context = this;
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(context, args), wait);
  };
}

/**
 * Wraps an async function with button state management (Disabled + "Loading..." text).
 */
function withButtonBusy(buttonId, busyLabel, fn) {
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
 * applies mobile-friendly tweaks to inputs:
 * - Prevents aggressive zooming/autofill
 * - Scrolls input into view on focus (for software keyboards)
 */
function setupMobileInputTweaks() {
  if (window._mobileInputTweaksInitialized) return;
  window._mobileInputTweaksInitialized = true;

  // 1) Scroll focused input into view on small screens
  document.addEventListener("focusin", (event) => {
    const el = event.target;
    if (
      !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    ) {
      return;
    }

    // Only do this on mobile-ish widths
    if (window.innerWidth >= 768) return;

    // Give the keyboard a moment to appear, then scroll
    setTimeout(() => {
      try {
        el.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } catch (e) {
        // ignore if browser doesn't support options
        el.scrollIntoView();
      }
    }, 250);
  });

  // 2) Reduce aggressive autofill / password / payment suggestions
  const tweakAttrs = (el) => {
    if (!el) return;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement))
      return;

    // Generic "this is just plain text" hints
    el.setAttribute("autocomplete", "off");
    el.setAttribute("autocorrect", "off");
    el.setAttribute("autocapitalize", "none");
    el.setAttribute("spellcheck", "false");

    // iOS/Android keyboard hint
    if (!el.type || el.type === "text" || el.type === "search") {
      el.setAttribute("inputmode", "text");
    }
  };

  // Apply to existing fields
  document
    .querySelectorAll("input, textarea")
    .forEach((node) => tweakAttrs(node));

  // Apply to any fields created later (plate editor, dialogs, etc.)
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((m) => {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;

        if (node.matches && (node.matches("input") || node.matches("textarea"))) {
          tweakAttrs(node);
        }

        node
          .querySelectorAll &&
          node.querySelectorAll("input, textarea").forEach(tweakAttrs);
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}