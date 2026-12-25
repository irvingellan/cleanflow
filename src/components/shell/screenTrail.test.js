import { describe, expect, it } from "vitest";
import { firstTrail, nextTrail } from "./screenTrail.js";

const home = "home";
const start = { screen: "home", level: 0, home };
const list = { screen: "property-list", level: 0, home };
const property = { screen: "property-detail", record: "1", level: 1, home };
const other = { ...property, record: "2" };
const edit = { screen: "property-edit", record: "1", level: 2, home };
const create = { screen: "property-create", level: 2, home };
const newJob = { screen: "create-cleaning", level: 2, home };
const job = { screen: "job-detail", record: "9", level: 3, home };
const checklist = { screen: "checklist-run", record: "9", level: 4, home };

/** Walks through the moves and says which screens Back still has to pass. */
function walk(first, ...moves) {
  let from = first;
  let trail = firstTrail(first);
  for (const [move, to] of moves) {
    trail = nextTrail(trail, from, to, move);
    from = to;
  }
  return trail;
}

describe("the screens that Back still has to pass", () => {
  it("grows with each deeper screen and shrinks with Back", () => {
    expect(walk(start)).toHaveLength(1);
    expect(walk(start, ["beside", list])).toHaveLength(2);
    expect(walk(start, ["beside", list], ["forward", property], ["forward", job])).toHaveLength(4);
    expect(walk(start, ["beside", list], ["forward", property], ["forward", job], ["back", property])).toHaveLength(3);
  });

  it("is one step from the first screen on every menu screen, and none on the first", () => {
    const jobs = { screen: "job-list", level: 0, home };
    expect(walk(start, ["beside", list], ["forward", property], ["beside", jobs])).toEqual(["home/", "job-list/"]);
    expect(walk(start, ["beside", list], ["forward", property], ["beside", start])).toEqual(["home/"]);
  });

  it("a record opened from the first screen returns straight to it", () => {
    expect(walk(start, ["forward", job])).toEqual(["home/", "job-detail/9"]);
  });

  it("Back can pass more than one screen", () => {
    expect(walk(start, ["beside", list], ["forward", property], ["forward", job], ["forward", checklist], ["back", property]))
      .toEqual(["home/", "property-list/", "property-detail/1"]);
  });

  it("another record of the same kind takes the place of the open one", () => {
    expect(walk(start, ["beside", list], ["forward", property], ["beside", other]))
      .toEqual(["home/", "property-list/", "property-detail/2"]);
  });

  it("a form that is done is not a place to return to", () => {
    expect(walk(start, ["beside", list], ["forward", create], ["back", property]))
      .toEqual(["home/", "property-list/", "property-detail/1"]);
    expect(walk(start, ["forward", newJob], ["forward", job])).toEqual(["home/", "job-detail/9"]);
    expect(walk(start, ["beside", list], ["forward", property], ["forward", edit], ["back", property]))
      .toEqual(["home/", "property-list/", "property-detail/1"]);
  });

  it("a screen opened by its own address still leads to a menu screen and to the first one", () => {
    expect(walk(property)).toHaveLength(3);
    expect(walk(list)).toHaveLength(2);
    expect(walk(property, ["back", list])).toHaveLength(2);
  });
});
