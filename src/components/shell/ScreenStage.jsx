import { Component, createRef } from "react";
import { goToPlace, releasePage } from "./pageScroll.js";
import { playEntrance } from "./screenEntrance.js";
import { setScreenDepth, takeNavigationMark } from "./screenNavigation.js";
import { firstTrail, nextTrail, placeOf } from "./screenTrail.js";

function moveBetween(mark, from, to) {
  if (mark?.kind === "back") return "back";
  if (mark?.kind === "menu" || !to.level) return "beside";
  if (to.level > from.level) return "forward";
  // A form that is cancelled or saved closes over the record it came from. A
  // list (level 0) is different: a link can open it with other filters.
  if (to.level < from.level) return "back";
  return to.screen === from.screen ? "beside" : "forward";
}

/**
 * Holds the open screen. When `screen` or `record` changes, the new one starts
 * at the top, or where it was left when the person goes back, and arrives from
 * the side it is on: deeper `level`s from the right, back from the left.
 * `home` names the app's first screen. See screenTrail.
 *
 * A class, because only getSnapshotBeforeUpdate runs while the old screen is
 * still on the page, with its scroll position.
 */
export class ScreenStage extends Component {
  stage = createRef();
  places = new Map();
  trail = firstTrail(this.props);

  componentDidMount() {
    setScreenDepth(this.trail.length - 1);
  }

  getSnapshotBeforeUpdate(previous) {
    if (placeOf(previous) === placeOf(this.props)) return null;
    const mark = takeNavigationMark();
    const move = moveBetween(mark, previous, this.props);
    this.places.set(placeOf(previous), window.scrollY);
    this.trail = nextTrail(this.trail, previous, this.props, move);
    setScreenDepth(this.trail.length - 1);
    return { move, still: mark?.still };
  }

  componentDidUpdate(_previous, _state, change) {
    if (!change) return;
    const { move, still } = change;
    goToPlace(move === "back" ? this.places.get(placeOf(this.props)) || 0 : 0, this.stage.current);
    // Beside a list, only the open record is new.
    if (!still) playEntrance(this.stage.current.querySelector("[data-stage-focus]") || this.stage.current, move);
  }

  componentWillUnmount() {
    releasePage();
  }

  render() {
    return <div ref={this.stage} className={this.props.className}>{this.props.children}</div>;
  }
}
