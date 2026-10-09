/** Excel treats a leading = + - @, tab, or carriage return as a formula. A leading apostrophe keeps the text. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** A real phone is not a formula, even when it starts with +. */
const PLAIN_PHONE = /^\+?[0-9 ()-]{6,20}$/;

export function csvSafeCell(value: string): string {
  let cell = value;
  if (FORMULA_START.test(cell) && !PLAIN_PHONE.test(cell)) cell = `'${cell}`;
  if (/[",\n\r]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

export function csvLine(cells: string[]): string {
  return cells.map(csvSafeCell).join(",");
}
