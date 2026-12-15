import { describe, it, expect } from "vitest";
import { readRekordboxExport, RekordboxExportError } from "./rekordboxPdb";
import {
  buildPdb,
  TABLE,
  trackRow,
  artistRow,
  playlistTreeRow,
  playlistEntryRow,
  historyPlaylistRow,
  historyEntryRow,
  type PdbTable,
} from "@/test-utils/rekordboxPdb";

const row = (bytes: Uint8Array, present = true) => ({ bytes, present });

function library(extra: PdbTable[] = []): PdbTable[] {
  return [
    {
      type: TABLE.tracks,
      pages: [
        {
          rows: [
            row(trackRow({ id: 1, artistId: 10, title: "ロキ" })),
            row(trackRow({ id: 2, artistId: 11, title: "Tell Your World", kind: "ascii" })),
            row(trackRow({ id: 3, artistId: 0, title: "ID", kind: "short" })),
          ],
        },
      ],
    },
    {
      type: TABLE.artists,
      pages: [
        {
          rows: [
            row(artistRow({ id: 10, name: "みきとP" })),
            row(artistRow({ id: 11, name: "livetune", far: true, kind: "short" })),
          ],
        },
      ],
    },
    ...extra,
  ];
}

describe("readRekordboxExport — 演奏履歴", () => {
  it("履歴ごとに演奏順で曲名と作者名を返す（新しい履歴が先、空の履歴は除く）", () => {
    const pdb = buildPdb(
      library([
        {
          type: TABLE.historyPlaylists,
          pages: [
            {
              rows: [
                row(historyPlaylistRow({ id: 1, name: "HISTORY 001" })),
                row(historyPlaylistRow({ id: 2, name: "HISTORY 002" })),
                row(historyPlaylistRow({ id: 3, name: "HISTORY 003" })),
              ],
            },
          ],
        },
        {
          type: TABLE.historyEntries,
          pages: [
            {
              rows: [
                row(historyEntryRow({ trackId: 2, playlistId: 2, index: 2 })),
                row(historyEntryRow({ trackId: 1, playlistId: 2, index: 1 })),
                row(historyEntryRow({ trackId: 3, playlistId: 1, index: 1 })),
              ],
            },
          ],
        },
      ])
    );

    expect(readRekordboxExport(pdb).histories).toEqual([
      {
        id: 2,
        name: "HISTORY 002",
        tracks: [
          { title: "ロキ", artist: "みきとP" },
          { title: "Tell Your World", artist: "livetune" },
        ],
      },
      { id: 1, name: "HISTORY 001", tracks: [{ title: "ID", artist: "" }] },
    ]);
  });
});

describe("readRekordboxExport — プレイリスト", () => {
  it("フォルダと空のプレイリストを除き、フォルダ名つきで並び順どおりに返す", () => {
    const pdb = buildPdb(
      library([
        {
          type: TABLE.playlistTree,
          pages: [
            {
              rows: [
                row(
                  playlistTreeRow({
                    id: 5,
                    parentId: 0,
                    name: "イベント",
                    folder: true,
                    sortOrder: 1,
                  })
                ),
                row(playlistTreeRow({ id: 7, parentId: 5, name: "12月のボカロDJ", sortOrder: 0 })),
                row(playlistTreeRow({ id: 6, parentId: 0, name: "お気に入り", sortOrder: 0 })),
                row(playlistTreeRow({ id: 8, parentId: 0, name: "空", sortOrder: 2 })),
              ],
            },
          ],
        },
        {
          type: TABLE.playlistEntries,
          pages: [
            {
              rows: [
                row(playlistEntryRow({ index: 2, trackId: 1, playlistId: 7 })),
                row(playlistEntryRow({ index: 1, trackId: 2, playlistId: 7 })),
                row(playlistEntryRow({ index: 1, trackId: 3, playlistId: 6 })),
              ],
            },
          ],
        },
      ])
    );

    expect(readRekordboxExport(pdb).playlists).toEqual([
      { id: 6, name: "お気に入り", path: [], tracks: [{ title: "ID", artist: "" }] },
      {
        id: 7,
        name: "12月のボカロDJ",
        path: ["イベント"],
        tracks: [
          { title: "Tell Your World", artist: "livetune" },
          { title: "ロキ", artist: "みきとP" },
        ],
      },
    ]);
  });
});

describe("readRekordboxExport — ページの読み方", () => {
  it("索引ページを飛ばし、複数ページをたどり、削除済みの行は読まない", () => {
    const manyTracks = Array.from({ length: 20 }, (_, i) =>
      row(trackRow({ id: 100 + i, artistId: 0, title: `曲${i}` }), i !== 3)
    );
    const pdb = buildPdb([
      {
        type: TABLE.tracks,
        pages: [
          { rows: [], index: true },
          { rows: manyTracks.slice(0, 18) },
          { rows: manyTracks.slice(18) },
        ],
      },
      { type: TABLE.artists, pages: [{ rows: [] }] },
      {
        type: TABLE.playlistTree,
        pages: [{ rows: [row(playlistTreeRow({ id: 1, parentId: 0, name: "全部" }))] }],
      },
      {
        type: TABLE.playlistEntries,
        pages: [
          {
            rows: Array.from({ length: 20 }, (_, i) =>
              row(playlistEntryRow({ index: i + 1, trackId: 100 + i, playlistId: 1 }))
            ),
          },
        ],
      },
    ]);

    const titles = readRekordboxExport(pdb).playlists[0]!.tracks.map((t) => t.title);
    expect(titles).toHaveLength(19);
    expect(titles).not.toContain("曲3");
    expect(titles[titles.length - 1]).toBe("曲19");
  });

  it("自分自身を親にした壊れたフォルダでも止まる", () => {
    const pdb = buildPdb(
      library([
        {
          type: TABLE.playlistTree,
          pages: [
            { rows: [row(playlistTreeRow({ id: 0, parentId: 0, name: "root", folder: true }))] },
          ],
        },
      ])
    );
    expect(readRekordboxExport(pdb).playlists).toEqual([]);
  });

  it("テーブルがなければ空の一覧を返す", () => {
    expect(readRekordboxExport(buildPdb(library()))).toEqual({ histories: [], playlists: [] });
  });

  it("export.pdb ではないファイルはエラーにする", () => {
    expect(() => readRekordboxExport(new ArrayBuffer(10))).toThrow(RekordboxExportError);
    expect(() => readRekordboxExport(new TextEncoder().encode("x".repeat(5000)).buffer)).toThrow(
      RekordboxExportError
    );
  });

  it("名前が空の作者は空文字にする", () => {
    const pdb = buildPdb([
      {
        type: TABLE.tracks,
        pages: [{ rows: [row(trackRow({ id: 1, artistId: 9, title: "ロキ" }))] }],
      },
      {
        type: TABLE.artists,
        pages: [{ rows: [row(artistRow({ id: 9, name: "", kind: "short" }))] }],
      },
      {
        type: TABLE.historyPlaylists,
        pages: [{ rows: [row(historyPlaylistRow({ id: 1, name: "HISTORY 001" }))] }],
      },
      {
        type: TABLE.historyEntries,
        pages: [{ rows: [row(historyEntryRow({ trackId: 1, playlistId: 1, index: 1 }))] }],
      },
    ]);
    expect(readRekordboxExport(pdb).histories[0]!.tracks).toEqual([{ title: "ロキ", artist: "" }]);
  });

  it("ページの参照が輪になっていても止まる", () => {
    const pdb = buildPdb(library());
    const view = new DataView(pdb);
    // tracks の1ページ目の次を自分自身にし、最終ページには届かないようにする
    view.setUint32(4096 + 0x0c, 1, true);
    view.setUint32(0x1c + 12, 99, true);
    expect(() => readRekordboxExport(pdb)).not.toThrow();
  });

  it("行の中身がファイルの外を指していたらエラーにする", () => {
    const pdb = buildPdb(library());
    new DataView(pdb).setUint16(4096 + 0x28 + 0x5e + 17 * 2, 0xffff, true);
    expect(() => readRekordboxExport(pdb)).toThrow(RekordboxExportError);
  });

  it("壊れたページ参照はエラーにする", () => {
    const pdb = buildPdb(library());
    new DataView(pdb).setUint32(0x1c + 8, 999, true);
    expect(() => readRekordboxExport(pdb)).toThrow(RekordboxExportError);
  });
});
