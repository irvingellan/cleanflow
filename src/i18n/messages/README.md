# Message parts

Each file here is one **part** of the message catalog: an object with the `en`, `pt` and `es` texts of one area.
`index.js` merges the parts, in order, into the single `messages` object used by `../translations.js`.

- **Order matters.** A later part may override a key from an earlier one. Never reorder `parts`.
- **New copy goes in a part**, new or existing, with all three languages. Never add texts to `translations.js`.
- A new part is imported last and appended last to `parts` in `index.js`.
- **Counts:** write the plural under the key and, when one reads differently, the singular under
  `<key>One`. `translate(key, { count })` picks it. Never write "service(s)".
- `../messageCatalog.test.js` checks that every language has the same keys and no empty text.
- **One word per idea**, in every screen (`../messageCatalog.test.js` guards the ones that drifted before):
  - English says "job" to the team and "service" only to the client. The amount is "Cleaner pay"; "Payouts" is the section.
  - Spanish speaks "tú" to the team and "usted" to the client. It says "agregar" and "eliminar".
  - Money is always written by `formatPrice`, as "$1,285.00", in the three languages.
