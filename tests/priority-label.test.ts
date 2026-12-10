import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import puppeteer from "puppeteer-core";
import { priorityBadge, priorityPlain } from "../src/domain/priorityLabel";

const chrome = [
  process.env.CHROME_PATH,
  "/usr/local/bin/google-chrome",
  "/usr/bin/google-chrome",
  "/opt/google/chrome/chrome",
].find((path) => path && existsSync(path));

describe("priority labels", () => {
  it("uses one badge helper with readable text for both choices", () => {
    expect(priorityBadge("need")).toBe('<span class="prio prio-need">Need</span>');
    expect(priorityBadge("want")).toBe('<span class="prio prio-want">Want</span>');
    expect(priorityPlain("need")).toBe("[Need]");
    expect(priorityPlain("want")).toBe("[Want]");
  });

  it.skipIf(!chrome)("stays inline inside a checkbox sentence at phone width", async () => {
    const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    const html = `<!doctype html><html><head><style>${css} body{margin:0;width:390px}</style></head><body>
      <label class="check"><input type="checkbox" checked /><span>Prefer single shifts tied to a 4-day break<small>A ${priorityBadge("need")} date on the middle shift takes the whole segment instead of an isolated day.</small></span></label>
      <p class="priority-legend">${priorityBadge("need")} is must-have and is covered first. ${priorityBadge("want")} is nice-to-have and is covered if days remain.</p>
    </body></html>`;
    const browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 800 });
      await page.setContent(html, { waitUntil: "domcontentloaded" });
      const boxes = await page.$$eval(".prio", (nodes) =>
        nodes.map((node) => {
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          const parent = node.parentElement!.getBoundingClientRect();
          return {
            text: node.textContent,
            display: style.display,
            background: style.backgroundColor,
            padding: style.padding,
            width: rect.width,
            parentWidth: parent.width,
            top: rect.top,
            nextTop: node.nextSibling && node.nextSibling.nodeType === Node.TEXT_NODE ? rect.top : null,
          };
        }),
      );
      const line = await page.$eval(".check small", (small) => {
        const label = small.querySelector(".prio")!;
        const range = document.createRange();
        const text = [...small.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.includes("date on the middle"));
        range.selectNodeContents(text!);
        const word = range.getClientRects()[0];
        const badge = label.getBoundingClientRect();
        return { badgeTop: badge.top, wordTop: word.top, badgeRight: badge.right, wordLeft: word.left };
      });
      for (const box of boxes) {
        expect(box.display).toBe("inline");
        expect(box.background).toBe("rgba(0, 0, 0, 0)");
        expect(box.padding).toBe("0px");
        expect(box.width).toBeLessThan(box.parentWidth * 0.45);
      }
      expect(Math.abs(line.badgeTop - line.wordTop)).toBeLessThan(4);
      expect(line.wordLeft).toBeGreaterThan(line.badgeRight - 2);
    } finally {
      await browser.close();
    }
  });
});
