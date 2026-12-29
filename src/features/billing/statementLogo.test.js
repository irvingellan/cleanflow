import { describe, expect, it } from "vitest";
import { cleanLogo, logoSize } from "./statementLogo.js";

const colors = { ".": [246, 247, 248], ",": [250, 251, 252], "#": [20, 20, 20], y: [250, 220, 10], w: [255, 255, 255] };
/** A picture drawn with one letter per point. */
const picture = (...rows) => {
  const data = new Uint8ClampedArray(rows.flatMap((row) => [...row].flatMap((letter) => [...colors[letter], 255])));
  return { data, width: rows[0].length, height: rows.length, at: (x, y) => [...data.subarray((y * rows[0].length + x) * 4, (y * rows[0].length + x) * 4 + 3)] };
};

describe("logo picked by the manager", () => {
  it("keeps what is drawn and a thin strip around it, on pure white, so no grey rectangle shows on the paper", () => {
    const image = picture(
      "..,,....",
      "..,#....",
      "...##y..",
      ",.......",
      "........",
    );
    expect(cleanLogo(image)).toEqual({ x: 2, y: 0, width: 5, height: 4 });
    expect(image.at(0, 0)).toEqual([255, 255, 255]);
    expect(image.at(2, 0)).toEqual([255, 255, 255]);
    expect(Math.max(...image.at(3, 1))).toBeLessThan(30);
    expect(image.at(5, 2)[2]).toBeLessThan(20);
  });

  it("still finds the paper when the drawing touches one edge", () => {
    const image = picture("....................", "#...................", "....................");
    expect(cleanLogo(image)).toEqual({ x: 0, y: 1, width: 1, height: 1 });
    expect(image.at(10, 1)).toEqual([255, 255, 255]);
  });

  it("leaves a logo with its own dark background as it is", () => {
    const image = picture("#####", "##w##", "#####");
    expect(cleanLogo(image)).toEqual({ x: 0, y: 0, width: 5, height: 3 });
    expect(image.at(0, 0)).toEqual([20, 20, 20]);
  });

  it("says there is nothing to see in a white logo made for a dark background", () => {
    expect(cleanLogo(picture("www", "www"))).toBeNull();
    expect(cleanLogo(picture("...", ",,,"))).toBeNull();
  });

  it("fits the box the paper has for it, and never grows", () => {
    expect(logoSize(3000, 1200)).toEqual({ width: 1000, height: 400 });
    expect(logoSize(2000, 200)).toEqual({ width: 1000, height: 100 });
    expect(logoSize(500, 2000)).toEqual({ width: 100, height: 400 });
    expect(logoSize(640, 273)).toEqual({ width: 640, height: 273 });
    expect(logoSize(5000, 1)).toEqual({ width: 1000, height: 1 });
  });
});
