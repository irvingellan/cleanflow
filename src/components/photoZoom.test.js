import { describe, expect, it } from "vitest";
import { cropOver, fitPhoto, largestScale, settleView, softScale, softView, zoomAt } from "./photoZoom.js";

const phone = { width: 390, height: 600 };
const landscape = { width: 1600, height: 1200 };
const portrait = { width: 1200, height: 1600 };

describe("fitPhoto", () => {
  it("shows the whole photo, as large as the stage allows", () => {
    expect(fitPhoto(landscape, phone)).toEqual({ width: 390, height: 292.5 });
    expect(fitPhoto(portrait, { width: 1400, height: 600 })).toEqual({ width: 450, height: 600 });
  });

  it("fills the stage while the size of the photo is unknown", () => {
    expect(fitPhoto({ width: 0, height: 0 }, phone)).toEqual(phone);
  });
});

describe("zoomAt", () => {
  it("keeps the touched point of the photo under the finger", () => {
    const touched = { x: 100, y: -40 };
    const close = zoomAt({ scale: 1, x: 0, y: 0 }, 2.5, touched);
    // The same point of the photo, before and after: (point - offset) / scale.
    expect((touched.x - close.x) / close.scale).toBeCloseTo(100);
    expect((touched.y - close.y) / close.scale).toBeCloseTo(-40);
    const closer = zoomAt(close, 4, { x: -30, y: 80 });
    expect((-30 - closer.x) / closer.scale).toBeCloseTo((-30 - close.x) / close.scale);
    expect((80 - closer.y) / closer.scale).toBeCloseTo((80 - close.y) / close.scale);
  });
});

describe("settleView", () => {
  const fitted = fitPhoto(landscape, phone); // 390 x 292.5

  it("returns to the whole photo when it was made smaller", () => {
    expect(settleView({ scale: 0.6, x: 40, y: 30 }, fitted, phone)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("stops at the largest scale", () => {
    expect(settleView({ scale: 9, x: 0, y: 0 }, fitted, phone).scale).toBe(largestScale);
  });

  it("never leaves an empty strip beside an enlarged photo", () => {
    // At 2x the photo is 780 px wide on a 390 px stage: 195 px to each side.
    expect(settleView({ scale: 2, x: 500, y: 0 }, fitted, phone)).toEqual({ scale: 2, x: 195, y: 0 });
    expect(settleView({ scale: 2, x: -500, y: 0 }, fitted, phone)).toEqual({ scale: 2, x: -195, y: 0 });
  });

  it("centres the side that still fits", () => {
    // At 2x the photo is 585 px tall and the stage has 600.
    expect(settleView({ scale: 2, x: 0, y: 90 }, fitted, phone).y).toBe(0);
  });
});

describe("softView", () => {
  const fitted = fitPhoto(landscape, phone);

  it("follows the finger exactly inside the limits", () => {
    expect(softView({ scale: 2, x: 120, y: 0 }, fitted, phone)).toEqual({ scale: 2, x: 120, y: 0 });
  });

  it("follows the finger less and less beyond them", () => {
    const beyond = softView({ scale: 2, x: 295, y: 0 }, fitted, phone);
    expect(beyond.x).toBeGreaterThan(195);
    expect(beyond.x).toBeLessThan(245);
  });
});

describe("softScale", () => {
  it("follows two fingers exactly inside the limits, and less beyond them", () => {
    expect(softScale(3)).toBe(3);
    expect(softScale(10)).toBeGreaterThan(largestScale);
    expect(softScale(10)).toBeLessThan(7);
    expect(softScale(0.4)).toBeGreaterThan(0.6);
    expect(softScale(0.4)).toBeLessThan(1);
  });
});

describe("cropOver", () => {
  it("places the photo over its square preview, cut like it", () => {
    // Stage at the top left corner, 390 x 600; the preview is a 78 px square with its centre at (59, 339).
    const stage = { left: 0, top: 0, ...phone };
    const preview = { left: 20, top: 300, width: 78, height: 78 };
    const { x, y, scale, cut } = cropOver(preview, fitPhoto(landscape, phone), stage);
    expect(scale).toBeCloseTo(78 / 292.5);
    expect(x).toBeCloseTo(59 - 195);
    expect(y).toBeCloseTo(339 - 300);
    // What stays visible, once scaled, is exactly the square.
    expect((phone.width - 2 * cut.x) * scale).toBeCloseTo(78);
    expect((phone.height - 2 * cut.y) * scale).toBeCloseTo(78);
  });
});
