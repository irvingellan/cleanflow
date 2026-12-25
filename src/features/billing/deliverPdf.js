/** On a phone the share sheet takes the file straight to WhatsApp or Mail; a computer saves it. */
export function sharesFiles() {
  return window.matchMedia?.("(pointer: coarse)").matches === true && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [new File([""], "statement.pdf", { type: "application/pdf" })] });
}

function save(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari still reads it after the click.
}

/** `bytes` is made before this call: a phone opens the share sheet only right after the tap. */
export async function deliverPdf(bytes, name) {
  const file = new File([bytes], name, { type: "application/pdf" });
  if (!sharesFiles()) return save(file);
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (error?.name !== "AbortError") throw error; // Closing the share sheet is a choice, not a failure.
  }
}
