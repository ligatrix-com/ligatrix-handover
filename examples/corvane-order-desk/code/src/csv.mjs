// RFC 4180 CSV: quoted fields, doubled quotes inside them, CRLF or LF rows.

/** Parse CSV text into an array of rows, each an array of strings. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error("unterminated quoted field");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Parse CSV with a header row into objects keyed by column name. */
export function readTable(text, columns) {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error("empty file");
  const missing = columns.filter((c) => !header.includes(c));
  if (missing.length > 0) throw new Error(`missing column(s): ${missing.join(", ")}`);
  return rows.map((cells, index) => {
    if (cells.length !== header.length) throw new Error(`row ${index + 2}: expected ${header.length} fields, got ${cells.length}`);
    return Object.fromEntries(header.map((name, i) => [name, cells[i]]));
  });
}
