import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const baseUrl = process.env.VITE_AUDIT_URL || "https://localhost:5173";
const screenshotDir = resolve("../screenshots");
await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch();
const failures = [];
const consoleErrors = [];
const viewports = [
  { width: 1440, height: 900, label: "1440x900" },
  { width: 390, height: 844, label: "390x844" },
];

async function observe(page) {
  await page.addInitScript(() => {
    const fonts = document.fonts;
    Object.defineProperty(document, "fonts", { configurable: true, value: {
      ready: new Promise((resolveFonts) => setTimeout(() => resolveFonts(fonts), 650)),
      check: fonts.check.bind(fonts),
      load: fonts.load.bind(fonts),
    } });
    window.__loaderSamples = [];
    let previous = -1;
    new MutationObserver(() => {
      const counter = document.querySelector(".loader-counter");
      const value = Number(counter?.textContent);
      if (Number.isFinite(value) && value !== previous) {
        window.__loaderSamples.push(value);
        previous = value;
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  page.on("pageerror", (error) => consoleErrors.push(`Page error: ${error.message}`));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(`Console error at ${message.location().url}: ${message.text()}`); });
}

for (const viewport of viewports) {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await observe(page);
  await page.route("**/health", async (route) => {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 120));
    await route.fulfill({ status: 200, contentType: "application/json", body: "{\"status\":\"ok\"}" });
  });
  await page.goto(`${baseUrl}/?preload=1`, { waitUntil: "domcontentloaded" });
  const loader = page.locator(".shot-loader");
  await loader.waitFor({ state: "visible", timeout: 5000 });
  const loaderHandle = await loader.elementHandle();
  await page.screenshot({ path: join(screenshotDir, `${viewport.label}-shot-start.png`) });
  const stumpHeight = await page.locator(".loader-stage.is-stumps").evaluate((element) => element.getBoundingClientRect().height / innerHeight);
  if (stumpHeight < .4) failures.push(`${viewport.label}: fallback stumps are only ${(stumpHeight * 100).toFixed(1)}% of viewport height.`);
  const mode = await loader.getAttribute("data-mode");
  if (mode !== "paper") failures.push(`${viewport.label}: expected default paper mode, got ${mode}.`);

  await page.waitForFunction(() => {
    const value = Number(document.querySelector(".loader-counter")?.textContent);
    return value >= 45 && value <= 75;
  }, null, { timeout: 4000 }).catch(() => failures.push(`${viewport.label}: missed the mid-progress fallback state.`));
  await page.screenshot({ path: join(screenshotDir, `${viewport.label}-shot-progress.png`) });

  await page.waitForFunction(() => document.querySelector(".shot-loader")?.dataset.phase === "ready", null, { timeout: 4000 })
    .catch(() => failures.push(`${viewport.label}: never reached the backend-ready state.`));
  await page.waitForFunction(() => document.querySelector(".loader-counter")?.textContent === "99", null, { timeout: 3000 })
    .catch(() => failures.push(`${viewport.label}: did not hold at 99 while waiting for the minimum display time.`));
  await page.waitForFunction(() => document.querySelector(".loader-counter")?.textContent === "100", null, { timeout: 3500 })
    .catch(() => failures.push(`${viewport.label}: did not complete progress.`));
  await page.screenshot({ path: join(screenshotDir, `${viewport.label}-shot-complete.png`) });

  await page.waitForFunction(() => document.querySelector(".shot-loader")?.dataset.phase === "exit", null, { timeout: 1500 })
    .catch(() => failures.push(`${viewport.label}: missed the panel exit.`));
  await page.waitForTimeout(180);
  await page.screenshot({ path: join(screenshotDir, `${viewport.label}-shot-mid-exit.png`) });
  await loader.waitFor({ state: "detached", timeout: 6500 }).catch(() => failures.push(`${viewport.label}: preloader exceeded the six second cap.`));

  const timing = await loaderHandle.evaluate((root) => Number(root.dataset.finishedAt) - Number(root.dataset.startedAt));
  const samples = await page.evaluate(() => window.__loaderSamples);
  if (timing > 6000) failures.push(`${viewport.label}: loader duration was ${timing.toFixed(0)}ms.`);
  if (samples.some((value, index) => index > 0 && value < samples[index - 1])) failures.push(`${viewport.label}: displayed counter decreased.`);
  console.log(`${viewport.label}: fallback stump height ${(stumpHeight * 100).toFixed(1)}%, paper mode, ${timing.toFixed(0)}ms, counter monotonic.`);
  await context.close();
}

const offlineContext = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
const offlinePage = await offlineContext.newPage();
await observe(offlinePage);
await offlinePage.addInitScript(() => {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, options) => String(input).endsWith("/health")
    ? Promise.reject(new TypeError("Failed to fetch"))
    : nativeFetch(input, options);
});
await offlinePage.goto(`${baseUrl}/?preload=1`, { waitUntil: "domcontentloaded" });
await offlinePage.locator(".shot-loader").waitFor({ state: "visible", timeout: 5000 });
await offlinePage.waitForFunction(() => document.querySelector(".loader-status")?.textContent === "OFFLINE", null, { timeout: 4000 })
  .catch(() => failures.push("Offline backend did not display OFFLINE."));
await offlinePage.screenshot({ path: join(screenshotDir, "390x844-shot-offline.png") });
await offlinePage.locator(".shot-loader").waitFor({ state: "detached", timeout: 6500 })
  .catch(() => failures.push("Offline backend held the loader past the six second cap."));
await offlineContext.close();

const reducedContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", ignoreHTTPSErrors: true });
const reducedPage = await reducedContext.newPage();
await reducedPage.goto(`${baseUrl}/?preload=1`, { waitUntil: "domcontentloaded" });
await reducedPage.locator(".shot-loader").waitFor({ state: "visible", timeout: 5000 });
await reducedPage.screenshot({ path: join(screenshotDir, "390x844-shot-reduced.png") });
await reducedPage.waitForFunction(() => document.querySelector(".shot-loader")?.classList.contains("is-simple-exit"), null, { timeout: 6000 })
  .catch(() => failures.push("Reduced-motion loader did not use its simple fade exit."));
await reducedContext.close();

if (consoleErrors.length) failures.push(...consoleErrors);
await browser.close();
if (failures.length) throw new Error(failures.join("\n"));
console.log("Fallback acceptance passed. Clip contact, flight, and [SIX] checks require the licensed source asset.");
