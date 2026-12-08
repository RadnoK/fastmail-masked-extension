const $ = (id) => document.getElementById(id);
const openSettings = (e) => { e?.preventDefault(); chrome.runtime.openOptionsPage(); };
let tab;

async function copy(email) {
  try { await navigator.clipboard.writeText(email); return true; } catch { return false; }
}

function ago(ts) {
  const s = Math.round((ts - Date.now()) / 1000), rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, n] of [["day", 86400], ["hour", 3600], ["minute", 60]]) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), unit);
  return "just now";
}

function showLast(last, title = "Last created") {
  $("last").hidden = !last;
  if (!last) return;
  $("last-title").textContent = title;
  $("last-email").textContent = last.email;
  $("last-desc").textContent = last.description;
  $("last-when").textContent = [last.description !== last.host && last.host, ago(last.createdAt)].filter(Boolean).join(" · ");
}

function note(id, text, cls) {
  $(id).textContent = text;
  $(id).className = `note ${cls}`;
  $(id).hidden = !text;
}

async function init() {
  // ?tab=<id> lets the test drive the popup from a normal tab
  const tabId = Number(new URLSearchParams(location.search).get("tab")) ||
    (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id;
  tab = await chrome.tabs.get(tabId);
  const { token, last } = await chrome.storage.local.get(["token", "last"]);
  showLast(last);
  if (!token) { $("setup").hidden = false; $("open-settings").focus(); return; }

  const url = URL.canParse(tab.url) ? new URL(tab.url) : null;
  $("new").hidden = false;
  if (!url || !/^https?:$/.test(url.protocol)) {
    $("desc").disabled = $("create").disabled = true;
    $("for").textContent = "Open a website to create a masked email for it.";
    return;
  }
  $("desc").value = $("desc").placeholder = url.hostname;
  $("for").textContent = `For ${url.origin}`;
  $("desc").focus();
  $("desc").select();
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
    note("error", r.error ?? "Something went wrong.", "err");
    $("error-actions").hidden = !r.needsToken;
    return;
  }
  showLast({ email: r.email, description: r.description, host: r.host, createdAt: Date.now() }, "Just created");
  const copied = await copy(r.email);
  const filled = r.filled ? "Filled into the field" : r.injectError ? "Chrome doesn't let extensions fill this page" : "No field was focused, so nothing was filled";
  note("result", `${filled} and ${copied ? "copied to clipboard." : "click Copy to copy it."}`, r.filled ? "ok" : "");
  $("copy").textContent = copied ? "Copied ✓" : "Copy";
  $("copy").focus();
};

$("copy").onclick = async () => { $("copy").textContent = (await copy($("last-email").textContent)) ? "Copied ✓" : "Copy failed"; };
$("fill").onclick = async () => {
  const r = await chrome.runtime.sendMessage({ type: "fill", tabId: tab.id, email: $("last-email").textContent });
  note("result", r.filled ? "Filled into the field." : r.injectError ? "Chrome doesn't let extensions fill this page." : "Click into a field on the page first, then try again.", r.filled ? "ok" : "");
};
$("settings").onclick = openSettings;
$("open-settings").onclick = openSettings;
$("fix").onclick = openSettings;

init();
