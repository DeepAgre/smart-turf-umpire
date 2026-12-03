import { chromium } from "playwright";

const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ignoreHTTPSErrors: true, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error" && !message.location().url.startsWith("blob:")) errors.push(`${message.text()} @ ${JSON.stringify(message.location())}`); });
page.on("requestfailed", (request) => { if (request.failure()?.errorText !== "net::ERR_ABORTED" && !request.url().startsWith("blob:")) errors.push(`REQUEST ${request.url()} ${request.failure()?.errorText}`); });
page.on("response", (response) => { if (response.status() >= 400) errors.push(`HTTP ${response.status()} ${response.url()}`); });

await page.goto("https://localhost:5173", { waitUntil: "networkidle" });
await page.locator(".three-stumps-loader").waitFor({ state: "detached", timeout: 6500 });
await page.locator("#session-code").fill("Turf A");
await page.getByRole("button", { name: "Open session" }).click();
await page.locator(".session-transition").waitFor({ state: "hidden", timeout: 12000 });
await page.locator("h1").filter({ hasText: "Turf A" }).waitFor({ timeout: 7000 });
await page.locator(".session-transition").waitFor({ state: "hidden", timeout: 5000 });

await page.getByRole("button", { name: "Start Live" }).first().click();
await page.waitForFunction(() => [...document.querySelectorAll(".camera-tile video")].some((video) => video.srcObject && video.readyState >= 2), { timeout: 8000 });
await page.getByRole("button", { name: /Record/ }).first().click();
await page.waitForTimeout(2700);
await page.getByRole("button", { name: /Stop Recording/ }).first().click();
await page.getByRole("slider", { name: "Clip end point" }).waitFor({ timeout: 8000 });
const range = page.getByRole("slider", { name: "Clip end point" });
await range.evaluate((input) => { input.value = "850"; input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true })); });
await page.getByRole("button", { name: /Extract Selected Clip & Open Review/ }).click();
await page.getByRole("heading", { name: "DELIVERY REVIEW" }).waitFor({ timeout: 20000 });
await page.waitForFunction(() => [...document.querySelectorAll(".review-video-card video")].some((video) => video.readyState >= 1 && video.duration > 0), { timeout: 10000 });
const extractedDuration = await page.locator(".review-video-card video").first().evaluate((video) => video.duration);
await page.getByRole("button", { name: "Override AI Suggestion" }).click();
await page.locator(".decision-card select").selectOption("NO_BALL");
await page.getByRole("button", { name: "Confirm & Log Decision" }).click();
await page.getByRole("button", { name: /SESSION LOGS/ }).click();
await page.getByRole("dialog").locator(".table-wrap tbody tr").first().waitFor({ timeout: 5000 });
const downloadPromise = page.waitForEvent("download");
await page.getByRole("button", { name: /EXPORT CSV/ }).click();
const download = await downloadPromise;
if (errors.length) throw new Error(errors.join("\n"));
console.log(`Desk flow passed: live camera → record → trim → extracted clip playback (${extractedDuration.toFixed(2)}s) → decision logged → CSV download (${download.suggestedFilename()}).`);
await context.close();
await browser.close();

