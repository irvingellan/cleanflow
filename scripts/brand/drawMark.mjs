// The CleanFlow mark: a home with the light on, inside a soap bubble.
// One drawing for every size. It has no letters, so a new product name does not change it.
const radians = (degrees) => (degrees * Math.PI) / 180;
const round = (value) => Number(value.toFixed(2));
const pointOn = (cx, cy, radius, degrees) => [
  round(cx + radius * Math.cos(radians(degrees))),
  round(cy + radius * Math.sin(radians(degrees))),
];
const arc = (cx, cy, radius, from, to) => (
  `M${pointOn(cx, cy, radius, from).join(" ")}A${round(radius)} ${round(radius)} 0 0 1 ${pointOn(cx, cy, radius, to).join(" ")}`
);

const TILE = ["#5fd6bf", "#1ca78f", "#08695d"];

// How much detail each use can carry, and how much of the tile the bubble takes.
const DETAIL = {
  icon: { cx: 488, cy: 540, radius: 338, zoom: 1.06, companion: true }, // installed icon, inside the maskable safe zone
  mark: { cx: 512, cy: 512, radius: 424, zoom: 1.12 }, // beside the product name, 28 to 32 px
  tiny: { cx: 512, cy: 512, radius: 420, zoom: 1.2, flat: true }, // browser tab, 16 px
};

function home(url, flat) {
  const panes = flat
    ? `<rect x="440" y="498" width="144" height="144" rx="30"/>`
    : [[445, 503], [517, 503], [445, 575], [517, 575]]
      .map(([x, y]) => `<rect x="${x}" y="${y}" width="62" height="62" rx="14"/>`).join("");
  return `<g${flat ? "" : ` filter="${url("drop")}"`} fill="${url("paper")}">`
    + `<rect x="600" y="334" width="60" height="130" rx="17"/>`
    + `<path d="M512 344 328 498H696Z" stroke="${url("paper")}" stroke-width="66" stroke-linejoin="round"/>`
    + `<rect x="370" y="470" width="284" height="222" rx="40"/></g>`
    + (flat ? "" : `<rect x="436" y="498" width="152" height="146" rx="42" fill="#ffab55" opacity=".6" filter="${url("glow")}"/>`)
    + `<g fill="${url("light")}">${panes}</g>`;
}

function schedule(url) {
  return `<rect x="334" y="366" width="356" height="326" rx="66" fill="${url("paper")}" filter="${url("drop")}"/>`
    + `<path d="M334 462V432a66 66 0 0 1 66-66H624a66 66 0 0 1 66 66V462Z" fill="${url("light")}"/>`
    + `<rect x="410" y="322" width="44" height="92" rx="22" fill="#fff"/><rect x="570" y="322" width="44" height="92" rx="22" fill="#fff"/>`
    + `<path d="M432 580l56 56 108-112" fill="none" stroke="${TILE[1]}" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// `picture`: "home" (CleanFlow) or "schedule" (the cleaner's own installed app). `corner` rounds the tile in place.
export function drawMark({ picture = "home", detail = "icon", corner = 0, id = "cf" } = {}) {
  const { cx, cy, radius, zoom, companion = false, flat = false } = DETAIL[detail];
  const unit = radius / 352;
  const url = (name) => `url(#${id}-${name})`;
  const scale = round(unit * zoom);
  const size = (value) => round(value * unit);
  const [sx, sy] = pointOn(cx, cy, radius + 62, -43);
  const small = 54;
  const [light0, light1] = picture === "home" ? [500, 640] : [366, 470];
  const gradient = (name, stops, box = `x1="0" y1=".1" x2="1" y2=".9"`) => (
    `<linearGradient id="${id}-${name}" ${box}>${stops.map(([offset, color, opacity]) => (
      `<stop offset="${offset}" stop-color="${color}"${opacity === undefined ? "" : ` stop-opacity="${opacity}"`}/>`
    )).join("")}</linearGradient>`
  );
  const blur = (name, amount) => (
    `<filter id="${id}-${name}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${amount}"/></filter>`
  );

  const defs = [
    gradient("tile", [[0, TILE[0]], [0.5, TILE[1]], [1, TILE[2]]], `x1=".08" y1="0" x2=".92" y2="1"`),
    `<radialGradient id="${id}-sun" cx=".24" cy=".06" r=".9"><stop stop-color="#fff" stop-opacity=".36"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`,
    gradient("paper", [[0, "#ffffff"], [1, "#e2f6ef"]], `gradientUnits="userSpaceOnUse" x1="0" y1="310" x2="0" y2="700"`),
    gradient("light", [[0, "#ffc46a"], [1, "#ff9147"]], `gradientUnits="userSpaceOnUse" x1="0" y1="${light0}" x2="0" y2="${light1}"`),
  ];
  if (!flat) defs.push(
    `<radialGradient id="${id}-film"><stop stop-color="#eafffa" stop-opacity=".2"/><stop offset=".68" stop-color="#eafffa" stop-opacity=".16"/><stop offset=".9" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity=".6"/></radialGradient>`,
    gradient("rim", [[0, "#f2ffff"], [0.2, "#a5ecff"], [0.4, "#c7b5ff"], [0.56, "#ffc6e6"], [0.72, "#ffd8a2"], [0.88, "#e6ffbf"], [1, "#c2fff3"]]),
    gradient("rim2", [[0, "#cbb9ff"], [0.35, "#fff", 0.1], [0.65, "#fff", 0.1], [1, "#ffe3ad"]], `x1="1" y1="0" x2="0" y2="1"`),
    gradient("shine", [[0, "#fff", 0.96], [1, "#fff", 0.62]], `x1="0" y1="1" x2="1" y2="0"`),
    `<filter id="${id}-drop" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="15" stdDeviation="17" flood-color="#04443a" flood-opacity=".38"/></filter>`,
    blur("glow", 20),
    blur("soft", size(19)),
    blur("edge", 2.4),
    `<mask id="${id}-outside"><rect width="1024" height="1024" fill="#fff"/><circle cx="${cx}" cy="${cy}" r="${radius - 6}" fill="#000"/></mask>`,
    `<clipPath id="${id}-inside"><circle cx="${cx}" cy="${cy}" r="${radius}"/></clipPath>`,
  );
  if (companion) defs.push(`<clipPath id="${id}-inside2"><circle cx="${sx}" cy="${sy}" r="${small}"/></clipPath>`);

  const picturePlace = `translate(${round(cx - 512 * scale)} ${round(cy - 514 * scale)}) scale(${scale})`;
  const inside = `<g transform="${picturePlace}">${picture === "home" ? home(url, flat) : schedule(url)}</g>`;
  const line = radius - size(9);
  const ring = (stroke, width, extra = "") => (
    `<circle cx="${cx}" cy="${cy}" r="${round(line)}" fill="none" stroke="${stroke}" stroke-width="${width}"${extra}/>`
  );

  const bubble = flat
    ? `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="#fff" opacity=".16"/>${inside}${ring("#fff", 44, ` opacity=".9"`)}`
    : `<g mask="${url("outside")}"><circle cx="${cx}" cy="${cy + 30}" r="${radius - 4}" fill="#04443a" opacity=".42" filter="${url("soft")}"/></g>`
      + `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${url("film")}"/>`
      + `<g clip-path="${url("inside")}"><circle cx="${cx}" cy="${cy}" r="${round(radius - size(12))}" fill="none" stroke="${url("rim")}" stroke-width="${size(76)}" opacity=".85" filter="${url("soft")}"/></g>`
      + inside
      + ring(url("rim"), size(17))
      + ring(url("rim2"), size(17), ` opacity=".7"`)
      + `<g fill="none" stroke-linecap="round" filter="${url("edge")}">`
      + `<path d="${arc(cx, cy, radius - size(58), 212, 250)}" stroke="${url("shine")}" stroke-width="${size(42)}"/>`
      + `<path d="${arc(cx, cy, radius - size(58), 194, 197)}" stroke="#fff" stroke-width="${size(30)}" opacity=".9"/>`
      + `<path d="${arc(cx, cy, radius - size(46), 34, 62)}" stroke="#fff" stroke-width="${size(17)}" opacity=".5"/></g>`;
  const smallBubble = companion
    ? `<circle cx="${sx}" cy="${sy}" r="${small}" fill="${url("film")}"/>`
      + `<g clip-path="${url("inside2")}"><circle cx="${sx}" cy="${sy}" r="${small - 2}" fill="none" stroke="${url("rim")}" stroke-width="24" opacity=".85"/></g>`
      + `<circle cx="${sx}" cy="${sy}" r="${small - 3}" fill="none" stroke="#fff" stroke-width="6" opacity=".85"/>`
      + `<path d="${arc(sx, sy, small - 20, 205, 255)}" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/>`
    : "";
  const tile = (fill) => `<rect width="1024" height="1024"${corner ? ` rx="${corner}"` : ""} fill="${fill}"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>${defs.join("")}</defs>`
    + `${tile(url("tile"))}${tile(url("sun"))}${bubble}${smallBubble}</svg>\n`;
}
