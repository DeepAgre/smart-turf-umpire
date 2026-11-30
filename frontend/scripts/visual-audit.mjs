import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const browser = await chromium.launch();
const outputDirectory = new URL("../visual-audit/", import.meta.url);
const baseUrl = process.env.VITE_AUDIT_URL || "http://127.0.0.1:5173";
await mkdir(outputDirectory, { recursive: true });
const page = await browser.newPage({ deviceScaleFactor: 1 });
const failures = [];
page.on("pageerror", (error) => failures.push(`Browser error: ${error.message}`));

for (const width of [1440, 1024, 768, 390]) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.waitForTimeout(1750);
  await page.locator(".pipeline-grid").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1400);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  const result = await page.evaluate(() => {
    const rounded = [...document.querySelectorAll("*")].flatMap((element) => {
      const radius = getComputedStyle(element).borderRadius;
      return radius.split(/\s+/).some((part) => parseFloat(part) !== 0)
        ? [{ tag: element.tagName, className: String(element.className), radius }]
        : [];
    });
    return { rounded, viewport: innerWidth, document: document.documentElement.scrollWidth };
  });
  await page.screenshot({ path: join(fileURLToPath(outputDirectory), `${width}.png`), fullPage: true });
  console.log(`${width}px: ${result.rounded.length} rounded elements; horizontal overflow ${Math.max(0, result.document - result.viewport)}px`);
  if (result.rounded.length) failures.push(`${width}px has rounded elements: ${JSON.stringify(result.rounded.slice(0, 8))}`);
  if (result.document > result.viewport) failures.push(`${width}px has horizontal overflow of ${result.document - result.viewport}px`);
}

await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.locator("#session-code").fill("Not a turf 123");
await page.getByRole("button", { name: "Open session" }).click();
await page.getByRole("alert").waitFor();
if (!(await page.getByRole("alert").innerText()).includes("Turf A to Turf Z")) throw new Error("Invalid turf input did not show its validation message.");
await page.locator("#session-code").fill("Turf A");
await page.getByRole("button", { name: "Open session" }).click();
await page.locator(".camera-stage").waitFor();
if (!(await page.getByRole("heading", { name: "Turf A" }).count())) throw new Error("Opening Turf A did not enter the camera stage.");
await page.getByRole("button", { name: "END SESSION" }).click();
await page.locator(".locked-stage").waitFor();
console.log("Desk state: LOCKED → CAMERAS → LOCKED interaction passed.");

await browser.close();
if (failures.length) throw new Error(failures.join("\n"));
