const API = "https://api.fastmail.com/jmap";
const CAP = "https://www.fastmail.com/dev/maskedemail";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "masked", title: "Create Fastmail masked email", contexts: ["editable"] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => run(tab, info.frameId));
chrome.commands.onCommand.addListener(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  run(tab, 0);
});
chrome.action.onClicked.addListener((tab) => run(tab, 0));

async function createMaskedEmail(token, pageUrl) {
  const auth = { Authorization: `Bearer ${token}` };
  const session = await fetch(`${API}/session`, { headers: auth });
  if (!session.ok) throw new Error(`Fastmail rejected the token (HTTP ${session.status}). Check it in the extension options.`);
  const accountId = (await session.json()).primaryAccounts?.[CAP];
  if (!accountId) throw new Error("Token has no Masked Email scope.");
  const { origin, hostname } = new URL(pageUrl);
  const res = await fetch(`${API}/api/`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", CAP],
      methodCalls: [["MaskedEmail/set", { accountId, create: { m: { state: "enabled", forDomain: origin, description: hostname } } }, "0"]],
    }),
  });
  if (!res.ok) throw new Error(`Fastmail API error (HTTP ${res.status}).`);
  const [, result] = (await res.json()).methodResponses[0];
  const email = result.created?.m?.email;
  if (!email) throw new Error(result.notCreated?.m?.description ?? result.description ?? "Fastmail did not create the address.");
  return email;
}

async function badge(tabId, text, title = "Create masked email") {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: text === "!" ? "#d93025" : "#0067b9" });
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setTitle({ tabId, title });
}

async function run(tab, frameId = 0) {
  const { token } = await chrome.storage.local.get("token");
  if (!token) return chrome.runtime.openOptionsPage();
  await badge(tab.id, "…", "Creating masked email…");
  // null, not undefined: executeScript args must be JSON-serializable
  let email = null, error = null;
  try { email = await createMaskedEmail(token, tab.url); } catch (e) { error = e.message; }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, args: [email, error], func: fillAndNotify });
    await badge(tab.id, error ? "!" : "", error ?? "Create masked email");
  } catch (e) {
    // page we can't script (chrome://, Web Store, PDF viewer): report via the icon instead
    await badge(tab.id, "!", error ?? (email ? `Created ${email}, but couldn't fill this page.` : e.message));
  }
}

// Runs inside the page.
async function fillAndNotify(email, error) {
  const el = document.activeElement;
  const fillable = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  let msg = error ? `Masked email failed: ${error}` : email;
  if (!error) {
    if (fillable) {
      // native setter so React/Vue-controlled inputs see the change
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, email);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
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
    background:${error ? "#b3261e" : "#1f2937"};box-shadow:0 8px 24px rgba(0,0,0,.25);word-break:break-all`;
  document.documentElement.append(t);
  setTimeout(() => t.remove(), error ? 8000 : 5000);
}
