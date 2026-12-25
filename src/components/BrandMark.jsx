import mark from "./brandMark.svg?inline";

// The product mark that sits beside the product name. The place that uses it sets the size and the corners.
// The drawing is written by scripts/brand/writeMark.mjs.
export function BrandMark({ className = "cf-brand__mark" }) {
  return <img className={className} src={mark} width="32" height="32" alt="" draggable="false" />;
}
