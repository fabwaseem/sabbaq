/** Excel treats a leading = + - @ as a formula. A leading apostrophe keeps the text. */
const FORMULA_START = /^[=+\-@]/;

export function csvSafeCell(value: string): string {
  let cell = value;
  if (FORMULA_START.test(cell)) cell = `'${cell}`;
  if (/[",\n\r]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

export function csvLine(cells: string[]): string {
  return cells.map(csvSafeCell).join(",");
}
