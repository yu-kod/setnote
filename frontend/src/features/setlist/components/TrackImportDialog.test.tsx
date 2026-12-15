import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithProviders, screen, userEvent, waitFor, within } from "../../../test-utils";
import { TrackImportDialog } from "./TrackImportDialog";
import { parseImageTracks } from "../api";
import { toast } from "sonner";
import {
  buildPdb,
  TABLE,
  trackRow,
  artistRow,
  playlistTreeRow,
  playlistEntryRow,
  historyPlaylistRow,
  historyEntryRow,
} from "@/test-utils/rekordboxPdb";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, parseImageTracks: vi.fn() };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const mockParseImageTracks = vi.mocked(parseImageTracks);
const mockOnImport = vi.fn();

beforeEach(() => {
  mockParseImageTracks.mockReset();
  mockOnImport.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

const row = (bytes: Uint8Array) => ({ bytes });

function exportPdb({ withHistory = true }: { withHistory?: boolean } = {}): File {
  const buffer = buildPdb([
    {
      type: TABLE.tracks,
      pages: [
        {
          rows: [
            row(trackRow({ id: 1, artistId: 10, title: "ロキ" })),
            row(trackRow({ id: 2, artistId: 11, title: "千本桜" })),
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
            row(artistRow({ id: 11, name: "黒うさP" })),
          ],
        },
      ],
    },
    {
      type: TABLE.historyPlaylists,
      pages: [
        { rows: withHistory ? [row(historyPlaylistRow({ id: 1, name: "HISTORY 001" }))] : [] },
      ],
    },
    {
      type: TABLE.historyEntries,
      pages: [
        {
          rows: [
            row(historyEntryRow({ trackId: 1, playlistId: 1, index: 1 })),
            row(historyEntryRow({ trackId: 2, playlistId: 1, index: 2 })),
          ],
        },
      ],
    },
    {
      type: TABLE.playlistTree,
      pages: [
        {
          rows: [
            row(playlistTreeRow({ id: 5, parentId: 0, name: "イベント", folder: true })),
            row(playlistTreeRow({ id: 6, parentId: 5, name: "12月のボカロDJ" })),
          ],
        },
      ],
    },
    {
      type: TABLE.playlistEntries,
      pages: [{ rows: [row(playlistEntryRow({ index: 1, trackId: 2, playlistId: 6 }))] }],
    },
  ]);
  return new File([buffer], "export.pdb");
}

function utf16File(text: string, name: string): File {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    bytes[2 + i * 2] = text.charCodeAt(i) & 0xff;
    bytes[3 + i * 2] = text.charCodeAt(i) >> 8;
  }
  return new File([bytes], name, { type: "text/plain" });
}

function imageFile(name = "playlist.png", type = "image/png", size = 100): File {
  return new File([new Uint8Array(size)], name, { type });
}

async function openDialog() {
  const user = userEvent.setup();
  renderWithProviders(<TrackImportDialog onImport={mockOnImport} />);
  await user.click(screen.getByRole("button", { name: "まとめて取り込む" }));
  return user;
}

describe("TrackImportDialog — 取り込み方式", () => {
  it("テキスト・演奏履歴・プレイリスト・画像から選べ、最初はテキストが選ばれている", async () => {
    await openDialog();

    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "テキスト",
      "演奏履歴",
      "プレイリスト",
      "画像",
    ]);
    expect(screen.getByRole("tab", { name: "テキスト" })).toHaveAttribute("aria-selected", "true");
  });

  it("閉じると入力内容と選んだ方式をリセットする", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "画像" }));
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    await user.click(screen.getByRole("button", { name: "まとめて取り込む" }));

    expect(screen.getByRole("tab", { name: "テキスト" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("TrackImportDialog — テキスト", () => {
  it("貼り付けた曲リストを確認してから追加する", async () => {
    const user = await openDialog();

    await user.type(
      screen.getByLabelText("曲リスト"),
      "1. ロキ - みきとP{enter}2. 千本桜 - 黒うさP"
    );
    await user.click(screen.getByRole("button", { name: "読み取る" }));

    const preview = screen.getByRole("list", { name: "取り込む曲" });
    expect(
      within(preview)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(["1ロキみきとP", "2千本桜黒うさP"]);

    await user.click(screen.getByRole("button", { name: "2曲を追加" }));

    expect(mockOnImport).toHaveBeenCalledWith([
      { title: "ロキ", artist: "みきとP" },
      { title: "千本桜", artist: "黒うさP" },
    ]);
    expect(toast.success).toHaveBeenCalledWith("2曲を追加しました");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("確認画面から戻ると貼り付けた内容が残っている", async () => {
    const user = await openDialog();

    await user.type(screen.getByLabelText("曲リスト"), "ロキ - みきとP");
    await user.click(screen.getByRole("button", { name: "読み取る" }));
    await user.click(screen.getByRole("button", { name: "戻る" }));

    expect(screen.getByLabelText("曲リスト")).toHaveValue("ロキ - みきとP");
    expect(mockOnImport).not.toHaveBeenCalled();
  });

  it("空のときは読み取れない", async () => {
    const user = await openDialog();
    await user.type(screen.getByLabelText("曲リスト"), "   ");

    expect(screen.getByRole("button", { name: "読み取る" })).toBeDisabled();
  });
});

describe("TrackImportDialog — rekordbox", () => {
  it("export.pdb の演奏履歴を選んで取り込む", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "演奏履歴" }));

    await user.upload(screen.getByLabelText("rekordbox のファイル"), exportPdb());
    await user.click(await screen.findByRole("button", { name: /HISTORY 001/ }));

    expect(screen.getByText("HISTORY 001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "2曲を追加" }));

    expect(mockOnImport).toHaveBeenCalledWith([
      { title: "ロキ", artist: "みきとP" },
      { title: "千本桜", artist: "黒うさP" },
    ]);
  });

  it("読み込んだファイルはプレイリストの一覧でもそのまま使える", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "演奏履歴" }));
    await user.upload(screen.getByLabelText("rekordbox のファイル"), exportPdb());
    await screen.findByRole("button", { name: /HISTORY 001/ });

    await user.click(screen.getByRole("tab", { name: "プレイリスト" }));
    const playlist = screen.getByRole("button", { name: /12月のボカロDJ/ });
    expect(playlist).toHaveTextContent("イベント /");
    expect(playlist).toHaveTextContent("1曲");

    await user.click(playlist);
    await user.click(screen.getByRole("button", { name: "1曲を追加" }));
    expect(mockOnImport).toHaveBeenCalledWith([{ title: "千本桜", artist: "黒うさP" }]);
  });

  it("別のファイルを選び直せる", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "プレイリスト" }));
    await user.upload(screen.getByLabelText("rekordbox のファイル"), exportPdb());
    await screen.findByRole("button", { name: /12月のボカロDJ/ });

    await user.click(screen.getByRole("button", { name: "別のファイルを選ぶ" }));

    expect(screen.getByLabelText("rekordbox のファイル")).toBeInTheDocument();
  });

  it("演奏履歴がないときはそう伝える", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "演奏履歴" }));
    await user.upload(
      screen.getByLabelText("rekordbox のファイル"),
      exportPdb({ withHistory: false })
    );

    expect(await screen.findByText("このファイルには演奏履歴がありません")).toBeInTheDocument();
  });

  it("プレイリストがないときはそう伝える", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "プレイリスト" }));
    const empty = new File(
      [buildPdb([{ type: TABLE.tracks, pages: [{ rows: [] }] }])],
      "export.pdb"
    );
    await user.upload(screen.getByLabelText("rekordbox のファイル"), empty);

    expect(await screen.findByText("このファイルにはプレイリストがありません")).toBeInTheDocument();
  });

  it("PC の rekordbox で書き出した .txt はそのまま確認画面に進む", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "プレイリスト" }));

    const txt = utf16File("#\tTrack Title\tArtist\r\n1\tロキ\tみきとP\r\n", "set.txt");
    await user.upload(screen.getByLabelText("rekordbox のファイル"), txt);

    expect(await screen.findByText("set.txt")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "1曲を追加" }));
    expect(mockOnImport).toHaveBeenCalledWith([{ title: "ロキ", artist: "みきとP" }]);
  });

  it("読めないファイルはエラーを出す", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "演奏履歴" }));

    await user.upload(
      screen.getByLabelText("rekordbox のファイル"),
      new File([new Uint8Array(8)], "x.bin")
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "読み取れませんでした。export.pdb か rekordbox で書き出した .txt を選んでください"
      );
    });
  });

  it("曲が1曲もない .txt はエラーを出す", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "プレイリスト" }));

    await user.upload(
      screen.getByLabelText("rekordbox のファイル"),
      utf16File("#\tTrack Title\r\n", "empty.txt")
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("曲が見つかりませんでした");
    });
  });

  it("ファイルが選ばれなければ何もしない", async () => {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "演奏履歴" }));
    fireEvent.change(screen.getByLabelText("rekordbox のファイル"), { target: { files: [] } });

    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("TrackImportDialog — 画像", () => {
  async function openImageTab() {
    const user = await openDialog();
    await user.click(screen.getByRole("tab", { name: "画像" }));
    return user;
  }

  it("スクリーンショットを読み取り、確認してから追加する", async () => {
    mockParseImageTracks.mockResolvedValue([
      { title: "Who?", artist: "Azari" },
      { title: "ブレインロット", artist: "東京真中" },
    ]);
    const user = await openImageTab();

    await user.upload(screen.getByLabelText("プレイリスト画像"), imageFile());
    await user.click(await screen.findByRole("button", { name: "2曲を追加" }));

    expect(mockParseImageTracks).toHaveBeenCalledWith(expect.any(String), "image/png");
    expect(mockOnImport).toHaveBeenCalledWith([
      { title: "Who?", artist: "Azari" },
      { title: "ブレインロット", artist: "東京真中" },
    ]);
  });

  it("解析に失敗したらエラーを出す", async () => {
    mockParseImageTracks.mockRejectedValue(new Error("API error"));
    const user = await openImageTab();

    await user.upload(screen.getByLabelText("プレイリスト画像"), imageFile());

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("画像の解析に失敗しました");
    });
  });

  it("1曲も読み取れなければエラーを出す", async () => {
    mockParseImageTracks.mockResolvedValue([]);
    const user = await openImageTab();

    await user.upload(screen.getByLabelText("プレイリスト画像"), imageFile());

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("トラックを読み取れませんでした");
    });
  });

  it("対応していない形式ははじく", async () => {
    await openImageTab();
    fireEvent.change(screen.getByLabelText("プレイリスト画像"), {
      target: { files: [imageFile("doc.pdf", "application/pdf")] },
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("PNG, JPEG, WebP, GIF のみ対応しています");
    });
    expect(mockParseImageTracks).not.toHaveBeenCalled();
  });

  it("5MB を超える画像ははじく", async () => {
    const user = await openImageTab();
    await user.upload(
      screen.getByLabelText("プレイリスト画像"),
      imageFile("big.png", "image/png", 6 * 1024 * 1024)
    );

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("画像は5MB以下にしてください");
    });
    expect(mockParseImageTracks).not.toHaveBeenCalled();
  });

  it("解析中はそう表示する", async () => {
    mockParseImageTracks.mockReturnValue(new Promise(() => {}));
    const user = await openImageTab();

    await user.upload(screen.getByLabelText("プレイリスト画像"), imageFile());

    expect(await screen.findByText("解析中...")).toBeInTheDocument();
  });

  it("ファイルが選ばれなければ何もしない", async () => {
    await openImageTab();
    fireEvent.change(screen.getByLabelText("プレイリスト画像"), { target: { files: [] } });

    expect(mockParseImageTracks).not.toHaveBeenCalled();
  });
});
