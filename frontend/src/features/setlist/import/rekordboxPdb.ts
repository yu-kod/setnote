// rekordbox が USB に書き出す PIONEER/rekordbox/export.pdb（DeviceSQL 形式）を読む。
// 形式は非公開だが、Deep Symmetry の crate-digger / rekordcrate による解析結果に従っている。
// ファイルはブラウザの中だけで読み、サーバーには送らない。
import type { ParsedTrack } from "../api";

export class RekordboxExportError extends Error {}

export type RekordboxHistory = { id: number; name: string; tracks: ParsedTrack[] };
export type RekordboxPlaylist = { id: number; name: string; path: string[]; tracks: ParsedTrack[] };
export type RekordboxLibrary = { histories: RekordboxHistory[]; playlists: RekordboxPlaylist[] };

const TABLE_TRACKS = 0;
const TABLE_ARTISTS = 2;
const TABLE_PLAYLIST_TREE = 7;
const TABLE_PLAYLIST_ENTRIES = 8;
const TABLE_HISTORY_PLAYLISTS = 11;
const TABLE_HISTORY_ENTRIES = 12;

const HEAP_START = 0x28;
const ROW_GROUP_SIZE = 0x24;
const INDEX_PAGE_FLAG = 0x40;
const TRACK_TITLE_STRING = 17;

type Row = { view: DataView; offset: number };

class Reader {
  readonly view: DataView;
  readonly pageSize: number;
  private readonly tables = new Map<number, { first: number; last: number }>();

  constructor(buffer: ArrayBuffer) {
    if (buffer.byteLength < 0x1c) throw new RekordboxExportError("too small");
    this.view = new DataView(buffer);
    this.pageSize = this.view.getUint32(4, true);
    const numTables = this.view.getUint32(8, true);
    const validPageSize =
      this.pageSize >= 512 && this.pageSize <= 65536 && (this.pageSize & (this.pageSize - 1)) === 0;
    if (
      this.view.getUint32(0, true) !== 0 ||
      !validPageSize ||
      buffer.byteLength < this.pageSize ||
      numTables === 0 ||
      0x1c + numTables * 16 > this.pageSize
    ) {
      throw new RekordboxExportError("not an export.pdb");
    }
    for (let i = 0; i < numTables; i++) {
      const o = 0x1c + i * 16;
      this.tables.set(this.view.getUint32(o, true), {
        first: this.view.getUint32(o + 8, true),
        last: this.view.getUint32(o + 12, true),
      });
    }
  }

  rows(type: number): Row[] {
    const table = this.tables.get(type);
    if (!table) return [];
    const rows: Row[] = [];
    const visited = new Set<number>();
    let page = table.first;
    for (;;) {
      if (visited.has(page)) break;
      visited.add(page);
      const base = page * this.pageSize;
      if (base + this.pageSize > this.view.byteLength) throw new RekordboxExportError("bad page");
      const next = this.view.getUint32(base + 0x0c, true);
      const flags = this.view.getUint8(base + 0x1b);
      if ((flags & INDEX_PAGE_FLAG) === 0) rows.push(...this.pageRows(base));
      if (page === table.last) break;
      page = next;
    }
    return rows;
  }

  private pageRows(base: number): Row[] {
    const packed =
      this.view.getUint8(base + 0x18) |
      (this.view.getUint8(base + 0x19) << 8) |
      (this.view.getUint8(base + 0x1a) << 16);
    const numRows = packed & 0x1fff;
    const rows: Row[] = [];
    for (let group = 0; group * 16 < numRows; group++) {
      const groupEnd = base + this.pageSize - group * ROW_GROUP_SIZE;
      const present = this.view.getUint16(groupEnd - 4, true);
      const count = Math.min(16, numRows - group * 16);
      for (let i = 0; i < count; i++) {
        if ((present & (1 << i)) === 0) continue;
        const offset = this.view.getUint16(groupEnd - 6 - i * 2, true);
        rows.push({ view: this.view, offset: base + HEAP_START + offset });
      }
    }
    return rows;
  }
}

const u16 = (row: Row, at: number) => row.view.getUint16(row.offset + at, true);
const u32 = (row: Row, at: number) => row.view.getUint32(row.offset + at, true);

function readString(view: DataView, at: number): string {
  const head = view.getUint8(at);
  if (head & 1) {
    const length = (head >> 1) - 1;
    return decode("ascii", view, at + 1, length);
  }
  const length = view.getUint16(at + 1, true) - 4;
  return decode(head === 0x90 ? "utf-16le" : "ascii", view, at + 4, length);
}

function decode(encoding: "ascii" | "utf-16le", view: DataView, at: number, length: number) {
  if (length <= 0) return "";
  const bytes = new Uint8Array(view.buffer, at, length);
  // DeviceSQL の「ASCII」には Latin-1 の文字が入ることがあるので UTF-8 として読む。
  return new TextDecoder(encoding === "ascii" ? "utf-8" : "utf-16le").decode(bytes);
}

type TrackInfo = { title: string; artistId: number };

function readLibrary(reader: Reader): RekordboxLibrary {
  const artists = new Map<number, string>();
  for (const row of reader.rows(TABLE_ARTISTS)) {
    const nameOffset = u16(row, 0) === 0x64 ? u16(row, 0x0a) : row.view.getUint8(row.offset + 9);
    artists.set(u32(row, 4), readString(row.view, row.offset + nameOffset).trim());
  }

  const tracks = new Map<number, TrackInfo>();
  for (const row of reader.rows(TABLE_TRACKS)) {
    const titleOffset = u16(row, 0x5e + TRACK_TITLE_STRING * 2);
    tracks.set(u32(row, 0x48), {
      title: readString(row.view, row.offset + titleOffset).trim(),
      artistId: u32(row, 0x44),
    });
  }

  const toParsed = (ids: number[]): ParsedTrack[] =>
    ids.flatMap((id) => {
      const track = tracks.get(id);
      if (!track || !track.title) return [];
      return [{ title: track.title, artist: artists.get(track.artistId) ?? "" }];
    });

  // 並び順（index）で整列した曲 ID を、親（履歴・プレイリスト）ごとにまとめる。
  function entriesByParent(rows: { parent: number; track: number; index: number }[]) {
    const map = new Map<number, number[]>();
    [...rows]
      .sort((a, b) => a.index - b.index)
      .forEach((e) => map.set(e.parent, [...(map.get(e.parent) ?? []), e.track]));
    return map;
  }

  const historyEntries = entriesByParent(
    reader.rows(TABLE_HISTORY_ENTRIES).map((row) => ({
      track: u32(row, 0),
      parent: u32(row, 4),
      index: u32(row, 8),
    }))
  );
  const histories = reader
    .rows(TABLE_HISTORY_PLAYLISTS)
    .map((row) => {
      const id = u32(row, 0);
      return {
        id,
        name: readString(row.view, row.offset + 4).trim(),
        tracks: toParsed(historyEntries.get(id) ?? []),
      };
    })
    .filter((h) => h.tracks.length > 0)
    .sort((a, b) => b.id - a.id);

  const playlistEntries = entriesByParent(
    reader.rows(TABLE_PLAYLIST_ENTRIES).map((row) => ({
      index: u32(row, 0),
      track: u32(row, 4),
      parent: u32(row, 8),
    }))
  );
  const nodes = reader.rows(TABLE_PLAYLIST_TREE).map((row) => ({
    parentId: u32(row, 0),
    sortOrder: u32(row, 8),
    id: u32(row, 12),
    isFolder: u32(row, 16) !== 0,
    name: readString(row.view, row.offset + 20).trim(),
  }));
  const playlists: RekordboxPlaylist[] = [];
  const visit = (parentId: number, path: string[]) => {
    nodes
      .filter((n) => n.parentId === parentId && n.id !== parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((node) => {
        if (node.isFolder) {
          visit(node.id, [...path, node.name]);
          return;
        }
        const tracks = toParsed(playlistEntries.get(node.id) ?? []);
        if (tracks.length > 0) playlists.push({ id: node.id, name: node.name, path, tracks });
      });
  };
  visit(0, []);

  return { histories, playlists };
}

export function readRekordboxExport(buffer: ArrayBuffer): RekordboxLibrary {
  try {
    return readLibrary(new Reader(buffer));
  } catch (e) {
    if (e instanceof RekordboxExportError) throw e;
    throw new RekordboxExportError("broken export.pdb");
  }
}
