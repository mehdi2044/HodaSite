import type { Page } from "@playwright/test";
import sharp from "sharp";
import { writeFile } from "node:fs/promises";

/** Capture real internal scroll content at 1:1 scale; never expand or hide CSS.
 * Native fullPage only captures the outer 100dvh document. Tiles omit repeated
 * sticky-header pixels; the dock's reserved viewport band is appended once.
 */
export async function captureFullStorefront(page: Page, filename: string) {
  const scroller = page.locator(".storefront-scroll");
  if (!(await scroller.count())) {
    await page.screenshot({ path: filename, fullPage: true });
    return;
  }
  const reduced = await page.evaluate(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const frames: { buffer: Buffer; top: number }[] = [];
  const positions: {
    scrollTop: number;
    clipTop: number;
    height: number;
    outputTop: number;
  }[] = [];
  const original = await scroller.evaluate((el) => el.scrollTop);
  try {
    const { total, height } = await scroller.evaluate((el) => ({
      total: el.scrollHeight,
      height: el.clientHeight,
    }));
    for (let y = 0; y < total; y += Math.max(1, height - 100)) {
      await scroller.evaluate(
        (el, y) => el.scrollTo({ top: y, behavior: "instant" }),
        y,
      );
      await page.evaluate(
        () =>
          new Promise<void>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          ),
      );
    }
    await page.evaluate(() => document.fonts.ready);
    const metrics = await scroller.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        total: el.scrollHeight,
        height: el.clientHeight,
        x: r.x,
        y: r.y,
        width: r.width,
      };
    });
    let covered = 0;
    while (covered < metrics.total) {
      const top = covered === 0 ? 0 : Math.max(0, covered - 100);
      await scroller.evaluate(
        (el, y) => el.scrollTo({ top: y, behavior: "instant" }),
        top,
      );
      await page.evaluate(
        () =>
          new Promise<void>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          ),
      );
      const actual = await scroller.evaluate((el) => el.scrollTop);
      const clipTop = covered - actual;
      const height = Math.min(
        metrics.height - clipTop,
        metrics.total - covered,
      );
      if (height <= 0) throw Error("Non-progressing full-content capture");
      const buffer = await page.screenshot({
        clip: {
          x: metrics.x,
          y: metrics.y + clipTop,
          width: metrics.width,
          height,
        },
        animations: "disabled",
      });
      positions.push({
        scrollTop: actual,
        clipTop,
        height,
        outputTop: covered,
      });
      frames.push({ buffer, top: covered });
      covered += height;
    }
    const viewport = page.viewportSize()!;
    const bandHeight = viewport.height - metrics.y - metrics.height;
    if (bandHeight > 0) {
      const buffer = await page.screenshot({
        clip: {
          x: metrics.x,
          y: metrics.y + metrics.height,
          width: metrics.width,
          height: bandHeight,
        },
      });
      frames.push({ buffer, top: covered });
      covered += bandHeight;
    }
    await sharp({
      create: {
        width: Math.round(metrics.width),
        height: Math.round(covered),
        channels: 4,
        background: "#f7f4ef",
      },
    })
      .composite(
        frames.map((f) => ({
          input: f.buffer,
          left: 0,
          top: Math.round(f.top),
        })),
      )
      .png()
      .toFile(filename);
    await writeFile(
      filename + ".json",
      JSON.stringify(
        {
          method: "unmodified-scrollport-tiles-1to1",
          viewport,
          reducedMotion: true,
          scrollPositionAtStart: 0,
          scrollContentHeight: metrics.total,
          outputHeight: covered,
          stickyHeaderOverlapExcluded: 100,
          dockBandAppendedOnce: bandHeight,
          positions,
        },
        null,
        2,
      ),
    );
  } finally {
    await scroller.evaluate(
      (el, y) => el.scrollTo({ top: y, behavior: "instant" }),
      original,
    );
    await page.emulateMedia({
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
  }
}
