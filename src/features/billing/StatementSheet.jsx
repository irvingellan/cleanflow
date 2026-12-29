/**
 * The invoice as the client reads it, from the same document the message and the PDF are written from.
 * `addCompany` is the manager's own button in the place of the logo: it is never part of what is sent.
 */
export function StatementSheet({ document, addCompany = null }) {
  const { logo, company } = document;
  return (
    <article className="statement-sheet" lang={document.language} aria-label={document.title}>
      <header>
        <div className="statement-sheet__top">
          {logo && <img className="statement-sheet__logo" src={logo.data} width={logo.width} height={logo.height} alt={company || "Logo"} />}
          {!logo && company && <p className="statement-sheet__company">{company}</p>}
          {!logo && !company && addCompany}
          <h3>{document.title}</h3>
        </div>
        <dl className="statement-sheet__facts">
          {document.client && (
            <div className="statement-sheet__client">
              <dt>{document.clientLabel}</dt>
              <dd>{document.client}</dd>
            </div>
          )}
          {document.facts.map(({ key, label, value }) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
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
      {document.howToPay && (
        <div className="statement-sheet__pay">
          <h4>{document.payLabel}</h4>
          <p>{document.howToPay}</p>
        </div>
      )}
      {document.note && <p className="statement-sheet__note">{document.note}</p>}
    </article>
  );
}
