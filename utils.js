// utils.js

/**
 * Creates a DOM element with attributes and children.
 * @param {string} tag - The HTML tag name (e.g., 'div', 'button').
 * @param {Object} [attributes] - Object of attributes (className, onclick, etc.).
 * @param {...(string|Node)} children - Child elements or text content.
 * @returns {HTMLElement} The created DOM element.
 */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);

  if (attributes) {
    for (const [key, value] of Object.entries(attributes)) {
      if (value === false || value === null || value === undefined) {
        continue;
      }

      if (key === "className") {
        node.className = value;
      } else if (key === "style" && typeof value === "object") {
        Object.assign(node.style, value);
      } else if (key === "html") {
        node.innerHTML = value;
      } else if (key.startsWith("on") && typeof value === "function") {
        const eventName = key.substring(2).toLowerCase();
        node.addEventListener(eventName, value);
      } else if (key === "value" || key === "checked" || key === "disabled") {
        // Handle properties that can be attributes or DOM props
        node[key] = value;
      } else {
        node.setAttribute(key, value);
      }
    }
  }

  children.forEach((child) => {
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(child));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  });

  return node;
}

/**
 * Returns a function that, as long as it continues to be invoked, will not
 * be triggered. The function will be called after it stops being called for
 * N milliseconds.
 * @param {Function} func - The function to debounce.
 * @param {number} wait - The delay in milliseconds.
 * @returns {Function}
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
 * Mobile-specific UI tweaks (autofill, scrolling, input modes).
 * Replaces the local setupMobileInputTweaks functions.
 */
function initMobileInputTweaks() {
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
    if (window.innerWidth >= 768) return;

    setTimeout(() => {
      try {
        el.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } catch (e) {
        el.scrollIntoView();
      }
    }, 250);
  });

  // 2) Reduce aggressive autofill / suggestions
  const tweakAttrs = (node) => {
    if (!node) return;
    if (
      !(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)
    )
      return;

    node.setAttribute("autocomplete", "off");
    node.setAttribute("autocorrect", "off");
    node.setAttribute("autocapitalize", "none");
    node.setAttribute("spellcheck", "false");

    if (!node.type || node.type === "text" || node.type === "search") {
      node.setAttribute("inputmode", "text");
    }
  };

  document
    .querySelectorAll("input, textarea")
    .forEach((node) => tweakAttrs(node));

  const observer = new MutationObserver((mutations) => {
    mutations.forEach((m) => {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (
          node.matches &&
          (node.matches("input") || node.matches("textarea"))
        ) {
          tweakAttrs(node);
        }
        if (node.querySelectorAll) {
          node.querySelectorAll("input, textarea").forEach(tweakAttrs);
        }
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}