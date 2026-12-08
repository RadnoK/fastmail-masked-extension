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
  if (!session.ok) throw new Error(`Session ${session.status} – check API token`);
  const accountId = (await session.json()).primaryAccounts[CAP];
  const { origin, hostname } = new URL(pageUrl);
  const res = await fetch(`${API}/api/`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", CAP],
      methodCalls: [["MaskedEmail/set", { accountId, create: { m: { state: "enabled", forDomain: origin, description: hostname } } }, "0"]],
    }),
  });
  const [, result] = (await res.json()).methodResponses[0];
  const email = result.created?.m?.email;
  if (!email) throw new Error(JSON.stringify(result.notCreated ?? result));
  return email;
}

async function run(tab, frameId) {
  const { token } = await chrome.storage.local.get("token");
  if (!token) return chrome.runtime.openOptionsPage();
  let email, error;
  try { email = await createMaskedEmail(token, tab.url); } catch (e) { error = e.message; }
  chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [frameId ?? 0] },
    args: [email, error],
    func: (email, error) => {
      if (error) return alert(`Masked email failed: ${error}`);
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        // native setter so React/Vue-controlled inputs see the change
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, email);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      navigator.clipboard?.writeText(email).catch(() => {});
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) prompt("Masked email (copied):", email);
    },
  });
}
