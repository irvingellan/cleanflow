/** The `ref` of a question that opens below its button: on a phone it would open behind the tab bar. */
export function bringIntoView(node) {
  node?.scrollIntoView?.({ block: "nearest" });
}
