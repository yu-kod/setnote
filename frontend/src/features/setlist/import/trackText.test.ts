import { describe, it, expect } from "vitest";
import { decodeTextFile, parseTrackText } from "./trackText";

describe("parseTrackText — 自由形式のテキスト", () => {
  it("1行1曲で「曲名 — 作者名」を読み取る", () => {
    expect(parseTrackText("ロキ — みきとP\n千本桜 — 黒うさP")).toEqual([
      { title: "ロキ", artist: "みきとP" },
      { title: "千本桜", artist: "黒うさP" },
    ]);
  });

  it("行頭の番号や箇条書きの記号を取り除く", () => {
    const text = [
      "1. ロキ - みきとP",
      "02) 千本桜 / 黒うさP",
      "#3 シャルル - バルーン",
      "- 砂の惑星 - ハチ",
      "・ヴァンパイア / DECO*27",
      "• KING - Kanaria",
      "4　アイデンティティ - Kanaria",
    ].join("\n");
    expect(parseTrackText(text)).toEqual([
      { title: "ロキ", artist: "みきとP" },
      { title: "千本桜", artist: "黒うさP" },
      { title: "シャルル", artist: "バルーン" },
      { title: "砂の惑星", artist: "ハチ" },
      { title: "ヴァンパイア", artist: "DECO*27" },
      { title: "KING", artist: "Kanaria" },
      { title: "アイデンティティ", artist: "Kanaria" },
    ]);
  });

  it("空行は読み飛ばし、区切りがない行は曲名だけにする", () => {
    expect(parseTrackText("\n  \n-\n1.\nTell Your World\n\n")).toEqual([
      { title: "Tell Your World", artist: "" },
    ]);
  });

  it("曲名にハイフンを含むときは最後の区切りで分ける", () => {
    expect(parseTrackText("Tell Your World - Remix - livetune")).toEqual([
      { title: "Tell Your World - Remix", artist: "livetune" },
    ]);
  });

  it("区切りの優先順位はタブ > — > – > / > -", () => {
    expect(parseTrackText("A - B\tC")).toEqual([{ title: "A - B", artist: "C" }]);
    expect(parseTrackText("A / B — C")).toEqual([{ title: "A / B", artist: "C" }]);
    expect(parseTrackText("A - B – C")).toEqual([{ title: "A - B", artist: "C" }]);
    expect(parseTrackText("A - B / C")).toEqual([{ title: "A - B", artist: "C" }]);
  });

  it("setnote の「曲順をテキストでコピー」の結合行（ + ）も1曲として読む", () => {
    expect(parseTrackText("1. ロキ — みきとP\n + 千本桜 — 黒うさP")).toEqual([
      { title: "ロキ", artist: "みきとP" },
      { title: "千本桜", artist: "黒うさP" },
    ]);
  });

  it("番号だけの数字の曲名は番号として消さない", () => {
    expect(parseTrackText("1. 1925 - T-POCKET")).toEqual([{ title: "1925", artist: "T-POCKET" }]);
    expect(parseTrackText("1925 - T-POCKET")).toEqual([{ title: "1925", artist: "T-POCKET" }]);
  });
});

describe("parseTrackText — rekordbox のプレイリスト書き出し（タブ区切り）", () => {
  it("英語の見出しから曲名と作者名の列を探して読む", () => {
    const text = [
      "#\tArtwork\tTrack Title\tArtist\tAlbum\tBPM",
      "1\t\tロキ\tみきとP\tAlbum\t160.00",
      "2\t\t千本桜\t黒うさP\t\t154.00",
    ].join("\r\n");
    expect(parseTrackText(text)).toEqual([
      { title: "ロキ", artist: "みきとP" },
      { title: "千本桜", artist: "黒うさP" },
    ]);
  });

  it("日本語の見出しにも対応し、曲名が空の行は飛ばす", () => {
    const text = [
      "#\tトラックタイトル\tアーティスト",
      "1\tロキ\tみきとP",
      "2\t\t",
      "3\tシャルル",
      "4",
    ].join("\n");
    expect(parseTrackText(text)).toEqual([
      { title: "ロキ", artist: "みきとP" },
      { title: "シャルル", artist: "" },
    ]);
  });

  it("作者名の列がなければ曲名だけを読む", () => {
    expect(parseTrackText("#\tTitle\n1\tロキ")).toEqual([{ title: "ロキ", artist: "" }]);
  });
});

describe("decodeTextFile", () => {
  const encodeUtf16le = (s: string, bom = true) => {
    const bytes = new Uint8Array((bom ? 2 : 0) + s.length * 2);
    let o = 0;
    if (bom) {
      bytes[0] = 0xff;
      bytes[1] = 0xfe;
      o = 2;
    }
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      bytes[o + i * 2] = c & 0xff;
      bytes[o + i * 2 + 1] = c >> 8;
    }
    return bytes;
  };

  it("BOM 付き UTF-16LE（rekordbox の書き出し）を読む", () => {
    expect(decodeTextFile(encodeUtf16le("ロキ\tみきとP"))).toBe("ロキ\tみきとP");
  });

  it("BOM 付き UTF-16BE を読む", () => {
    const le = encodeUtf16le("ロキ");
    const be = new Uint8Array(le.length);
    for (let i = 0; i < le.length; i += 2) {
      be[i] = le[i + 1]!;
      be[i + 1] = le[i]!;
    }
    expect(decodeTextFile(be)).toBe("ロキ");
  });

  it("BOM 付き・なしの UTF-8 を読む", () => {
    const utf8 = new TextEncoder().encode("ロキ");
    expect(decodeTextFile(utf8)).toBe("ロキ");
    expect(decodeTextFile(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]))).toBe("ロキ");
  });

  it("BOM のない UTF-16LE も NUL の並びから見分ける", () => {
    expect(decodeTextFile(encodeUtf16le("#\tTitle", false))).toBe("#\tTitle");
  });

  it("UTF-8 として壊れているときは Shift_JIS として読む", () => {
    // 「ロキ」の Shift_JIS
    expect(decodeTextFile(new Uint8Array([0x83, 0x8d, 0x83, 0x4c]))).toBe("ロキ");
  });
});
