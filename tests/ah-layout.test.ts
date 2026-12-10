import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import puppeteer from "puppeteer-core";

const chrome = [
  process.env.CHROME_PATH,
  "/usr/local/bin/google-chrome",
  "/usr/bin/google-chrome",
  "/opt/google/chrome/chrome",
].find((path) => path && existsSync(path));

const reasons = [
  "Short reason.",
  "Middle of a 4-day break. Working it cuts the break into pieces shorter than 3 days, so the off block disappears.",
  "Includes Labor Day (9/6), a day worth keeping off.",
  "Lands on 8/22 (Appointment) outside a vacation exemption. Working 8/21 splits an off block and drops 8/22 ([Need]).",
  "Includes Christmas (12/25), a day worth keeping off. Lands on 12/25 (Family) outside a vacation exemption. Ranked toward the bottom so it is the code you would least like assigned.",
];

function pageHtml(): string {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const cards = Array.from({ length: 18 }, (_, index) => {
    const reason = reasons[index % reasons.length];
    return `<article class="code-row"><div class="code-no">${index + 1}</div><div class="code-body"><div class="code-name">C${index + 1}</div><p class="reason">${reason}</p></div></article>`;
  }).join("");
  return `<!doctype html><html><head><style>${css} body{margin:0;background:#fff} .stack{display:flex;flex-direction:column;gap:0.55rem;padding:16px;max-width:1100px}</style></head><body><div class="stack">${cards}</div></body></html>`;
}

describe("Assign-Hire card alignment", () => {
  it.skipIf(!chrome)("keeps every code on the same left edge at phone, tablet, desktop, and print", async () => {
    const browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
    try {
      const page = await browser.newPage();
      const html = pageHtml();
      const widths = [390, 768, 1280];
      for (const width of widths) {
        await page.setViewport({ width, height: 1400 });
        for (const media of ["screen", "print"] as const) {
          await page.emulateMediaType(media);
          await page.setContent(html, { waitUntil: "domcontentloaded" });
          const lefts = await page.$$eval(".code-name", (nodes) => nodes.map((node) => node.getBoundingClientRect().left));
          expect(lefts, `${width}px ${media}`).toHaveLength(18);
          const first = lefts[0];
          for (const left of lefts) expect(Math.abs(left - first), `${width}px ${media}`).toBeLessThan(1);
          const rankLeft = await page.$eval(".code-no", (node) => node.getBoundingClientRect().left);
          expect(first, `${width}px ${media}`).toBeGreaterThan(rankLeft + 8);
        }
      }
    } finally {
      await browser.close();
    }
  });
});
