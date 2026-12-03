import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const baseUrl = process.env.VITE_AUDIT_URL || "https://localhost:5173";
const screenshotDir = resolve("../screenshots");
await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const failures = [];
const consoleErrors = [];
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
const page = await context.newPage();
await page.addInitScript(() => {
  window.__longTasks = [];
  if ("PerformanceObserver" in window) {
    try { new PerformanceObserver((list) => window.__longTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: "longtask", buffered: true }); } catch { /* Unsupported in this browser. */ }
  }
});
page.on("pageerror", (error) => consoleErrors.push(`Page error: ${error.message}`));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(`Console error: ${message.text()}`); });

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.locator(".three-stumps-loader").waitFor({ state: "detached", timeout: 6500 });
await page.waitForTimeout(250);

const auditViewports = [];
for (const width of [1440, 1024, 768, 390]) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(180);
  const result = await page.evaluate(() => {
    const rounded = [...document.querySelectorAll("*")].flatMap((element) => {
      const radius = getComputedStyle(element).borderRadius;
      return radius.split(/\s+/).some((part) => parseFloat(part) !== 0)
        ? [{ tag: element.tagName, className: String(element.className), radius }]
        : [];
    });
    return { rounded, viewport: innerWidth, document: document.documentElement.scrollWidth };
  });
  auditViewports.push(`${width}px: ${result.rounded.length} rounded HTML elements; page overflow ${Math.max(0, result.document - result.viewport)}px`);
  if (result.rounded.length) failures.push(`${width}px has rounded elements: ${JSON.stringify(result.rounded.slice(0, 8))}`);
  if (result.document > result.viewport) failures.push(`${width}px has horizontal document overflow of ${result.document - result.viewport}px`);
}

await page.setViewportSize({ width: 1440, height: 900 });
await page.locator('nav[aria-label="Page navigation"] a[href="#pipeline"]').click();
await page.waitForTimeout(2100);
await page.screenshot({ path: resolve(screenshotDir, "pipeline-step-01.png") });
const pinEntry = await page.evaluate(() => ({ top: document.querySelector("#pipeline").getBoundingClientRect().top, scrollY, viewport: innerHeight, reduced: matchMedia("(prefers-reduced-motion: reduce)").matches }));
if (Math.abs(pinEntry.top - 66) >= 8) failures.push(`Pipeline anchor did not pin below the header: ${JSON.stringify(pinEntry)}.`);
const beforeWheel = await page.locator(".pipeline-grid").evaluate((track) => getComputedStyle(track).transform);
await page.evaluate(() => { window.__longTasks.length = 0; });
const frameStats = page.evaluate(async () => {
  const start = performance.now();
  let frames = 0;
  const tick = (now) => { frames += 1; if (now - start < 1100) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  await new Promise((resolve) => setTimeout(resolve, 1150));
  return { fps: Math.round(frames * 1000 / (performance.now() - start)), longTasks: [...window.__longTasks] };
});
await page.mouse.move(720, 520);
await page.mouse.wheel(0, 400);
await page.waitForTimeout(120);
const duringWheel = await page.locator(".pipeline-grid").evaluate((track) => getComputedStyle(track).transform);
await page.waitForTimeout(1800);
await page.screenshot({ path: resolve(screenshotDir, "pipeline-step-02.png") });
const galleryResult = await page.evaluate(() => {
  const section = document.querySelector(".pipeline-section");
  const cards = [...document.querySelectorAll(".pipeline-card")];
  const viewportCenter = innerWidth / 2;
  const centers = cards.map((card) => Math.abs(card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2 - viewportCenter));
  return {
    transform: getComputedStyle(document.querySelector(".pipeline-grid")).transform,
    maxCenterError: Math.min(...centers),
    sectionProgress: document.querySelector(".gallery-counter")?.textContent,
    sectionTop: section.getBoundingClientRect().top,
  };
});
const fps = await frameStats;
if (beforeWheel === duringWheel) failures.push("A 400px wheel did not move the desktop pipeline track horizontally.");
if (galleryResult.sectionTop < 60 || galleryResult.sectionTop > 72) failures.push(`Pipeline pin is not positioned below the sticky header (${galleryResult.sectionTop}px).`);
if (galleryResult.maxCenterError > 4) failures.push(`Gallery snap settled ${galleryResult.maxCenterError.toFixed(1)}px from panel center (target ±4px).`);
if (galleryResult.sectionProgress !== "02 / 04") failures.push(`The first wheel gesture did not advance one full image (${galleryResult.sectionProgress}).`);
const laterStops = [];
for (let panelNumber = 3; panelNumber <= 4; panelNumber += 1) {
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(1650);
  const stop = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".pipeline-card")];
    return {
      progress: document.querySelector(".gallery-counter")?.textContent,
      centerError: Math.min(...cards.map((card) => Math.abs(card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2 - innerWidth / 2))),
    };
  });
  laterStops.push(stop);
  await page.screenshot({ path: resolve(screenshotDir, `pipeline-step-${String(panelNumber).padStart(2, "0")}.png`) });
  if (stop.progress !== `${String(panelNumber).padStart(2, "0")} / 04`) failures.push(`Wheel did not advance to full image ${panelNumber} (${stop.progress}).`);
  if (stop.centerError > 4) failures.push(`Panel ${panelNumber} settled ${stop.centerError.toFixed(1)}px from center (target ±4px).`);
}

await page.locator("#session-code").fill("Not a turf 123");
await page.getByRole("button", { name: "Open session" }).click();
await page.getByRole("alert").waitFor();
const invalidMessage = await page.getByRole("alert").innerText();
if (!invalidMessage.includes("ERR 01 / TURF NOT FOUND")) failures.push("Invalid turf entry did not show the ERR 01 validation state.");
await page.locator("#session-code").fill("Turf A");
await page.getByRole("button", { name: "Open session" }).click();
await page.locator(".session-transition.is-active").waitFor();
await page.locator(".session-transition.is-active .transition-title").waitFor({ state: "visible", timeout: 6000 });
const transitionBackground = await page.locator(".session-transition").evaluate((element) => getComputedStyle(element).backgroundColor);
if (transitionBackground === "rgba(0, 0, 0, 0)") failures.push("Session transition background must remain solid black while cameras open.");
await page.screenshot({ path: resolve(screenshotDir, "session-transition-black.png") });
await page.locator(".camera-stage").waitFor({ timeout: 6000 });
await page.locator(".session-transition").waitFor({ state: "hidden", timeout: 5000 });
if (!(await page.getByRole("heading", { name: "Turf A" }).count())) failures.push("Valid Turf A did not open the camera workspace.");
await page.getByRole("button", { name: "END SESSION" }).click();
await page.locator(".locked-stage").waitFor({ timeout: 5000 });
await page.waitForFunction(() => Math.abs(window.scrollY) <= 4, { timeout: 2500 });
console.log("Desk state: invalid code rejected; valid Turf A opened under cover; reverse exit returned home.");

const reducedContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ignoreHTTPSErrors: true });
const reducedPage = await reducedContext.newPage();
reducedPage.on("pageerror", (error) => consoleErrors.push(`Reduced-motion page error: ${error.message}`));
reducedPage.on("console", (message) => { if (message.type() === "error") consoleErrors.push(`Reduced-motion console error: ${message.text()}`); });
await reducedPage.goto(baseUrl, { waitUntil: "networkidle" });
console.log(`Reduced motion preference detected: ${await reducedPage.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)}.`);
await reducedPage.locator(".three-stumps-loader").waitFor({ state: "detached", timeout: 6500 });
const reducedGallery = await reducedPage.locator(".pipeline-gallery-shell").evaluate((shell) => {
  const track = shell.querySelector(".pipeline-grid");
  const cards = [...track.querySelectorAll(".pipeline-card")];
  return {
    display: getComputedStyle(track).display,
    overflow: document.documentElement.scrollWidth > innerWidth,
    images: cards.slice(0, 4).map((card) => getComputedStyle(card.querySelector(".pipeline-image")).backgroundImage),
  };
});
if (reducedGallery.overflow || reducedGallery.display !== "flex") failures.push("Reduced-motion desktop gallery should retain the horizontal one-image track without a page scrollbar.");
if (reducedGallery.images.some((image) => image === "none" || !image.includes(".jpg"))) failures.push("One or more pipeline cards have no image background.");
await reducedPage.locator('nav[aria-label="Page navigation"] a[href="#pipeline"]').click();
await reducedPage.waitForTimeout(2100);
await reducedPage.mouse.move(720, 520);
await reducedPage.mouse.wheel(0, 400);
await reducedPage.waitForTimeout(120);
const reducedStep = await reducedPage.locator(".gallery-counter").innerText();
if (reducedStep !== "02 / 04") failures.push(`Reduced-motion wheel did not advance one image (${reducedStep}).`);
await reducedPage.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.pipeline-card[data-panel="02"] .pipeline-wipe')).transform).a <= .02, null, { timeout: 1200 }).catch(() => undefined);
const reducedWipeScale = await reducedPage.locator('.pipeline-card[data-panel="02"] .pipeline-wipe').evaluate((wipe) => new DOMMatrix(getComputedStyle(wipe).transform).a);
if (reducedWipeScale > .02) failures.push(`Reduced-motion image 2 stayed covered by its wipe (${reducedWipeScale.toFixed(2)}).`);
await reducedPage.screenshot({ path: resolve(screenshotDir, "pipeline-reduced-step-02.png") });

if (consoleErrors.length) failures.push(...consoleErrors);
console.log(auditViewports.join("\n"));
console.log(`Desktop gallery: ${[{ progress: galleryResult.sectionProgress, centerError: galleryResult.maxCenterError }, ...laterStops].map((stop) => `${stop.progress} ±${stop.centerError.toFixed(1)}px`).join(", ")}.`);
console.log(`Scroll performance: ${fps.fps} fps; long tasks over 50ms: ${fps.longTasks.filter((duration) => duration > 50).length}.`);
console.log(`Reduced motion: ${reducedGallery.display} layout; horizontal overflow ${reducedGallery.overflow ? "present" : "none"}; ${reducedGallery.images.length} pipeline images present.`);
await reducedContext.close();
await context.close();
await browser.close();
if (failures.length) throw new Error(failures.join("\n"));
