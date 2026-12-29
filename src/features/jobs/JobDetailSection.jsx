// Presentation only: opening a section never invokes a domain operation.
// Content stays mounted so collapsing a section cannot discard a pending form.
/** `detail` is what the title row says without opening; `isOpen` opens a section that needs an answer. */
export function JobDetailSection({ title, detail = "", isOpen = false, children, jobId }) {
  return (
    <details key={jobId} className="job-detail-section" open={isOpen || undefined}>
      <summary>{detail ? <><span>{title}</span> <span className="job-detail-section__detail">{detail}</span></> : title}</summary>
      <div className="job-detail-section__content">{children}</div>
    </details>
  );
}

export function revealJobDetailSection(element) {
  const section = element?.closest("details.job-detail-section");
  if (section) section.open = true;
}
