// 曲リストのテキスト（AI が出した曲リスト、rekordbox のプレイリスト書き出しなど）を曲の配列に読み解く。
import type { ParsedTrack } from "../api";

const TITLE_HEADERS = ["track title", "トラックタイトル", "title", "タイトル", "曲名"];
const ARTIST_HEADERS = ["artist", "アーティスト", "作者名", "作者"];

// 優先度の高い順。曲名に含まれやすい「/」「-」は前後に空白があるときだけ区切りとみなす。
const SEPARATORS = [/\t/, /\s*—\s*/, /\s*–\s*/, /\s+\/\s+/, /\s+-\s+/];

const BULLET = /^(?:[-*•・+]\s*)/;
// 4桁以上の数字は曲名（「1925」など）として残す。
const NUMBERING = /^#?\d{1,3}(?:[.)．、:：]\s*|[\s\u3000]+)/;

function splitLast(line: string, separator: RegExp): [string, string] | null {
  const global = new RegExp(separator.source, "g");
  let last: RegExpExecArray | null = null;
  for (let m = global.exec(line); m; m = global.exec(line)) last = m;
  if (!last) return null;
  return [line.slice(0, last.index), line.slice(last.index + last[0].length)];
}

function parseLine(raw: string): ParsedTrack | null {
  const line = raw.trim().replace(BULLET, "").replace(NUMBERING, "").trim();
  if (!line) return null;
  for (const separator of SEPARATORS) {
    const parts = splitLast(line, separator);
    if (parts) return { title: parts[0].trim(), artist: parts[1].trim() };
  }
  return { title: line, artist: "" };
}

function findColumn(header: string[], names: string[]): number {
  return header.findIndex((cell) => names.includes(cell.trim().toLowerCase()));
}

function parseTable(lines: string[]): ParsedTrack[] | null {
  const header = lines[0]!.split("\t");
  const titleColumn = findColumn(header, TITLE_HEADERS);
  if (titleColumn < 0) return null;
  const artistColumn = findColumn(header, ARTIST_HEADERS);
  return lines.slice(1).flatMap((line) => {
    const cells = line.split("\t");
    const title = (cells[titleColumn] ?? "").trim();
    if (!title) return [];
    return [{ title, artist: (cells[artistColumn] ?? "").trim() }];
  });
}

export function parseTrackText(text: string): ParsedTrack[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length > 0 && lines[0]!.includes("\t")) {
    const table = parseTable(lines);
    if (table) return table;
  }
  return lines.flatMap((line) => parseLine(line) ?? []);
}

// rekordbox の書き出しは UTF-16LE（BOM 付き）。手で作ったファイルは UTF-8 や Shift_JIS のこともある。
export function decodeTextFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (looksLikeUtf16le(bytes)) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

// ASCII 中心の UTF-16LE は奇数バイトが NUL になる。
function looksLikeUtf16le(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 64);
  let oddNuls = 0;
  for (let i = 1; i < sample.length; i += 2) if (sample[i] === 0) oddNuls++;
  return sample.length >= 2 && oddNuls >= sample.length / 4;
}
