// テスト用に rekordbox の export.pdb（DeviceSQL 形式）を組み立てる。
// 形式は Deep Symmetry の crate-digger / rekordcrate の解析結果に従う。

export const PAGE_SIZE = 4096;
const HEAP_START = 0x28;

export const TABLE = {
  tracks: 0,
  artists: 2,
  playlistTree: 7,
  playlistEntries: 8,
  historyPlaylists: 11,
  historyEntries: 12,
} as const;

export type PdbRow = { bytes: Uint8Array; present?: boolean };
export type PdbPage = { rows: PdbRow[]; index?: boolean };
export type PdbTable = { type: number; pages: PdbPage[] };

class Bytes {
  private parts: number[] = [];
  u8(v: number) {
    this.parts.push(v & 0xff);
    return this;
  }
  u16(v: number) {
    return this.u8(v).u8(v >> 8);
  }
  u32(v: number) {
    return this.u16(v & 0xffff).u16(v >>> 16);
  }
  raw(b: Uint8Array) {
    b.forEach((x) => this.parts.push(x));
    return this;
  }
  get length() {
    return this.parts.length;
  }
  build() {
    return Uint8Array.from(this.parts);
  }
}

export type StringKind = "short" | "ascii" | "utf16";

export function deviceString(text: string, kind: StringKind = "utf16"): Uint8Array {
  if (kind === "short") {
    return new Bytes()
      .u8(((text.length + 1) << 1) | 1)
      .raw(new TextEncoder().encode(text))
      .build();
  }
  if (kind === "ascii") {
    return new Bytes()
      .u8(0x40)
      .u16(text.length + 4)
      .u8(0)
      .raw(new TextEncoder().encode(text))
      .build();
  }
  const body = new Bytes();
  for (let i = 0; i < text.length; i++) body.u16(text.charCodeAt(i));
  return new Bytes()
    .u8(0x90)
    .u16(body.length + 4)
    .u8(0)
    .raw(body.build())
    .build();
}

export function trackRow(opts: { id: number; artistId: number; title: string; kind?: StringKind }) {
  const head = new Bytes()
    .u16(0x24)
    .u16(0)
    .u32(0)
    .u32(44100)
    .u32(0)
    .u32(0)
    .u32(0)
    .u16(0)
    .u16(0)
    .u32(0) // artwork
    .u32(0) // key
    .u32(0) // original artist
    .u32(0) // label
    .u32(0) // remixer
    .u32(320) // bitrate
    .u32(1) // track number
    .u32(12800) // tempo
    .u32(0) // genre
    .u32(0) // album
    .u32(opts.artistId)
    .u32(opts.id)
    .u16(1)
    .u16(0)
    .u16(2024)
    .u16(16)
    .u16(180)
    .u16(29)
    .u8(0)
    .u8(0)
    .u16(1)
    .u16(0);
  // 21 個の文字列オフセットのあと、空文字列を1つ置き、曲名（17番目）だけ中身を入れる。
  const offsetsStart = head.length;
  const stringsStart = offsetsStart + 21 * 2;
  const empty = deviceString("", "short");
  const title = deviceString(opts.title, opts.kind);
  const titleOffset = stringsStart + empty.length;
  for (let i = 0; i < 21; i++) head.u16(i === 17 ? titleOffset : stringsStart);
  return head.raw(empty).raw(title).build();
}

export function artistRow(opts: { id: number; name: string; far?: boolean; kind?: StringKind }) {
  const name = deviceString(opts.name, opts.kind);
  if (opts.far) {
    return new Bytes().u16(0x64).u16(0).u32(opts.id).u8(3).u8(0).u16(12).raw(name).build();
  }
  return new Bytes().u16(0x60).u16(0).u32(opts.id).u8(3).u8(10).raw(name).build();
}

export function playlistTreeRow(opts: {
  id: number;
  parentId: number;
  name: string;
  folder?: boolean;
  sortOrder?: number;
}) {
  return new Bytes()
    .u32(opts.parentId)
    .u32(0)
    .u32(opts.sortOrder ?? 0)
    .u32(opts.id)
    .u32(opts.folder ? 1 : 0)
    .raw(deviceString(opts.name))
    .build();
}

export function playlistEntryRow(opts: { index: number; trackId: number; playlistId: number }) {
  return new Bytes().u32(opts.index).u32(opts.trackId).u32(opts.playlistId).build();
}

export function historyPlaylistRow(opts: { id: number; name: string }) {
  return new Bytes().u32(opts.id).raw(deviceString(opts.name)).build();
}

export function historyEntryRow(opts: { trackId: number; playlistId: number; index: number }) {
  return new Bytes().u32(opts.trackId).u32(opts.playlistId).u32(opts.index).build();
}

function buildPage(page: PdbPage, pageIndex: number, type: number, nextPage: number) {
  const buf = new Uint8Array(PAGE_SIZE);
  const view = new DataView(buf.buffer);
  view.setUint32(0x04, pageIndex, true);
  view.setUint32(0x08, type, true);
  view.setUint32(0x0c, nextPage, true);
  const numRows = page.rows.length;
  const numValid = page.rows.filter((r) => r.present !== false).length;
  const packed = (numRows & 0x1fff) | ((numValid & 0x7ff) << 13);
  buf[0x18] = packed & 0xff;
  buf[0x19] = (packed >> 8) & 0xff;
  buf[0x1a] = (packed >> 16) & 0xff;
  buf[0x1b] = page.index ? 0x64 : 0x24;

  let heap = 0;
  page.rows.forEach((row, i) => {
    // 行は4バイト境界に置く
    heap = (heap + 3) & ~3;
    buf.set(row.bytes, HEAP_START + heap);
    const group = Math.floor(i / 16);
    const sub = i % 16;
    const groupEnd = PAGE_SIZE - group * 0x24;
    view.setUint16(groupEnd - 6 - sub * 2, heap, true);
    if (row.present !== false) {
      const flags = view.getUint16(groupEnd - 4, true);
      view.setUint16(groupEnd - 4, flags | (1 << sub), true);
    }
    heap += row.bytes.length;
  });
  return buf;
}

export function buildPdb(tables: PdbTable[], pageSize = PAGE_SIZE): ArrayBuffer {
  if (pageSize !== PAGE_SIZE) throw new Error("only 4096 supported");
  // page 0 はファイルヘッダー。各テーブルのページを順に並べる。
  const pages: Uint8Array[] = [new Uint8Array(PAGE_SIZE)];
  const pointers: { type: number; first: number; last: number }[] = [];
  for (const table of tables) {
    const first = pages.length;
    table.pages.forEach((page, i) => {
      const index = pages.length;
      const next = i === table.pages.length - 1 ? 0x3fffffff : index + 1;
      pages.push(buildPage(page, index, table.type, next));
    });
    pointers.push({ type: table.type, first, last: pages.length - 1 });
  }
  const header = new DataView(pages[0]!.buffer);
  header.setUint32(0x04, PAGE_SIZE, true);
  header.setUint32(0x08, tables.length, true);
  header.setUint32(0x0c, pages.length, true);
  pointers.forEach((p, i) => {
    const o = 0x1c + i * 16;
    header.setUint32(o, p.type, true);
    header.setUint32(o + 4, 0, true);
    header.setUint32(o + 8, p.first, true);
    header.setUint32(o + 12, p.last, true);
  });
  const out = new Uint8Array(pages.length * PAGE_SIZE);
  pages.forEach((p, i) => out.set(p, i * PAGE_SIZE));
  return out.buffer;
}
