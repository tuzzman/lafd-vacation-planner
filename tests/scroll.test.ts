import { existsSync } from "node:fs";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const chrome = [
  process.env.CHROME_PATH,
  "/usr/local/bin/google-chrome",
  "/usr/bin/google-chrome",
  "/opt/google/chrome/chrome",
].find((path) => path && existsSync(path));

let server: ViteDevServer | undefined;
let browser: Browser | undefined;
let base = "";

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(resolve, 0)));
  }));
}

async function scrollY(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY);
}

/** Click without Playwright's own scroll-into-view, then let the app finish restoring. */
async function select(page: Page, key: string): Promise<{ before: number }> {
  const before = await scrollY(page);
  await page.evaluate((dataKey) => {
    const el = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(dataKey)}"]`);
    if (!el) throw new Error(`Missing ${dataKey}`);
    el.focus();
    el.click();
  }, key);
  await settle(page);
  return { before };
}

describe("scroll and focus survive a selection", () => {
  beforeAll(async () => {
    if (!chrome) return;
    server = await createServer({
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
    });
    await server.listen();
    base = server.resolvedUrls?.local[0] ?? "";
    browser = await chromium.launch({
      executablePath: chrome,
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    });
  });

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it.skipIf(!chrome)("keeps scrollY and the focused control on Profile, Dates, and Plan", async () => {
    const viewports = [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ];
    for (const viewport of viewports) {
      const page = await browser!.newPage({ viewport });
      await page.goto(base, { waitUntil: "networkidle" });
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: "networkidle" });

      await page.locator("[data-key='field:commuterHomeModel']").scrollIntoViewIfNeeded();
      const profile = await select(page, "field:commuterHomeModel");
      expect(profile.before, `profile scroll ${viewport.width}`).toBeGreaterThan(80);
      expect(Math.abs(await scrollY(page) - profile.before), `profile ${viewport.width}`).toBeLessThan(5);
      expect(await page.evaluate(() => document.activeElement?.getAttribute("data-key"))).toBe("field:commuterHomeModel");

      await page.evaluate((key) => document.querySelector<HTMLElement>(`[data-key="${key}"]`)?.click(), "tab:dates");
      await settle(page);
      expect(await scrollY(page), "dates opens at the top").toBeLessThan(5);
      await page.evaluate(() => window.scrollTo(0, 520));
      const dayKey = await page.evaluate(() => {
        const days = [...document.querySelectorAll<HTMLElement>("[data-key^='day:']")];
        const visible = days.find((el) => {
          const box = el.getBoundingClientRect();
          return box.top > 90 && box.bottom < window.innerHeight - 90;
        });
        return visible?.dataset.key ?? "";
      });
      expect(dayKey, `visible day ${viewport.width}`).toMatch(/^day:/);
      const dates = await select(page, dayKey);
      expect(dates.before, `dates scroll ${viewport.width}`).toBeGreaterThan(200);
      expect(Math.abs(await scrollY(page) - dates.before), `dates ${viewport.width}`).toBeLessThan(5);
      expect(await page.evaluate(() => document.activeElement?.getAttribute("data-key"))).toBe(dayKey);

      await page.evaluate((key) => document.querySelector<HTMLElement>(`[data-key="${key}"]`)?.click(), "example");
      await settle(page);
      expect(await scrollY(page), "opening Plan starts at the top").toBeLessThan(5);
      await page.evaluate(() => window.scrollTo(0, 700));
      const plan = await select(page, "tab:plan");
      expect(plan.before, `plan scroll ${viewport.width}`).toBeGreaterThan(200);
      expect(Math.abs(await scrollY(page) - plan.before), `plan ${viewport.width}`).toBeLessThan(5);
      expect(await page.evaluate(() => document.activeElement?.getAttribute("data-key"))).toBe("tab:plan");

      await page.close();
    }
  }, 30000);

  it.skipIf(!chrome)("changes a select once and does not focus it again", async () => {
    const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle" });
    await page.evaluate(() => window.scrollTo(0, 280));

    const result = await page.evaluate(async () => {
      let selectFocus = 0;
      const original = HTMLElement.prototype.focus;
      HTMLElement.prototype.focus = function (this: HTMLElement, ...args: Parameters<HTMLElement["focus"]>) {
        if (this instanceof HTMLSelectElement) selectFocus += 1;
        return original.apply(this, args);
      };
      let renders = 0;
      const root = document.getElementById("app");
      if (!root) throw new Error("missing app");
      const observer = new MutationObserver(() => { renders += 1; });
      observer.observe(root, { childList: true });
      const select = root.querySelector<HTMLSelectElement>("[data-key='field:rank']");
      if (!select) throw new Error("missing rank select");
      const before = window.scrollY;
      select.value = "Firefighter/Paramedic";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(resolve, 40)));
      });
      const after = root.querySelector<HTMLSelectElement>("[data-key='field:rank']");
      observer.disconnect();
      HTMLElement.prototype.focus = original;
      return {
        selectFocus,
        renders,
        value: after?.value ?? "",
        activeIsSelect: document.activeElement instanceof HTMLSelectElement,
        scroll: window.scrollY,
        before,
      };
    });

    expect(result.selectFocus).toBe(0);
    expect(result.renders).toBe(1);
    expect(result.value).toBe("Firefighter/Paramedic");
    expect(result.activeIsSelect).toBe(false);
    expect(result.before).toBeGreaterThan(80);
    expect(Math.abs(result.scroll - result.before)).toBeLessThan(5);
    await page.close();
  }, 30000);
});
