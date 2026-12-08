// Usage: cd test && npm i && npx playwright install chromium && node extension.test.mjs .. [screenshot dir]
// Loads the extension in Chromium with a stubbed Fastmail API and checks the popup and right-click flows.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { baseDomain, sameSite } from "../src/fastmail.js";

// site matching: any subdomain of the same registrable domain (Public Suffix List)
assert.equal(baseDomain("login.shop.example.co.uk"), "example.co.uk");
assert.equal(baseDomain("app.x.ai"), "x.ai");
assert.equal(baseDomain("127.0.0.1"), "127.0.0.1");
assert.ok(sameSite("https://accounts.example.com", "www.example.com"));
assert.ok(sameSite("example.com", "shop.example.com"));
assert.ok(!sameSite("https://notexample.com", "example.com"));
assert.ok(!sameSite("https://a.co.uk", "b.co.uk"));
// Public Suffix List cases: private suffixes, wildcard + exception rules, IDN, bare suffix
assert.ok(!sameSite("https://alice.github.io", "bob.github.io"));
assert.ok(sameSite("https://www.alice.github.io", "alice.github.io"));
assert.equal(baseDomain("a.b.city.kawasaki.jp"), "city.kawasaki.jp");
assert.equal(baseDomain("a.b.c.kawasaki.jp"), "b.c.kawasaki.jp");
assert.equal(baseDomain(new URL("https://a.b.公司.cn").hostname), new URL("https://b.公司.cn").hostname);
assert.equal(baseDomain("co.uk"), "co.uk");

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

// mode: "ok" | "badtoken" | "down" | "notoken"; seed: masked emails Fastmail already has.
// Records API request bodies in globalThis.calls.
async function stub(mode, seed = []) {
  await sw.evaluate(async ([mode, seed]) => {
    if (mode === "notoken") await chrome.storage.local.remove("token");
    else await chrome.storage.local.set({ token: "fmu1-fake" });
    globalThis.calls = [];
    globalThis.store = seed;
    globalThis.fetch = async (url, opts = {}) => {
      if (mode === "badtoken") return new Response("nope", { status: 401 });
      if (mode === "down") return new Response("oops", { status: 503 });
      if (url.endsWith("/session")) return Response.json({ primaryAccounts: { "https://www.fastmail.com/dev/maskedemail": "u1" } });
      const body = JSON.parse(opts.body);
      calls.push(body);
      const [method, args] = body.methodCalls[0];
      if (method === "MaskedEmail/get") return Response.json({ methodResponses: [[method, { list: store }, "0"]] });
      const email = `new${calls.length}@fastmail.com`;
      store.push({ email, ...args.create.m, createdAt: new Date().toISOString() });
      return Response.json({ methodResponses: [[method, { created: { m: { email } } }, "0"]] });
    };
  }, [mode, seed]);
}
const sets = async () => (await sw.evaluate(() => globalThis.calls)).filter((c) => c.methodCalls[0][0] === "MaskedEmail/set");
const sentDescription = async () => (await sets()).at(-1).methodCalls[0][1].create.m.description;
const me = (email, forDomain, extra = {}) => ({ email, forDomain, description: "", state: "enabled", createdAt: "2026-01-01T00:00:00Z", ...extra });

async function openPopup(mode, seed, shot) {
  await stub(mode, seed);
  await page.fill("#e", "");
  await page.focus("#e");
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://test.example/*" }))[0].id);
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 340, height: 600 });
  await popup.goto(`chrome-extension://${extId}/src/popup/popup.html?tab=${tabId}`);
  await popup.waitForSelector("#setup:not([hidden]), #site-loading[hidden]", { state: "attached" });
  if (shots && shot) await popup.screenshot({ path: `${shots}/popup-${shot}.png`, fullPage: true });
  return popup;
}
const settled = (p) => p.waitForSelector("#result-wrap:not([hidden]), #error:not([hidden])");
const listed = (p, id = "site-list") => p.$$eval(`#${id} li`, (lis) => lis.map((li) => li.dataset.email));

// no token: setup prompt only
let p = await openPopup("notoken", [], "notoken");
assert.equal(await p.isVisible("#open-settings"), true);
assert.equal(await p.isVisible("#new"), false);
await p.close();

// nothing in Fastmail for this site: says so, creates only on Enter, new address shows up in the list
p = await openPopup("ok", [me("x@fastmail.com", "https://other.com")], "empty");
assert.match(await p.textContent("#site-empty"), /No masked email for this site yet/);
assert.equal(await p.inputValue("#desc"), "test.example");
assert.deepEqual(await sets(), []);
await p.press("#desc", "Enter");
await settled(p);
if (shots) await p.screenshot({ path: `${shots}/popup-created.png`, fullPage: true });
const [fresh] = await listed(p);
assert.match(fresh, /^new\d+@fastmail\.com$/);
assert.match(await p.textContent("#result"), /filled into the field/);
assert.equal(await page.inputValue("#e"), fresh);
assert.equal(await sentDescription(), "test.example");
await p.close();

// Fastmail already has addresses for this site (any creator, any subdomain); deleted and other sites are hidden
const seed = [
  me("old@fastmail.com", "https://www.test.example", { description: "Made by 1Password", createdAt: "2026-03-01T00:00:00Z" }),
  me("older@fastmail.com", "test.example", { createdAt: "2025-01-01T00:00:00Z" }),
  me("gone@fastmail.com", "https://test.example", { state: "deleted" }),
  me("x@fastmail.com", "https://other.com"),
  me("sub@fastmail.com", "https://accounts.test.example", { createdAt: "2024-01-01T00:00:00Z" }),
  me("y@fastmail.com", "https://nottest.example"),
];
p = await openPopup("ok", seed, "site");
assert.deepEqual(await listed(p), ["old@fastmail.com", "older@fastmail.com", "sub@fastmail.com"]);
assert.match(await p.textContent("#site-list li"), /Made by 1Password/);
assert.doesNotMatch(await p.textContent("#site-list li"), /test\.example/); // same host: not repeated
assert.match(await p.textContent('#site-list li[data-email="sub@fastmail.com"]'), /accounts\.test\.example/);
assert.equal(await p.isVisible("#last"), false);
await p.click('#site-list li:first-child button[data-act="fill"]');
await settled(p);
assert.equal(await page.inputValue("#e"), "old@fastmail.com");

// custom description is sent to Fastmail and shown first, tagged New
await p.fill("#desc", "Newsletter signup");
await p.click("#create");
await p.waitForFunction(() => document.querySelector("#site-list li .tag"));
assert.equal(await sentDescription(), "Newsletter signup");
assert.match(await p.textContent("#site-list li:first-child"), /Newsletter signup/);
await p.close();

// more than 3 matches: collapsed behind "Show N more"
p = await openPopup("ok", [1, 2, 3, 4, 5].map((i) => me(`a${i}@fastmail.com`, "https://test.example")));
assert.equal((await listed(p)).length, 3);
assert.equal(await p.textContent("#site-more"), "Show 2 more");
await p.click("#site-more");
assert.equal((await listed(p)).length, 5);
await p.close();

// rejected token explains it and offers settings
p = await openPopup("badtoken", [], "badtoken");
assert.match(await p.textContent("#site-empty"), /rejected your API token/);
await p.press("#desc", "Enter");
await settled(p);
assert.match(await p.textContent("#error"), /rejected your API token/);
assert.equal(await p.isVisible("#fix"), true);
await p.close();

// Fastmail outage is not blamed on the token
p = await openPopup("down");
await p.press("#desc", "Enter");
await settled(p);
assert.match(await p.textContent("#error"), /HTTP 503/);
assert.equal(await p.isVisible("#fix"), false);
await p.close();

// right-click flow: fills and shows an in-page toast
await stub("ok");
await page.fill("#e", "");
await page.focus("#e");
await sw.evaluate(async () => { const [t] = await chrome.tabs.query({ url: "https://test.example/*" }); await self.__test.createAndFill(t, { toast: true }); });
const toastEmail = await page.inputValue("#e");
assert.match(toastEmail, /^new\d+@fastmail\.com$/);
assert.match(await page.textContent("[data-fme-toast]"), new RegExp(toastEmail.replace(".", "\\.")));

await ctx.close();
console.log("PASS");
