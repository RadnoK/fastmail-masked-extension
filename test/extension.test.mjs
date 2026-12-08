// Usage: cd test && npm i && npx playwright install chromium && node extension.test.mjs ..
// Loads the extension, stubs the Fastmail API in the service worker, and checks fill + error paths.
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const src = process.argv[2];
const ext = fs.mkdtempSync(path.join(os.tmpdir(), "ext-"));
fs.cpSync(src, ext, { recursive: true, filter: (p) => !/\/(\.git|test)(\/|$)/.test(p.slice(src.length)) });
// test-only: grant page access so run() can be called without a real toolbar click (activeTab)
const m = JSON.parse(fs.readFileSync(`${ext}/manifest.json`));
m.host_permissions.push("<all_urls>");
fs.writeFileSync(`${ext}/manifest.json`, JSON.stringify(m));

const ctx = await chromium.launchPersistentContext("", {
  headless: true, channel: "chromium",
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
await ctx.route("https://test.example/**", (r) =>
  r.fulfill({ contentType: "text/html", body: `<input id="e" type="email">` }));
const page = await ctx.newPage();
const dialogs = [];
page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
await page.goto("https://test.example/signup");

async function trigger(mode) {
  await page.fill("#e", "");
  await page.focus("#e");
  return sw.evaluate(async (mode) => {
    await chrome.storage.local.set({ token: "fmu1-fake" });
    globalThis.fetch = async (url) => {
      if (mode === "fail") return new Response("nope", { status: 401 });
      if (url.endsWith("/session")) return Response.json({ primaryAccounts: { "https://www.fastmail.com/dev/maskedemail": "u1" } });
      return Response.json({ methodResponses: [["MaskedEmail/set", { created: { m: { email: "abc.def123@fastmail.com" } } }, "0"]] });
    };
    const [tab] = await chrome.tabs.query({ url: "https://test.example/*" });
    try { await run(tab, 0); return "ok"; } catch (e) { return "THREW: " + e.message; }
  }, mode);
}

const ok = await trigger("ok");
await page.waitForTimeout(500);
const value = await page.inputValue("#e");
const toast = await page.evaluate(() => document.querySelector("[data-fme-toast]")?.textContent ?? null);
console.log("success path:", ok, "| input =", JSON.stringify(value), "| toast =", toast, "| dialogs =", dialogs);

const bad = await trigger("fail");
await page.waitForTimeout(500);
const toast2 = await page.evaluate(() => document.querySelector("[data-fme-toast]")?.textContent ?? null);
console.log("error path:", bad, "| toast =", toast2, "| dialogs =", dialogs);

await ctx.close();
const pass = value === "abc.def123@fastmail.com" && ok === "ok" && bad === "ok";
console.log(pass ? "PASS" : "FAIL");
process.exit(pass ? 0 : 1);
