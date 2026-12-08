const API = "https://api.fastmail.com/jmap";
const CAP = "https://www.fastmail.com/dev/maskedemail";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "masked", title: "Create Fastmail masked email", contexts: ["editable"] });
});

// Right-click flow: no popup, so feedback goes to an in-page toast (or the icon badge if the page can't be scripted).
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const r = await run(tab, info.frameId, true);
  if (r.needsToken) chrome.runtime.openOptionsPage();
  else if (r.injectError) badge(tab.id, "!", r.error ?? `Created ${r.email}, but couldn't fill this page: ${r.injectError}`);
});

// Toolbar click (or a user-assigned shortcut) opens popup.html, which asks us to do the work and shows the result.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const work =
    msg.type === "create" ? chrome.tabs.get(msg.tabId).then((tab) => run(tab, 0, false, msg.description)) :
    msg.type === "fill" ? fill(msg.tabId, msg.email) : null;
  if (!work) return;
  work.then(reply, (e) => reply({ error: e.message }));
  return true;
});

async function fill(tabId, email) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, args: [email, null, false], func: fillField });
    return { filled: !!res?.result };
  } catch (e) {
    return { filled: false, injectError: e.message };
  }
}

async function createMaskedEmail(token, pageUrl, description) {
  const { protocol, origin, hostname } = new URL(pageUrl);
  if (!/^https?:$/.test(protocol)) throw new Error("Open a website first. Masked emails are created for the site in the current tab.");
  const auth = { Authorization: `Bearer ${token}` };
  const session = await fetch(`${API}/session`, { headers: auth });
  if (session.status === 401 || session.status === 403) throw Object.assign(new Error("Fastmail rejected your API token."), { tokenProblem: true });
  if (!session.ok) throw new Error(`Fastmail is not responding (HTTP ${session.status}). Try again in a moment.`);
  const accountId = (await session.json()).primaryAccounts?.[CAP];
  if (!accountId) throw Object.assign(new Error("Your API token is missing the Masked Email scope."), { tokenProblem: true });
  const res = await fetch(`${API}/api/`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", CAP],
      methodCalls: [["MaskedEmail/set", { accountId, create: { m: { state: "enabled", forDomain: origin, description: description || hostname } } }, "0"]],
    }),
  });
  if (!res.ok) throw new Error(`Fastmail API error (HTTP ${res.status}).`);
  const [name, result] = (await res.json()).methodResponses[0];
  const email = result.created?.m?.email;
  if (!email) {
    const why = result.notCreated?.m ?? result;
    throw new Error(`Fastmail didn't create the address: ${why.description ?? why.type ?? name}.`);
  }
  return email;
}

function badge(tabId, text, title) {
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#d93025" });
  chrome.action.setBadgeText({ tabId, text });
  chrome.action.setTitle({ tabId, title });
}

// Returns { host, email, error, needsToken, filled, injectError }.
async function run(tab, frameId = 0, toast = false, description = "") {
  const r = { host: URL.canParse(tab.url) ? new URL(tab.url).hostname : "", email: null, error: null, needsToken: false, filled: false, injectError: null };
  chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  const { token } = await chrome.storage.local.get("token");
  if (!token) return { ...r, needsToken: true, error: "Add your Fastmail API token to get started." };
  try {
    r.email = await createMaskedEmail(token, tab.url, description);
    r.description = description || r.host;
    await chrome.storage.local.set({ last: { email: r.email, description: r.description, host: r.host, createdAt: Date.now() } });
  }
  catch (e) { r.error = e.message; r.needsToken = !!e.tokenProblem; console.error(e); }
  if (!r.email && !toast) return r;
  try {
    // null, not undefined: executeScript args must be JSON-serializable
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, args: [r.email, r.error, toast], func: fillField });
    r.filled = !!res?.result;
  } catch (e) {
    r.injectError = e.message; console.error(e);
  }
  return r;
}

// Runs inside the page. Returns true if it filled a field.
async function fillField(email, error, toast) {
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
