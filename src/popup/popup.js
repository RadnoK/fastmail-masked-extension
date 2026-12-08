// Popup UI. Fastmail calls and filling the page go through the service worker (background.js) via messages.
import { getToken, getLast } from "../storage.js";

const $ = (id) => document.getElementById(id);
const openSettings = (e) => { e?.preventDefault(); chrome.runtime.openOptionsPage(); };
const SHOWN = 3;
let tab, siteItems = [];

async function copy(email) {
  try { await navigator.clipboard.writeText(email); return true; } catch { return false; }
}

function ago(ts) {
  if (!ts) return "";
  const s = Math.round((ts - Date.now()) / 1000), rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, n] of [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]])
    if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  return "just now";
}

// item: { email, description, createdAt (ms), state?, tag?, host? (shown when it differs from the tab) }
function renderItem(item) {
  const li = document.createElement("li");
  li.dataset.email = item.email;
  li.innerHTML = `<div class="email"></div><div class="meta"><b></b><span class="when"></span></div>
    <div class="actions"><button data-act="copy">Copy</button><button data-act="fill">Fill field</button></div>`;
  li.querySelector(".email").textContent = item.email;
  li.querySelector("b").textContent = item.description || "No description";
  const www = (h) => h?.replace(/^www\./, "");
  const otherHost = item.host && www(item.host) !== www(tab?.url && new URL(tab.url).hostname) && item.host;
  const extra = [otherHost, ago(item.createdAt), item.state && item.state !== "enabled" && item.state].filter(Boolean);
  li.querySelector(".when").textContent = extra.length ? ` · ${extra.join(" · ")}` : "";
  if (item.tag) {
    const t = document.createElement("span");
    t.className = "tag";
    t.textContent = item.tag;
    li.querySelector(".meta").append(t);
  }
  return li;
}

function renderSite(all = false) {
  const list = $("site-list");
  list.replaceChildren(...siteItems.slice(0, all ? siteItems.length : SHOWN).map(renderItem));
  const hidden = siteItems.length - list.children.length;
  $("site-more").hidden = hidden <= 0;
  $("site-more").textContent = `Show ${hidden} more`;
  $("site-empty").hidden = siteItems.length > 0;
}

function note(text, cls = "") {
  $("result").textContent = text;
  $("result").className = `note ${cls}`;
  $("result-wrap").hidden = !text;
}

async function init() {
  // ?tab=<id> lets the test drive the popup from a normal tab
  const tabId = Number(new URLSearchParams(location.search).get("tab")) ||
    (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id;
  tab = await chrome.tabs.get(tabId);
  const [token, last] = await Promise.all([getToken(), getLast()]);
  const url = URL.canParse(tab.url) ? new URL(tab.url) : null;
  const isWeb = url && /^https?:$/.test(url.protocol);
  const showLast = () => {
    $("last").hidden = !last;
    if (last) $("last-list").replaceChildren(renderItem(last));
  };

  if (!token) { showLast(); $("setup").hidden = false; $("open-settings").focus(); return; }
  $("new").hidden = false;
  if (!isWeb) {
    showLast();
    $("desc").disabled = $("create").disabled = true;
    $("for").textContent = "Open a website to create a masked email for it.";
    return;
  }

  $("desc").value = $("desc").placeholder = url.hostname;
  $("for").textContent = `For ${url.origin}`;
  $("desc").focus();
  $("desc").select();

  $("site").hidden = false;
  $("site-host").textContent = url.hostname.replace(/^www\./, "");
  const r = await chrome.runtime.sendMessage({ type: "lookup", tabId: tab.id });
  $("site-loading").hidden = true;
  if (r.error) {
    $("site-empty").textContent = r.error;
    $("site-empty").className = "meta err";
    $("site-empty").hidden = false;
    $("error-actions").hidden = !r.needsToken;
    return;
  }
  siteItems = r.list.map((m) => ({ ...m, createdAt: Date.parse(m.createdAt) || null }));
  $("site-empty").textContent = "No masked email for this site yet.";
  renderSite();
  if (!siteItems.length) showLast();
}

$("form").onsubmit = async (e) => {
  e.preventDefault();
  $("create").disabled = true;
  $("create-label").innerHTML = '<span class="spinner" aria-hidden="true"></span> Creating…';
  $("error").hidden = $("error-actions").hidden = true;

  const r = await chrome.runtime.sendMessage({ type: "create", tabId: tab.id, description: $("desc").value.trim() });

  $("create").disabled = false;
  $("create-label").textContent = "Create & fill";
  if (!r.email) {
    $("error").textContent = r.error ?? "Something went wrong.";
    $("error").hidden = false;
    $("error-actions").hidden = !r.needsToken;
    return;
  }
  siteItems.unshift({ email: r.email, description: r.description, createdAt: Date.now(), tag: "New" });
  $("site-loading").hidden = true;
  $("last").hidden = true;
  renderSite();
  const copied = await copy(r.email);
  const filled = r.filled ? "Filled into the field" : r.injectError ? "Chrome doesn't let extensions fill this page" : "No field was focused, so nothing was filled";
  note(`${r.email}: ${filled.toLowerCase()} and ${copied ? "copied to clipboard." : "not copied (use Copy)."}`, r.filled ? "ok" : "");
};

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const email = btn.closest("li").dataset.email;
  if (btn.dataset.act === "copy") {
    btn.textContent = (await copy(email)) ? "Copied ✓" : "Copy failed";
  } else {
    const r = await chrome.runtime.sendMessage({ type: "fill", tabId: tab.id, email });
    note(r.filled ? `Filled ${email} into the field.` : r.injectError ? "Chrome doesn't let extensions fill this page." : "Click into a field on the page first, then try again.", r.filled ? "ok" : "");
  }
});
$("site-more").onclick = () => renderSite(true);
$("settings").onclick = openSettings;
$("open-settings").onclick = openSettings;
$("fix").onclick = openSettings;

init();
