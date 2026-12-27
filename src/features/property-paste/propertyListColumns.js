import { foldText } from "../schedule-paste/scheduleTextScan.js";

/** What a column of the list can be. `null` is a column that is not used. */
export const columnRoles = ["name", "address", "client", "phone", "email", "clientPrice", "cleanerPrice", "code", "notes"];
/** One column is enough for these: choosing another one replaces it. */
const singleRoles = new Set(["name", "clientPrice", "cleanerPrice"]);

/** The words titles are made of, in the three languages. */
const vocabulary = Object.fromEntries(Object.entries({
  // Read first: "Property type", "Hourly rate" and "Last cleaning day" are not what their other word says.
  unused: "type tipo id size tamanho tamano status situacao bed beds bedroom bedrooms bath baths bathroom bathrooms quarto quartos banheiro banheiros habitaciones bano banos "
    + "sq sqft ft area frequency frequencia frecuencia date data fecha day dia time url link photo photos foto fotos country pais hour hours hourly hora horas hr hrs h "
    + "tax taxes imposto impuesto payment method building",
  email: "email emails mail correo correos",
  phone: "phone phones mobile cell telefone telefones celular telefono telefonos movil whatsapp tel",
  worker: "cleaner cleaners staff employee employees team equipe equipo faxineira faxineiro limpiadora",
  pay: "pay payout pago pagamento",
  money: "price prices rate rates charge fee amount valor preco precos precio precios tarifa taxa importe cobro",
  bill: "billing mailing cobranca facturacion",
  address: "address street city state zip postal endereco direccion rua calle cidade ciudad estado cep province provincia",
  code: "code codes lock lockbox box key keys keybox pin codigo codigos senha senhas chave chaves llave llaves clave contrasena",
  notes: "note notes instruction instructions comment comments obs observacao observacoes observacion observaciones nota notas instrucao instrucoes instruccion instrucciones "
    + "comentario comentarios details detalhes detalles",
  person: "first last given family surname sobrenome apellido apellidos",
  client: "client clients cliente clientes customer customers owner owners proprietario proprietaria propietario propietaria dono dona dueno duena host anfitriao anfitria anfitrion",
  company: "company business empresa",
  unit: "unit unidade unidad suite apt apartment apartamento",
  name: "property properties propriedade propriedades propiedad propiedades imovel imoveis inmueble inmuebles house houses casa casas home homes listing listings anuncio nickname apelido "
    + "rental rentals airbnb local location place",
  someName: "name names nome nomes nombre nombres title titulo",
  other: "list lista listado the of do da dos das de del la el los las a al to for para por per s e y and no n number numero main primary principal other work full contact contato contacto door porta puerta "
    + "gate portao porton access acceso acesso entry entrada cleaning limpeza limpieza service servico servicio default padrao total usd line info 1 2 3",
}).map(([kind, words]) => [kind, new Set(words.split(" "))]));
const isKnownWord = (word) => Object.values(vocabulary).some((words) => words.has(word));

/** The role a title names, `null` for a column that is known not to be used, `undefined` for any other text. */
export function roleOfTitle(title) {
  const words = foldText(title).replace(/\be[ -]mail/g, "email").match(/[a-z0-9]+/g) ?? [];
  const has = (kind) => words.some((word) => vocabulary[kind].has(word));
  if (has("unused")) return null;
  if (has("email")) return "email";
  if (has("phone")) return "phone";
  if (has("worker") && (has("pay") || has("money"))) return "cleanerPrice";
  if (words.length === 1 && has("pay")) return "cleanerPrice";
  if (has("money")) return "clientPrice";
  // "Zip code" is a part of the address.
  if (has("bill")) return has("address") ? "bill" : null;
  for (const kind of ["address", "code", "notes", "person", "client", "company", "unit", "name"]) if (has(kind)) return kind;
  if (has("someName")) return words.includes("contact") || words.includes("full") ? "person" : "someName";
  return has("worker") ? null : undefined;
}

/** "Property name" is made of title words only. "Beach House" is the name of a property. */
export const isTitle = (cell) => {
  const words = foldText(cell).match(/[a-z0-9]+/g) ?? [];
  return words.length > 0 && words.every((word) => isKnownWord(word) || word === "e");
};
export const isTitleRow = (cells) => cells.filter(isTitle).length >= 2 && cells.some((cell) => roleOfTitle(cell));

const streetWord = /\b(?:st|street|ave?|avenue|blvd|boulevard|dr|drive|rd|road|ln|lane|ct|court|way|pl|place|ter|terrace|cir|circle|hwy|highway|pkwy|parkway|trl|trail|loop)\b/;
const streetStart = /^(?:rua|r\.|av\.?|avenida|calle|c\/|travessa|alameda|rodovia|praca|plaza|carrera|cra\.?|estrada|paseo|camino)\s/;
export const emailPattern = /[^\s,;|<>()]+@[^\s,;|<>()]+\.[a-z]{2,}/i;

export function isPhone(text) {
  const digits = text.replace(/\D/g, "").length;
  return /^\+?[\d\s().-]+$/.test(text) && digits >= 10 && digits <= 15;
}

/** 2 for a street, 1 for a number and a word, which can also be a name such as "3 Palms". */
export function addressStrength(text) {
  const folded = foldText(text);
  if (streetStart.test(folded) || (/^\d+[a-z]?\s+\S/.test(folded) && streetWord.test(folded))) return 2;
  return /^\d+[a-z]?\s+[a-z]{2}/.test(folded) ? 1 : 0;
}

function roleOfContent(values) {
  const written = values.filter(Boolean);
  const most = (test) => written.length > 0 && written.filter(test).length > written.length / 2;
  if (most((value) => emailPattern.test(value))) return "email";
  if (most(isPhone)) return "phone";
  if (most((value) => addressStrength(value) > 0)) return "address";
  return most((value) => /\p{L}{2}/u.test(value)) ? "text" : null;
}

/** What a title says on its own depends on the others: "Name" is a person in a list with phones, and the property in any other. */
function settle(found) {
  const has = (...wanted) => found.some((role) => wanted.includes(role));
  const isPeople = has("phone", "email") && !has("client", "person", "company");
  return found.map((role, index) => {
    if (role === "someName") return has("person") ? null : has("name") || isPeople ? "client" : "name";
    if (role === "bill") return has("address") ? null : "address";
    if (role === "person") return "client";
    if (role === "company") return has("client", "person") ? null : "client";
    if (role === "unit") return has("name") || !has("address") ? "name" : "address";
    return role === "name" && found.indexOf("name") < index ? null : role ?? null;
  });
}

/** What each column is: by its title, by what is in it when there are no titles, and by what the manager chose. */
export function readColumns(titles, rows, chosen = {}) {
  const valuesAt = (index) => rows.slice(0, 30).map((cells) => cells[index] ?? "");
  const count = Math.max(titles?.length ?? 0, ...rows.map((cells) => cells.length), 0);
  const indexes = Array.from({ length: count }, (_, index) => index);
  let roles;
  if (titles) {
    roles = settle(indexes.map((index) => roleOfTitle(titles[index] ?? "")));
    const place = roles.indexOf("name");
    if (place >= 0 && !roles.includes("address") && roleOfContent(valuesAt(place)) === "address") roles[place] = "address";
    for (const role of ["clientPrice", "cleanerPrice"]) roles = roles.map((current, index) => (current === role && roles.indexOf(role) < index ? null : current));
  } else {
    const content = indexes.map((index) => roleOfContent(valuesAt(index)));
    const [first, second] = indexes.filter((index) => content[index] === "text");
    const isPeople = second === undefined && content.some((role) => role === "phone" || role === "email");
    roles = content.map((role, index) => (role !== "text" ? role : index === first ? (isPeople ? "client" : "name") : index === second ? "client" : null));
  }
  for (const [index, role] of Object.entries(chosen)) {
    if (singleRoles.has(role)) roles = roles.map((current) => (current === role ? null : current));
    if (Number(index) < count) roles[index] = role;
  }
  return indexes.map((index) => ({ index, title: titles?.[index] ?? "", sample: valuesAt(index).find(Boolean) ?? "", role: roles[index] }));
}
