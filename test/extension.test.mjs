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

// mode: "ok" | "badtoken" | "down" | "notoken". Records API calls in globalThis.calls.
async function stub(mode) {
  await sw.evaluate(async (mode) => {
    if (mode === "notoken") await chrome.storage.local.remove("token");
    else await chrome.storage.local.set({ token: "fmu1-fake" });
    globalThis.calls = [];
    globalThis.fetch = async (url, opts = {}) => {
      calls.push(opts.body ? JSON.parse(opts.body) : url);
      if (mode === "badtoken") return new Response("nope", { status: 401 });
      if (mode === "down") return new Response("oops", { status: 503 });
      if (url.endsWith("/session")) return Response.json({ primaryAccounts: { "https://www.fastmail.com/dev/maskedemail": "u1" } });
      return Response.json({ methodResponses: [["MaskedEmail/set", { created: { m: { email: `abc${calls.length}@fastmail.com` } } }, "0"]] });
    };
  }, mode);
}
const calls = () => sw.evaluate(() => globalThis.calls);
const sentDescription = async () => (await calls()).at(-1).methodCalls[0][1].create.m.description;

async function openPopup(mode, shot) {
  await stub(mode);
  await page.fill("#e", "");
  await page.focus("#e");
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://test.example/*" }))[0].id);
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 340, height: 330 });
  await popup.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`);
  await popup.waitForSelector("#new:not([hidden]), #setup:not([hidden])");
  if (shots && shot) await popup.screenshot({ path: `${shots}/popup-${shot}.png` });
  return popup;
}
const created = (p) => p.waitForSelector("#result:not([hidden]), #error:not([hidden])");

// no token: setup prompt, nothing else
let p = await openPopup("notoken", "notoken");
assert.equal(await p.isVisible("#open-settings"), true);
assert.equal(await p.isVisible("#new"), false);
await p.close();

// first open: nothing created yet, description defaults to the host, no API call until Enter
p = await openPopup("ok", "empty");
assert.equal(await p.isVisible("#last"), false);
assert.equal(await p.inputValue("#desc"), "test.example");
assert.deepEqual(await calls(), []);
await p.press("#desc", "Enter");
await created(p);
if (shots) await p.screenshot({ path: `${shots}/popup-created.png` });
assert.equal(await p.textContent("#last-email"), "abc2@fastmail.com");
assert.match(await p.textContent("#result"), /Filled into the field/);
assert.equal(await page.inputValue("#e"), "abc2@fastmail.com");
assert.equal(await sentDescription(), "test.example");
await p.close();

// reopen: shows the last address without creating a new one; Fill puts it into the field
p = await openPopup("ok", "last");
assert.equal(await p.textContent("#last-title"), "Last created");
assert.equal(await p.textContent("#last-email"), "abc2@fastmail.com");
assert.equal(await p.textContent("#last-desc"), "test.example");
assert.deepEqual(await calls(), []);
await p.click("#fill");
await created(p);
assert.equal(await page.inputValue("#e"), "abc2@fastmail.com");

// custom description is sent to Fastmail and shown
await p.fill("#desc", "Newsletter signup");
await p.click("#create");
await p.waitForFunction(() => document.getElementById("last-title").textContent === "Just created");
assert.equal(await sentDescription(), "Newsletter signup");
assert.equal(await p.textContent("#last-desc"), "Newsletter signup");
await p.close();

// rejected token explains it and offers settings
p = await openPopup("badtoken");
await p.press("#desc", "Enter");
await created(p);
if (shots) await p.screenshot({ path: `${shots}/popup-badtoken.png` });
assert.match(await p.textContent("#error"), /rejected your API token/);
assert.equal(await p.isVisible("#fix"), true);
await p.close();

// Fastmail outage is not blamed on the token
p = await openPopup("down");
await p.press("#desc", "Enter");
await created(p);
assert.match(await p.textContent("#error"), /HTTP 503/);
assert.equal(await p.isVisible("#fix"), false);
await p.close();

// right-click flow: fills and shows an in-page toast
await stub("ok");
await page.fill("#e", "");
await page.focus("#e");
await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: "https://test.example/*" }); await run(t, 0, true); });
assert.equal(await page.inputValue("#e"), "abc2@fastmail.com");
assert.match(await page.textContent("[data-fme-toast]"), /abc2@fastmail\.com/);

await ctx.close();
console.log("PASS");
