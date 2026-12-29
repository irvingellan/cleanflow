// The logo at the top of the invoice, prepared where it is picked: cut to what is drawn, on white
// paper and small enough to be saved with the company's record and sent inside the PDF.

const box = { width: 1000, height: 400 };
const analysedEdge = 1600; // Enough to find the drawing in a photo of a card.
const maximumLength = 380_000; // The access rules accept up to 400,000 characters.
const qualities = [0.92, 0.8, 0.65];
const decodeTimeout = 10_000;
const lightPaper = 200;
const visible = 238;

/** The size inside the box the paper has for it. A small logo keeps its own. */
export function logoSize(width, height) {
  const scale = Math.min(box.width / width, box.height / height, 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Turns light paper pure white, in place, and returns the part with something drawn on it.
 * Null when there is nothing to see on white. A logo on its own dark background stays whole.
 */
export function cleanLogo({ data, width, height }) {
  const darkness = (x, y) => {
    const at = (y * width + x) * 4;
    return Math.min(data[at], data[at + 1], data[at + 2]);
  };
  const edge = [];
  for (let x = 0; x < width; x += 1) edge.push(darkness(x, 0), darkness(x, height - 1));
  for (let y = 0; y < height; y += 1) edge.push(darkness(0, y), darkness(width - 1, y));
  // The paper as it looks along the edges, without the few points where the drawing touches them.
  const paper = edge.sort((one, other) => one - other)[Math.floor(edge.length / 10)];
  if (paper >= lightPaper) {
    for (let at = 0; at < data.length; at += 4) {
      for (let channel = at; channel < at + 3; channel += 1) data[channel] = Math.min(255, Math.round((data[channel] * 255) / paper));
    }
  }
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (darkness(x, y) >= visible) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return null;
  // A thin strip of paper stays, so no letter ends at the very edge of the picture.
  const strip = Math.ceil(Math.max(right - left, bottom - top) / 100);
  [left, top] = [Math.max(0, left - strip), Math.max(0, top - strip)];
  [right, bottom] = [Math.min(width - 1, right + strip), Math.min(height - 1, bottom + strip)];
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

const failure = (code) => Object.assign(new Error(code), { code });

function canvasOf(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw failure("logo-unreadable");
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff"; // JPEG has no transparency, and the paper is white.
  context.fillRect(0, 0, width, height);
  return { canvas, context };
}

function decode(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => reject(failure("logo-unreadable")), decodeTimeout);
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); reject(failure("logo-unreadable")); };
    image.src = url;
  });
}

/** The picked file as `{ data, width, height }`. Fails with `logo-unreadable` or `logo-blank`. */
export async function prepareLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await decode(url);
    if (!image.naturalWidth || !image.naturalHeight) throw failure("logo-unreadable");
    const scale = Math.min(1, analysedEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const whole = canvasOf(width, height);
    whole.context.drawImage(image, 0, 0, width, height);
    const points = whole.context.getImageData(0, 0, width, height);
    const part = cleanLogo(points);
    if (!part) throw failure("logo-blank");
    whole.context.putImageData(points, 0, 0);

    const size = logoSize(part.width, part.height);
    const { canvas, context } = canvasOf(size.width, size.height);
    context.drawImage(whole.canvas, part.x, part.y, part.width, part.height, 0, 0, size.width, size.height);
    const data = qualities.map((quality) => () => canvas.toDataURL("image/jpeg", quality))
      .reduce((found, write) => (found && found.length <= maximumLength ? found : write()), "");
    if (!data.startsWith("data:image/jpeg;base64,") || data.length > maximumLength) throw failure("logo-unreadable");
    return { data, ...size };
  } finally {
    URL.revokeObjectURL(url);
  }
}
