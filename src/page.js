// Injected into the page with chrome.scripting.executeScript, so it must not use anything outside itself.
// Fills the focused field with `email` and, if `toast`, shows the result in the page. Returns true if it filled a field.
export async function fillField(email, error, toast) {
  const el = document.activeElement;
  const fillable = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  if (email && fillable) {
    // native setter so React/Vue-controlled inputs see the change
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, email);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  if (toast) {
    let msg = `Masked email failed: ${error}`;
    if (email) {
      let copied = true;
      try { await navigator.clipboard.writeText(email); } catch { copied = false; }
      msg = `${email} · ${[fillable && "filled", copied && "copied"].filter(Boolean).join(" & ") || "select to copy"}`;
    }
    document.querySelector("[data-fme-toast]")?.remove();
    const t = document.createElement("div");
    t.setAttribute("data-fme-toast", "");
    t.setAttribute("role", "status");
    t.textContent = msg;
    t.style.cssText = `all:initial;position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:min(420px,calc(100vw - 32px));
      padding:12px 16px;border-radius:10px;font:500 14px/1.4 system-ui,sans-serif;color:#fff;user-select:all;
      background:${email ? "#1f2937" : "#b3261e"};box-shadow:0 8px 24px rgba(0,0,0,.25);word-break:break-all`;
    document.documentElement.append(t);
    setTimeout(() => t.remove(), email ? 5000 : 8000);
  }
  return !!email && fillable;
}
