import { BadRequestException, HttpException, HttpStatus } from "@nestjs/common";
import { MAX_SOURCE_TITLE } from "@sabbaq/core";
import { extractRawText } from "mammoth";
import { PDFParse } from "pdf-parse";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_PAGES = 100;
/** Scanned pages sent to the vision model, per file, on trial and Starter. */
export const SCANNED_PAGE_CAP = 10;
/** DOCX has no pages. This many characters count as one page against the plan cap. */
export const DOCX_CHARS_PER_PAGE = 3000;
/** Fewer letters than this per page on average means the PDF has no usable text layer. */
const MIN_TEXT_PER_PAGE = 25;
const PARSE_TIMEOUT_MS = 60_000;

export const FILE_MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;
export type KnowledgeFileType = keyof typeof FILE_MIME;

export interface ExtractedFile {
  type: KnowledgeFileType;
  pages: number;
  /** One entry per page for a PDF, one entry for a DOCX. */
  pageTexts: string[];
  /** True when the PDF has pages but no text layer. */
  scanned: boolean;
}

/** Magic bytes, not the file name or the declared type. A DOCX is a zip that holds word/document.xml. */
export function detectFileType(buffer: Buffer): KnowledgeFileType | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    return buffer.includes("word/document.xml", 0, "latin1") ? "docx" : null;
  }
  return null;
}

export function fileTitle(name: unknown): string {
  const raw = typeof name === "string" ? name : "";
  const base = raw.split(/[\\/]/).pop() ?? "";
  const withoutExt = base.replace(/\.(pdf|docx)$/i, "");
  const cleaned = withoutExt.replace(/[\u0000-\u001f\u007f]/g, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned || "Document").slice(0, MAX_SOURCE_TITLE);
}

export function assertUpload(buffer: unknown): { buffer: Buffer; type: KnowledgeFileType } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BadRequestException({ code: "file_required", field: "file", message: "Choose a PDF or Word file" });
  }
  if (buffer.length > MAX_FILE_BYTES) {
    throw new HttpException(
      { code: "file_too_large", field: "file", limit: MAX_FILE_BYTES / (1024 * 1024), message: "Files are limited to 20 MB" },
      HttpStatus.PAYLOAD_TOO_LARGE,
    );
  }
  const type = detectFileType(buffer);
  if (!type) throw new BadRequestException({ code: "unsupported_file", field: "file", message: "Only PDF and Word (.docx) files are supported" });
  return { buffer, type };
}

export function tooManyPages(pages: number): BadRequestException {
  return new BadRequestException({ code: "too_many_pages", field: "file", limit: MAX_FILE_PAGES, message: `Files are limited to ${MAX_FILE_PAGES} pages` });
}

export class FileReadError extends Error {
  constructor(readonly code: "unreadable_file" | "encrypted_file") {
    super(code);
  }
}

/** Text per page from a digital PDF or a DOCX. A scanned PDF comes back with `scanned: true` and no text. */
export async function extractFile(buffer: Buffer, type: KnowledgeFileType): Promise<ExtractedFile> {
  return type === "pdf" ? extractPdf(buffer) : extractDocx(buffer);
}

async function extractPdf(buffer: Buffer): Promise<ExtractedFile> {
  const parser = new PDFParse({ data: new Uint8Array(buffer), isEvalSupported: false, stopAtErrors: false } as ConstructorParameters<typeof PDFParse>[0]);
  try {
    const info = await withTimeout(parser.getInfo(), PARSE_TIMEOUT_MS);
    const pages = info.total;
    if (pages > MAX_FILE_PAGES) return { type: "pdf", pages, pageTexts: [], scanned: false };
    const result = await withTimeout(parser.getText({ pageJoiner: "" } as Parameters<typeof parser.getText>[0]), PARSE_TIMEOUT_MS);
    const pageTexts = result.pages
      .sort((a, b) => a.num - b.num)
      .map((page) => cleanText(page.text));
    const letters = pageTexts.join("").replace(/[^\p{L}\p{N}]/gu, "").length;
    return { type: "pdf", pages, pageTexts, scanned: pages > 0 && letters < MIN_TEXT_PER_PAGE * pages };
  } catch (error) {
    if (error instanceof Error && /password/i.test(`${error.name} ${error.message}`)) throw new FileReadError("encrypted_file");
    throw new FileReadError("unreadable_file");
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function extractDocx(buffer: Buffer): Promise<ExtractedFile> {
  try {
    const result = await withTimeout(extractRawText({ buffer }), PARSE_TIMEOUT_MS);
    const text = cleanText(result.value);
    return { type: "docx", pages: Math.max(1, Math.ceil(text.length / DOCX_CHARS_PER_PAGE)), pageTexts: [text], scanned: false };
  } catch {
    throw new FileReadError("unreadable_file");
  }
}

function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("parse_timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const PLAN_LINE =
  /\b\d{1,2}\s*\/\s*\d{1,2}\b|\bpayment plan\b|\bdown ?payment\b|\bon (handover|completion)\b|\bduring construction\b|\bpost[- ]handover\b|\binstal(l)?ments?\b|\bbooking (amount|fee)\b|خطة (ال)?دفع|الدفعة الأولى|دفعة أولى|عند التسليم|بعد التسليم|أثناء البناء|خلال البناء|أقساط|قسط/i;
const PLAN_FIGURE = /\d+(?:\.\d+)?\s*%|\d{1,2}\s*\/\s*\d{1,2}|\d[\d,]{3,}|[٠-٩]/;

/**
 * Payment-plan lines the owner has to confirm before retrieval may use them.
 * A line counts when it names a plan term and carries a figure (a percentage, a split, or an amount).
 */
const PRINT_DATE = /^\d{1,2}\/\d{1,2}\/\d{2,4},\s+\d{1,2}:\d{2}\s*(AM|PM)?$/i;
const PRINT_FOOTER = /\.html\s+\d{1,4}\s*\/\s*\d{1,4}\s*$/i;

/** PDF and browser print chrome: a header date, or a footer like `file.html 1/1`. */
function isPrintChrome(line: string): boolean {
  return PRINT_DATE.test(line) || PRINT_FOOTER.test(line);
}

export function paymentPlanLines(text: string, limit = 12): string[] {
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.length < 4 || line.length > 240) continue;
    if (isPrintChrome(line)) continue;
    if (!PLAN_LINE.test(line) || !PLAN_FIGURE.test(line)) continue;
    if (!lines.includes(line)) lines.push(line);
    if (lines.length >= limit) break;
  }
  return lines;
}
