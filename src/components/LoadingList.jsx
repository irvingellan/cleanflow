/** The shape of a list while its first answer is on the way. The sentence is for screen readers. */
export function LoadingList({ message, rows = 4, children }) {
  return (
    <div className="cf-loading" role="status">
      <span className="visually-hidden">{message}</span>
      {children}
      {Array.from({ length: rows }, (_, row) => (
        <span key={row} className="cf-skeleton-row" aria-hidden="true"><span /><span /></span>
      ))}
    </div>
  );
}
