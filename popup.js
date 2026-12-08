const $ = (id) => document.getElementById(id);
const show = (id) => document.querySelectorAll(".state").forEach((el) => (el.hidden = el.id !== id));

async function copy(email) {
  try { await navigator.clipboard.writeText(email); return true; } catch { return false; }
}

async function create() {
  show("loading");
  // ?tab=<id> lets the test drive the popup from a normal tab
  const tabId = Number(new URLSearchParams(location.search).get("tab")) ||
    (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id;
  const tab = await chrome.tabs.get(tabId);
  $("host").textContent = URL.canParse(tab.url) ? new URL(tab.url).hostname || "this page" : "this page";

  const r = await chrome.runtime.sendMessage({ type: "create", tabId });

  if (!r.email) {
    $("error").textContent = r.error ?? "Something went wrong.";
    $("fix").hidden = !r.needsToken;
    show("failed");
    (r.needsToken ? $("fix") : $("retry")).focus();
    return;
  }

  $("host2").textContent = r.host;
  $("email").textContent = r.email;
  const copied = await copy(r.email);
  const parts = [];
  if (r.filled) parts.push("Filled into the field");
  else if (r.injectError) parts.push("Chrome doesn't let extensions fill this page");
  else parts.push("No field was focused, so nothing was filled");
  parts.push(copied ? "copied to clipboard." : "click Copy to copy it.");
  $("status").textContent = parts.join(" and ");
  $("status").className = `note ${r.filled ? "ok" : ""}`;
  $("copy").textContent = copied ? "Copied ✓" : "Copy";
  show("done");
  $("copy").focus();
}

$("copy").onclick = async () => { $("copy").textContent = (await copy($("email").textContent)) ? "Copied ✓" : "Copy failed"; };
$("again").onclick = create;
$("retry").onclick = create;
$("fix").onclick = () => chrome.runtime.openOptionsPage();
$("settings").onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };

create();
