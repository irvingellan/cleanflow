/** The statement as the client reads it, from the same document the message and the PDF are written from. */
export function StatementSheet({ document }) {
  return (
    <article className="statement-sheet" lang={document.language} aria-label={document.title}>
      <header>
        {document.company && <p className="statement-sheet__company">{document.company}</p>}
        <h3>{document.title}</h3>
        <p className="statement-sheet__client">{document.client}</p>
        <p>{document.period}</p>
      </header>
      {document.houses.map((house) => (
        <section key={house.key}>
          <h4>{house.name}</h4>
          {house.address && <p>{house.address}</p>}
          <ul>
            {house.rows.map((row, index) => (
              <li key={index}>
                <span>{row.date}</span>
                <small>{row.detail}</small>
                <b>{row.amount}</b>
              </li>
            ))}
            {house.total && <li className="statement-sheet__subtotal"><span>{document.subtotalLabel}</span><small /><b>{house.total}</b></li>}
          </ul>
        </section>
      ))}
      <footer>
        <p><strong>{document.totalLabel}</strong> <span>{document.count}</span></p>
        <strong>{document.total}</strong>
      </footer>
      {document.note && <p className="statement-sheet__note">{document.note}</p>}
    </article>
  );
}
