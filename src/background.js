// Service worker: does the Fastmail calls for the popup and is the only code that touches the page.
// Used by the popup (via messages) and the right-click menu.
import { createMaskedEmail, listForSite } from "./fastmail.js";
import { getToken, setLast } from "./storage.js";
import { fillField } from "./page.js";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "masked", title: "Create Fastmail masked email", contexts: ["editable"] });
});

// Right-click flow: no popup, so feedback goes to an in-page toast (or the icon badge if the page can't be scripted).
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const r = await createAndFill(tab, { frameId: info.frameId, toast: true });
  if (r.needsToken) chrome.runtime.openOptionsPage();
  else if (r.injectError) badge(tab.id, "!", r.error ?? `Created ${r.email}, but couldn't fill this page: ${r.injectError}`);
});

// Messages from the popup:
//   { type: "lookup", tabId }               → { list } | { error, needsToken }
//   { type: "create", tabId, description }  → see createAndFill
//   { type: "fill", tabId, email }          → { filled, injectError }
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const work =
    msg.type === "create" ? chrome.tabs.get(msg.tabId).then((tab) => createAndFill(tab, { description: msg.description })) :
    msg.type === "fill" ? inject(msg.tabId, 0, [msg.email, null, false]) :
    msg.type === "lookup" ? lookup(msg.tabId) : null;
  if (!work) return;
  work.then(reply, (e) => reply({ error: e.message }));
  return true; // reply asynchronously
});

async function lookup(tabId) {
  const tab = await chrome.tabs.get(tabId);
  try { return { list: await listForSite(await getToken(), tab.url) }; }
  catch (e) { return { error: e.message, needsToken: !!e.tokenProblem }; }
}

// Runs fillField in the page. Returns { filled, injectError }.
async function inject(tabId, frameId, args) {
  try {
    // args must be JSON-serializable: use null, never undefined
    const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, args, func: fillField });
    return { filled: !!res?.result, injectError: null };
  } catch (e) {
    console.error(e);
    return { filled: false, injectError: e.message };
  }
}

// Returns { host, email, description, error, needsToken, filled, injectError }.
async function createAndFill(tab, { frameId = 0, toast = false, description = "" } = {}) {
  const host = URL.canParse(tab.url) ? new URL(tab.url).hostname : "";
  const r = { host, email: null, description: description || host, error: null, needsToken: false, filled: false, injectError: null };
  chrome.action.setBadgeText({ tabId: tab.id, text: "" });

  const token = await getToken();
  if (!token) return { ...r, needsToken: true, error: "Add your Fastmail API token to get started." };
  try {
    r.email = await createMaskedEmail(token, tab.url, description);
    await setLast({ email: r.email, description: r.description, host, createdAt: Date.now() });
  } catch (e) {
    console.error(e);
    r.error = e.message;
    r.needsToken = !!e.tokenProblem;
  }
  if (!r.email && !toast) return r; // the popup shows errors itself
  return { ...r, ...(await inject(tab.id, frameId, [r.email, r.error, toast])) };
}

function badge(tabId, text, title) {
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#d93025" });
  chrome.action.setBadgeText({ tabId, text });
  chrome.action.setTitle({ tabId, title });
}

// test-only: module workers have no globals, so expose the right-click flow to the test harness
self.__test = { createAndFill };
