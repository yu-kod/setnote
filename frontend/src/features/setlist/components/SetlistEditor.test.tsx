import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, within, userEvent, waitFor } from "../../../test-utils";
import { SetlistEditor } from "./SetlistEditor";
import {
  fetchSetlist,
  updateSetlist,
  publishSetlist,
  unpublishSetlist,
  deleteSetlist,
  fetchTrackSuggestions,
  parseImageTracks,
  searchVocadbSongs,
} from "../api";
import { toast } from "sonner";
import type { Setlist, Track } from "../types";

const { mockNavigate } = vi.hoisted(() => ({ mockNavigate: vi.fn() }));
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock("../api", () => ({
  fetchSetlist: vi.fn(),
  updateSetlist: vi.fn(),
  publishSetlist: vi.fn(),
  unpublishSetlist: vi.fn(),
  deleteSetlist: vi.fn(),
  fetchTrackSuggestions: vi.fn(),
  parseImageTracks: vi.fn(),
  searchVocadbSongs: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const mockFetchSetlist = vi.mocked(fetchSetlist);
const mockUpdateSetlist = vi.mocked(updateSetlist);
const mockPublishSetlist = vi.mocked(publishSetlist);
const mockUnpublishSetlist = vi.mocked(unpublishSetlist);
const mockDeleteSetlist = vi.mocked(deleteSetlist);
const mockFetchTrackSuggestions = vi.mocked(fetchTrackSuggestions);
const mockParseImageTracks = vi.mocked(parseImageTracks);
const mockSearchVocadbSongs = vi.mocked(searchVocadbSongs);

function buildSetlist(overrides: Partial<Setlist> = {}): Setlist {
  return {
    id: "s1",
    userId: "u1",
    name: "My Set",
    artistName: null,
    eventName: null,
    eventLink: null,
    eventDate: null,
    tracks: [],
    status: "draft",
    createdAt: "2026-07-01T00:00:00Z",
    updatedAt: "2026-07-01T00:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  mockFetchSetlist.mockReset();
  mockUpdateSetlist.mockReset();
  mockPublishSetlist.mockReset();
  mockUnpublishSetlist.mockReset();
  mockDeleteSetlist.mockReset();
  mockFetchTrackSuggestions.mockReset();
  mockFetchTrackSuggestions.mockResolvedValue([]);
  mockParseImageTracks.mockReset();
  mockSearchVocadbSongs.mockReset();
  mockNavigate.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

describe("SetlistEditor", () => {
  it("shows a loading skeleton while fetching", () => {
    mockFetchSetlist.mockReturnValue(new Promise(() => {}));
    renderWithProviders(<SetlistEditor id="s1" />);

    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
  });

  it("populates the form with the fetched setlist", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({
        name: "Summer Set",
        eventName: "Summer Fes",
        eventLink: null,
        eventDate: null,
      })
    );
    renderWithProviders(<SetlistEditor id="s1" />);

    await waitFor(() => {
      expect(screen.getByLabelText("セットリスト名")).toHaveValue("Summer Set");
    });
    expect(screen.getByLabelText("イベント名")).toHaveValue("Summer Fes");
    expect(screen.getByLabelText("イベントリンク")).toHaveValue("");
    expect(screen.getByLabelText("開催日")).toHaveValue("");
  });

  it("renders a not-found page when the setlist does not exist", async () => {
    mockFetchSetlist.mockResolvedValue(null);
    renderWithProviders(<SetlistEditor id="missing" />);

    await waitFor(() => {
      expect(screen.getByText("お探しのページが見つかりませんでした")).toBeInTheDocument();
    });
  });

  it("renders a not-found page when fetching fails", async () => {
    mockFetchSetlist.mockRejectedValue(new Error("boom"));
    renderWithProviders(<SetlistEditor id="s1" />);

    await waitFor(() => {
      expect(screen.getByText("お探しのページが見つかりませんでした")).toBeInTheDocument();
    });
  });

  it("shows a back link to the dashboard", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist());
    renderWithProviders(<SetlistEditor id="s1" />);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /ダッシュボード/ })).toHaveAttribute(
        "href",
        "/dashboard"
      );
    });
  });

  it("disables the save button when the name is empty", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    const nameInput = await screen.findByLabelText("セットリスト名");
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

    await user.clear(nameInput);

    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  });

  it("saves edited fields and shows a success toast", async () => {
    const keepTrack = {
      id: "tk1",
      title: "keep me",
      artist: "",
      songLink: "",
      source: "",
      customFields: [],
      groupId: null,
    };
    const original = buildSetlist({ name: "Old", tracks: [keepTrack] });
    mockFetchSetlist.mockResolvedValue(original);
    let resolveUpdate: (v: Setlist) => void = () => {};
    mockUpdateSetlist.mockReturnValue(
      new Promise<Setlist>((res) => {
        resolveUpdate = res;
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    const nameInput = await screen.findByLabelText("セットリスト名");
    await user.clear(nameInput);
    await user.type(nameInput, "New Name");
    await user.type(screen.getByLabelText("名義（DJ / アーティスト名）"), "DJ Me");
    await user.type(screen.getByLabelText("イベント名"), "Club Night");
    await user.type(screen.getByLabelText("イベントリンク"), "https://example.com");
    await user.type(screen.getByLabelText("開催日"), "2026-08-01");

    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(screen.getByRole("button", { name: "保存中..." })).toBeInTheDocument();
    expect(mockUpdateSetlist).toHaveBeenCalledWith("s1", {
      name: "New Name",
      artistName: "DJ Me",
      eventName: "Club Night",
      eventLink: "https://example.com",
      eventDate: "2026-08-01",
      tracks: [keepTrack],
    });

    resolveUpdate(buildSetlist({ name: "New Name" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("保存しました");
    });
  });

  it("shows an error toast when saving fails", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Keep" }));
    mockUpdateSetlist.mockRejectedValue(new Error("save failed"));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("保存に失敗しました");
    });
    expect(mockUpdateSetlist).toHaveBeenCalledWith("s1", {
      name: "Keep",
      artistName: null,
      eventName: null,
      eventLink: null,
      eventDate: null,
      tracks: [],
    });
  });

  it("adds a track and includes it when saving", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Set", tracks: [] }));
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.click(screen.getByRole("button", { name: "トラックを追加" }));
    await user.type(screen.getByLabelText("曲名"), "Opening Track");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockUpdateSetlist).toHaveBeenCalled();
    });
    const payload = mockUpdateSetlist.mock.calls[0][1];
    expect(payload.tracks).toHaveLength(1);
    expect(payload.tracks[0]).toMatchObject({ title: "Opening Track" });
  });

  it("edits and deletes tracks before saving", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({
        name: "Set",
        tracks: [
          {
            id: "a",
            title: "First",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: null,
          },
          {
            id: "b",
            title: "Second",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: null,
          },
        ],
      })
    );
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.type(screen.getAllByLabelText("アーティスト")[0], "DJ One");

    const deleteButtons = screen.getAllByRole("button", { name: "削除" });
    await user.click(deleteButtons[1]);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "削除" }));

    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockUpdateSetlist).toHaveBeenCalled();
    });
    const payload = mockUpdateSetlist.mock.calls[0][1];
    expect(payload.tracks).toHaveLength(1);
    expect(payload.tracks[0]).toMatchObject({ id: "a", title: "First", artist: "DJ One" });
  });

  it("shows the draft status and a publish button", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "draft" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    expect(screen.getByRole("button", { name: "公開する" })).toBeInTheDocument();
  });

  it("saves then publishes and shows a success toast", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "draft" }));
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    let resolvePublish: (v: Setlist) => void = () => {};
    mockPublishSetlist.mockReturnValue(
      new Promise<Setlist>((res) => {
        resolvePublish = res;
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "公開する" }));

    expect(screen.getByRole("button", { name: "公開中..." })).toBeInTheDocument();
    expect(mockUpdateSetlist).toHaveBeenCalled();
    expect(mockPublishSetlist).toHaveBeenCalledWith("s1");

    resolvePublish(buildSetlist({ status: "published" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("公開しました");
    });
    expect(screen.getByLabelText("公開URL")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "非公開にする" })).toBeInTheDocument();
  });

  it("shows an error toast when publishing fails", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "draft" }));
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    mockPublishSetlist.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "公開する" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("公開に失敗しました");
    });
  });

  it("shows the public URL and unpublish button when published", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    expect(screen.getByRole("button", { name: "非公開にする" })).toBeInTheDocument();
    const urlInput = screen.getByLabelText("公開URL") as HTMLInputElement;
    expect(urlInput.value).toContain("/s/s1");
  });

  it("unpublishes and shows a success toast", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    let resolveUnpublish: (v: Setlist) => void = () => {};
    mockUnpublishSetlist.mockReturnValue(
      new Promise<Setlist>((res) => {
        resolveUnpublish = res;
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "非公開にする" }));

    expect(screen.getByRole("button", { name: "処理中..." })).toBeInTheDocument();
    expect(mockUnpublishSetlist).toHaveBeenCalledWith("s1");

    resolveUnpublish(buildSetlist({ status: "unpublished" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("非公開にしました");
    });
    expect(screen.getByRole("button", { name: "公開する" })).toBeInTheDocument();
  });

  it("shows an error toast when unpublishing fails", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    mockUnpublishSetlist.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "非公開にする" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("非公開に失敗しました");
    });
  });

  it("copies the public URL to the clipboard", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "コピー" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/s/s1"));
    });
    expect(toast.success).toHaveBeenCalledWith("コピーしました");
  });

  it("deletes the setlist after confirming and navigates to the dashboard", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Doomed" }));
    mockDeleteSetlist.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "セットリストを削除" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "削除する" }));

    await waitFor(() => {
      expect(mockDeleteSetlist).toHaveBeenCalledWith("s1");
    });
    expect(toast.success).toHaveBeenCalledWith("削除しました");
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
  });

  it("keeps the setlist and shows an error toast when deletion fails", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Doomed" }));
    mockDeleteSetlist.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "セットリストを削除" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "削除する" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("削除に失敗しました");
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "セットリストを削除" })).toBeEnabled();
  });

  it("shows suggestions in the track card title input", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Set", tracks: [] }));
    mockFetchTrackSuggestions.mockResolvedValue([
      {
        id: "p1",
        title: "Past Song",
        artist: "DJ P",
        songLink: "",
        source: "",
        customFields: [],
        groupId: null,
      },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "トラックを追加" }));
    await user.type(screen.getByLabelText("曲名"), "Past");

    expect(await screen.findByRole("option", { name: /Past Song/ })).toBeInTheDocument();
  });

  it("still renders when the suggestion fetch fails", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Set" }));
    mockFetchTrackSuggestions.mockRejectedValue(new Error("boom"));
    renderWithProviders(<SetlistEditor id="s1" />);

    expect(await screen.findByLabelText("セットリスト名")).toBeInTheDocument();
  });

  it("renders the bulk import button", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist());
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    expect(screen.getByRole("button", { name: "まとめて取り込む" })).toBeInTheDocument();
  });

  it("adds tracks from image import", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ tracks: [] }));
    mockParseImageTracks.mockResolvedValue([
      { title: "Track A", artist: "Artist A" },
      { title: "Track B", artist: "Artist B" },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "まとめて取り込む" }));
    await user.click(screen.getByRole("tab", { name: "画像" }));
    const input = screen.getByLabelText("プレイリスト画像");
    const file = new File([new Uint8Array(10)], "test.png", { type: "image/png" });
    await user.upload(input, file);
    await user.click(await screen.findByRole("button", { name: /曲を追加$/ }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("2曲を追加しました");
    });
    expect(screen.getByDisplayValue("Track A")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Track B")).toBeInTheDocument();
  });

  it("inherits suggestion data when importing tracks that match", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ tracks: [] }));
    mockFetchTrackSuggestions.mockResolvedValue([
      {
        id: "p1",
        title: "Track A",
        artist: "Original Artist",
        songLink: "https://link",
        source: "Beatport",
        customFields: [{ id: "c1", label: "BPM", value: "128" }],
        groupId: null,
      },
    ]);
    mockParseImageTracks.mockResolvedValue([{ title: "Track A", artist: "Artist A" }]);
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "まとめて取り込む" }));
    await user.click(screen.getByRole("tab", { name: "画像" }));
    const input = screen.getByLabelText("プレイリスト画像");
    const file = new File([new Uint8Array(10)], "test.png", { type: "image/png" });
    await user.upload(input, file);
    await user.click(await screen.findByRole("button", { name: /曲を追加$/ }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("1曲を追加しました");
    });

    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockUpdateSetlist).toHaveBeenCalled();
    });
    const payload = mockUpdateSetlist.mock.calls[0][1];
    const track = payload.tracks[0] as Record<string, unknown>;
    expect(track).toMatchObject({
      songLink: "https://link",
      source: "Beatport",
    });
    expect(track.customFields).toEqual([{ id: "c1", label: "BPM", value: "128" }]);
  });

  it("shows an error toast when saving with empty-title tracks", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Set", tracks: [] }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "トラックを追加" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(toast.error).toHaveBeenCalledWith("曲名が入力されていないトラックがあります");
    expect(mockUpdateSetlist).not.toHaveBeenCalled();
  });

  it("shows an error toast when publishing with empty-title tracks", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Set", status: "draft", tracks: [] }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "トラックを追加" }));
    await user.click(screen.getByRole("button", { name: "公開する" }));

    expect(toast.error).toHaveBeenCalledWith("曲名が入力されていないトラックがあります");
    expect(mockUpdateSetlist).not.toHaveBeenCalled();
    expect(mockPublishSetlist).not.toHaveBeenCalled();
  });

  // シェア画像の生成機能は封印中（スクリーンショットで代替する方針）。
  // 導線だけを閉じ、生成の実装は残してある。
  it("does not show the share image link", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    expect(screen.queryByRole("link", { name: "シェア画像" })).not.toBeInTheDocument();
  });

  it("shows a link button between two ungrouped tracks", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({
        name: "Set",
        tracks: [
          {
            id: "a",
            title: "Track A",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: null,
          },
          {
            id: "b",
            title: "Track B",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: null,
          },
        ],
      })
    );
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    const linkBtn = screen.getByRole("button", { name: "結合" });
    expect(linkBtn).toBeInTheDocument();
    expect(linkBtn).toHaveTextContent("結合");
  });

  it("groups two tracks when the link button is clicked", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({
        name: "Set",
        tracks: [
          {
            id: "a",
            title: "Track A",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: null,
          },
          {
            id: "b",
            title: "Track B",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: null,
          },
        ],
      })
    );
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "結合" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockUpdateSetlist).toHaveBeenCalled();
    });
    const tracks = mockUpdateSetlist.mock.calls[0][1].tracks as Track[];
    expect(tracks[0].groupId).toBeTruthy();
    expect(tracks[0].groupId).toBe(tracks[1].groupId);
  });

  it("shows an unlink button between grouped tracks and ungroups on click", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({
        name: "Set",
        tracks: [
          {
            id: "a",
            title: "Track A",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: "g1",
          },
          {
            id: "b",
            title: "Track B",
            artist: "",
            songLink: "",
            source: "",
            customFields: [],
            groupId: "g1",
          },
        ],
      })
    );
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    const unlinkBtn = screen.getByRole("button", { name: "結合解除" });
    expect(unlinkBtn).toBeInTheDocument();
    expect(unlinkBtn).toHaveTextContent("結合解除");
    await user.click(unlinkBtn);
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(mockUpdateSetlist).toHaveBeenCalled();
    });
    const tracks = mockUpdateSetlist.mock.calls[0][1].tracks as Track[];
    expect(tracks[0].groupId).toBeNull();
    expect(tracks[1].groupId).toBeNull();
  });

  it("does not show the share image link when in draft", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "draft" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    expect(screen.queryByRole("link", { name: "シェア画像" })).not.toBeInTheDocument();
  });
});

describe("SetlistEditor — VocaDB検索", () => {
  it("adds a track with title, artist and song link from a VocaDB result", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ tracks: [] }));
    mockSearchVocadbSongs.mockResolvedValue({
      songs: [
        {
          id: 3939,
          title: "Tell Your World",
          artist: "kz feat. 初音ミク",
          songLink: "https://youtu.be/original000",
          vocadbUrl: "https://vocadb.net/S/3939",
          songType: "Original",
        },
      ],
      artist: null,
      artistCandidates: [],
    });
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "VocaDBから検索" }));
    await user.type(screen.getByRole("searchbox", { name: "曲名" }), "Tell Your World");
    await user.click(screen.getByRole("button", { name: "検索" }));
    await user.click(await screen.findByRole("button", { name: "追加" }));
    await user.click(screen.getByRole("button", { name: "閉じる" }));

    expect(screen.getByDisplayValue("Tell Your World")).toBeInTheDocument();
    expect(screen.getByDisplayValue("kz feat. 初音ミク")).toBeInTheDocument();
    expect(screen.getByDisplayValue("https://youtu.be/original000")).toBeInTheDocument();
  });
});

describe("SetlistEditor 曲順のテキストコピー", () => {
  const tracks = [
    {
      id: "t1",
      title: "Track One",
      artist: "Artist A",
      songLink: "",
      source: "",
      customFields: [],
      groupId: null,
    },
    {
      id: "t2",
      title: "Track Two",
      artist: "",
      songLink: "",
      source: "",
      customFields: [],
      groupId: null,
    },
  ];

  it("copies the numbered tracklist, without needing the setlist to be published", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({ name: "Friday Night Set", status: "draft", tracks })
    );
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "曲順をテキストでコピー" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "Friday Night Set\n\n1. Track One — Artist A\n2. Track Two"
      );
    });
    expect(toast.success).toHaveBeenCalledWith("曲順をコピーしました");
  });

  it("includes the public url once the setlist is published", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({ name: "Friday Night Set", status: "published", tracks })
    );
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.click(screen.getByRole("button", { name: "曲順をテキストでコピー" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/s/s1"));
    });
  });

  it("copies the edits made since the last save", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "Friday Night Set", tracks }));
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    await user.clear(screen.getByLabelText("セットリスト名"));
    await user.type(screen.getByLabelText("セットリスト名"), "Renamed Set");
    await user.click(screen.getByRole("button", { name: "曲順をテキストでコピー" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Renamed Set"));
    });
  });
});

describe("SetlistEditor 未保存インジケーター", () => {
  it("reads as saved right after loading", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    expect(await screen.findByText("保存済み")).toBeInTheDocument();
    expect(screen.queryByText("未保存の変更あり")).not.toBeInTheDocument();
  });

  it("switches to unsaved once the DJ edits something", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.type(screen.getByLabelText("イベント名"), "Club Night");

    expect(screen.getByText("未保存の変更あり")).toBeInTheDocument();
  });

  it("goes back to saved after a successful save", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.type(screen.getByLabelText("イベント名"), "Club Night");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByText("保存済み")).toBeInTheDocument();
    });
  });

  it("stays unsaved when saving fails", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    mockUpdateSetlist.mockRejectedValue(new Error("save failed"));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.type(screen.getByLabelText("イベント名"), "Club Night");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("保存に失敗しました");
    });
    expect(screen.getByText("未保存の変更あり")).toBeInTheDocument();
  });
});

describe("SetlistEditor 未保存の下書き", () => {
  const draftKey = "setnote_draft_s1";

  function storedDraft() {
    const raw = localStorage.getItem(draftKey);
    return raw ? (JSON.parse(raw) as { name: string }) : null;
  }

  it("keeps the edits in local storage while they are unsaved", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.type(screen.getByLabelText("イベント名"), "Club Night");

    await waitFor(() => {
      expect(storedDraft()).toMatchObject({ eventName: "Club Night" });
    });
  });

  it("drops the stored draft once the edits are saved", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    mockUpdateSetlist.mockResolvedValue(buildSetlist());
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    await user.type(screen.getByLabelText("イベント名"), "Club Night");
    await waitFor(() => {
      expect(storedDraft()).not.toBeNull();
    });

    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(storedDraft()).toBeNull();
    });
  });

  it("offers to restore a draft left over from a previous visit", async () => {
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        name: "Half finished",
        artistName: "",
        eventName: "Club Night",
        eventLink: "",
        eventDate: "",
        tracks: [],
      })
    );
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    expect(await screen.findByText("未保存の変更があります")).toBeInTheDocument();
    // 復元するまではサーバーの内容を表示したままにする。
    expect(screen.getByLabelText("セットリスト名")).toHaveValue("My Set");
  });

  it("puts the draft back into the form when the DJ restores it", async () => {
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        name: "Half finished",
        artistName: "",
        eventName: "Club Night",
        eventLink: "",
        eventDate: "",
        tracks: [],
      })
    );
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByText("未保存の変更があります");
    await user.click(screen.getByRole("button", { name: "復元する" }));

    expect(screen.getByLabelText("セットリスト名")).toHaveValue("Half finished");
    expect(screen.getByLabelText("イベント名")).toHaveValue("Club Night");
    expect(screen.queryByText("未保存の変更があります")).not.toBeInTheDocument();
  });

  it("throws the draft away when the DJ discards it", async () => {
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        name: "Half finished",
        artistName: "",
        eventName: "",
        eventLink: "",
        eventDate: "",
        tracks: [],
      })
    );
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByText("未保存の変更があります");
    await user.click(screen.getByRole("button", { name: "破棄する" }));

    expect(screen.getByLabelText("セットリスト名")).toHaveValue("My Set");
    expect(screen.queryByText("未保存の変更があります")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(storedDraft()).toBeNull();
    });
  });

  it("does not offer to restore when the draft matches what is saved", async () => {
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        name: "My Set",
        artistName: "",
        eventName: "",
        eventLink: "",
        eventDate: "",
        tracks: [],
      })
    );
    mockFetchSetlist.mockResolvedValue(buildSetlist({ name: "My Set" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    await screen.findByLabelText("セットリスト名");
    expect(screen.queryByText("未保存の変更があります")).not.toBeInTheDocument();
  });
});

describe("SetlistEditor 公開後の導線", () => {
  it("links to the public page and its list view once published", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    renderWithProviders(<SetlistEditor id="s1" />);

    expect(await screen.findByRole("link", { name: "公開ページを開く" })).toHaveAttribute(
      "href",
      "/s/s1"
    );
    expect(screen.getByRole("link", { name: "一覧表示を開く" })).toHaveAttribute(
      "href",
      "/s/s1?view=list"
    );
  });

  // 公開ページは保存済みの内容しか映さないため、食い違ったまま共有しないよう知らせる。
  it("warns that unsaved edits are not on the public page yet", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "published" }));
    const user = userEvent.setup();
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");
    const warning = "未保存の変更は公開ページに反映されていません";
    expect(screen.queryByText(warning)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("セットリスト名"), "!");

    expect(screen.getByText(warning)).toBeInTheDocument();
  });

  it("opens X with the set name, event and public url already filled in", async () => {
    mockFetchSetlist.mockResolvedValue(
      buildSetlist({
        status: "published",
        name: "B2B & Friends #1",
        eventName: "Summer Fes",
        eventDate: "2026-08-05",
      })
    );
    renderWithProviders(<SetlistEditor id="s1" />);

    const link = await screen.findByRole("link", { name: "Xに投稿" });
    const href = new URL(link.getAttribute("href")!);
    expect(href.hostname).toBe("x.com");
    expect(href.searchParams.get("text")).toBe(
      `B2B & Friends #1\nSummer Fes / 2026/8/5\n\n${window.location.origin}/s/s1`
    );
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("offers none of these before the setlist is published", async () => {
    mockFetchSetlist.mockResolvedValue(buildSetlist({ status: "draft" }));
    renderWithProviders(<SetlistEditor id="s1" />);
    await screen.findByLabelText("セットリスト名");

    for (const name of ["公開ページを開く", "一覧表示を開く", "Xに投稿"]) {
      expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    }
  });
});
