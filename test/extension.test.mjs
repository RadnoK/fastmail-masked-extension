// Usage: cd test && npm i && npx playwright install chromium && node extension.test.mjs .. [screenshot dir]
// Loads the extension in Chromium with a stubbed Fastmail API and checks the popup and right-click flows.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [src, shots] = process.argv.slice(2);
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "ext-"));
fs.cpSync(src, ext, { recursive: true, filter: (p) => !/\/(\.git|test)(\/|$)/.test(p.slice(src.length)) });
// test-only: grant page access, since a real toolbar click (activeTab) can't be simulated
const m = JSON.parse(fs.readFileSync(`${ext}/manifest.json`));
m.host_permissions.push("<all_urls>");
fs.writeFileSync(`${ext}/manifest.json`, JSON.stringify(m));

const ctx = await chromium.launchPersistentContext("", {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
const extId = new URL(sw.url()).host;
await ctx.route("https://test.example/**", (r) =>
  r.fulfill({ contentType: "text/html", body: `<input id="e" type="email">` }));
const page = await ctx.newPage();
await page.goto("https://test.example/signup");

// mode: "ok" | "badtoken" | "down" | "notoken"
async function stub(mode) {
  await sw.evaluate(async (mode) => {
    if (mode === "notoken") await chrome.storage.local.remove("token");
    else await chrome.storage.local.set({ token: "fmu1-fake" });
    globalThis.fetch = async (url) => {
      if (mode === "badtoken") return new Response("nope", { status: 401 });
      if (mode === "down") return new Response("oops", { status: 503 });
      if (url.endsWith("/session")) return Response.json({ primaryAccounts: { "https://www.fastmail.com/dev/maskedemail": "u1" } });
      return Response.json({ methodResponses: [["MaskedEmail/set", { created: { m: { email: "abc.def123@fastmail.com" } } }, "0"]] });
    };
  }, mode);
}

async function openPopup(mode) {
  await stub(mode);
  await page.fill("#e", "");
  await page.focus("#e");
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://test.example/*" }))[0].id);
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 340, height: 260 });
  await popup.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`);
  await popup.waitForSelector("#done:not([hidden]), #failed:not([hidden])");
  if (shots) await popup.screenshot({ path: `${shots}/popup-${mode}.png` });
  return popup;
}

// popup: success fills the field and shows the address
let p = await openPopup("ok");
assert.equal(await p.textContent("#email"), "abc.def123@fastmail.com");
assert.match(await p.textContent("#status"), /Filled into the field/);
assert.equal(await page.inputValue("#e"), "abc.def123@fastmail.com");
await p.close();

// popup: rejected token explains it and offers settings
p = await openPopup("badtoken");
assert.match(await p.textContent("#error"), /rejected your API token/);
assert.equal(await p.isVisible("#fix"), true);
await p.close();

// popup: Fastmail outage is not blamed on the token
p = await openPopup("down");
assert.match(await p.textContent("#error"), /HTTP 503/);
assert.equal(await p.isVisible("#fix"), false);
await p.close();

// popup: no token yet
p = await openPopup("notoken");
assert.match(await p.textContent("#error"), /Add your Fastmail API token/);
assert.equal(await p.isVisible("#fix"), true);
await p.close();

// right-click flow: fills and shows an in-page toast
await stub("ok");
await page.fill("#e", "");
await page.focus("#e");
await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: "https://test.example/*" }); await run(t, 0, true); });
assert.equal(await page.inputValue("#e"), "abc.def123@fastmail.com");
assert.match(await page.textContent("[data-fme-toast]"), /abc\.def123@fastmail\.com/);

await ctx.close();
console.log("PASS");
