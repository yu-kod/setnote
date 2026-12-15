import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "../../../test-utils";
import { TrackEditDialog } from "./TrackEditDialog";
import { previewTrackRename, renameTrack, type TrackUsage } from "../api";

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return { ...actual, previewTrackRename: vi.fn(), renameTrack: vi.fn() };
});

const mockPreview = vi.mocked(previewTrackRename);
const mockRename = vi.mocked(renameTrack);
const onClose = vi.fn();
const onRenamed = vi.fn();

const wrong: TrackUsage = { title: "Tell Yuor World", artist: "kz", count: 1 };
const right: TrackUsage = { title: "Tell Your World", artist: "livetune", count: 5 };
const other: TrackUsage = { title: "メルト", artist: "ryo", count: 2 };
const allTracks = [right, other, wrong];

function renderDialog(target: TrackUsage = wrong, tracks: TrackUsage[] = allTracks) {
  return renderWithProviders(
    <TrackEditDialog target={target} tracks={tracks} onClose={onClose} onRenamed={onRenamed} />
  );
}

beforeEach(() => {
  mockPreview.mockReset();
  mockRename.mockReset();
  onClose.mockReset();
  onRenamed.mockReset();
  mockPreview.mockResolvedValue({
    setlists: [
      { id: "s1", name: "冬のイベント", status: "published" },
      { id: "s2", name: "練習用", status: "draft" },
    ],
  });
  mockRename.mockResolvedValue({
    updated: [
      { id: "s1", name: "冬のイベント", status: "published" },
      { id: "s2", name: "練習用", status: "draft" },
    ],
    conflicts: [],
  });
});

describe("TrackEditDialog — 表記を直す", () => {
  it("prefills the current title and artist", () => {
    renderDialog();

    expect(screen.getByLabelText("曲名")).toHaveValue("Tell Yuor World");
    expect(screen.getByLabelText("作者名")).toHaveValue("kz");
  });

  it("disables the next step until something changes and the title is not blank", async () => {
    const user = userEvent.setup();
    renderDialog();
    const next = screen.getByRole("button", { name: "確認へ" });

    expect(next).toBeDisabled();
    await user.clear(screen.getByLabelText("曲名"));
    await user.type(screen.getByLabelText("曲名"), "   ");
    expect(next).toBeDisabled();
    await user.clear(screen.getByLabelText("曲名"));
    await user.type(screen.getByLabelText("曲名"), "Tell Your World");
    expect(next).toBeEnabled();
  });

  it("allows fixing only the artist", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "(livetune)");

    expect(screen.getByRole("button", { name: "確認へ" })).toBeEnabled();
  });

  it("previews the affected setlists before writing anything", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.clear(screen.getByLabelText("曲名"));
    await user.type(screen.getByLabelText("曲名"), " Tell Your World ");
    await user.click(screen.getByRole("button", { name: "確認へ" }));

    expect(mockPreview).toHaveBeenCalledWith({
      fromTitle: "Tell Yuor World",
      toTitle: "Tell Your World",
      toArtist: "kz",
    });
    expect(await screen.findByText("2件のセットリストを書き換えます")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "書き換えるセットリスト" });
    expect(within(list).getByText("冬のイベント")).toBeInTheDocument();
    expect(within(list).getByText("公開中")).toBeInTheDocument();
    expect(within(list).getByText("練習用")).toBeInTheDocument();
    expect(screen.getByText(/公開中の1件は公開ページにもすぐ反映されます/)).toBeInTheDocument();
    expect(mockRename).not.toHaveBeenCalled();
  });

  it("does not warn about public pages when nothing affected is published", async () => {
    mockPreview.mockResolvedValue({ setlists: [{ id: "s2", name: "練習用", status: "draft" }] });
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "!");
    await user.click(screen.getByRole("button", { name: "確認へ" }));

    expect(await screen.findByText("1件のセットリストを書き換えます")).toBeInTheDocument();
    expect(screen.queryByText(/公開ページにもすぐ反映/)).not.toBeInTheDocument();
  });

  it("offers nothing to run when no setlist would change", async () => {
    mockPreview.mockResolvedValue({ setlists: [] });
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "!");
    await user.click(screen.getByRole("button", { name: "確認へ" }));

    expect(await screen.findByText("書き換えるセットリストはありません")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "書き換える" })).not.toBeInTheDocument();
  });

  it("writes after confirmation and reports how many setlists changed", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.clear(screen.getByLabelText("曲名"));
    await user.type(screen.getByLabelText("曲名"), "Tell Your World");
    await user.click(screen.getByRole("button", { name: "確認へ" }));
    await user.click(await screen.findByRole("button", { name: "書き換える" }));

    expect(mockRename).toHaveBeenCalledWith({
      fromTitle: "Tell Yuor World",
      toTitle: "Tell Your World",
      toArtist: "kz",
    });
    expect(onRenamed).toHaveBeenCalledWith("2件のセットリストを書き換えました");
  });

  it("tells the user to retry when some setlists were edited meanwhile", async () => {
    mockRename.mockResolvedValue({
      updated: [{ id: "s2", name: "練習用", status: "draft" }],
      conflicts: [{ id: "s1", name: "冬のイベント", status: "published" }],
    });
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "!");
    await user.click(screen.getByRole("button", { name: "確認へ" }));
    await user.click(await screen.findByRole("button", { name: "書き換える" }));

    expect(onRenamed).toHaveBeenCalledWith(
      "1件のセットリストを書き換えました。1件（冬のイベント）は直前に編集されていたため書き換えていません。もう一度お試しください"
    );
  });

  it("goes back to editing with the input kept", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "!");
    await user.click(screen.getByRole("button", { name: "確認へ" }));
    await user.click(await screen.findByRole("button", { name: "戻る" }));

    expect(screen.getByLabelText("作者名")).toHaveValue("kz!");
  });

  it("shows an error when the preview fails", async () => {
    mockPreview.mockRejectedValue(new Error("曲データの書き換えに失敗しました"));
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "!");
    await user.click(screen.getByRole("button", { name: "確認へ" }));

    expect(await screen.findByText("曲データの書き換えに失敗しました")).toBeInTheDocument();
  });

  it("shows an error and does not report success when writing fails", async () => {
    mockRename.mockRejectedValue("network down");
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText("作者名"), "!");
    await user.click(screen.getByRole("button", { name: "確認へ" }));
    await user.click(await screen.findByRole("button", { name: "書き換える" }));

    expect(await screen.findByText("エラーが発生しました")).toBeInTheDocument();
    expect(onRenamed).not.toHaveBeenCalled();
  });

  it("closes with the Escape key", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalled();
  });

  it("closes on cancel without touching anything", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(onClose).toHaveBeenCalled();
    expect(mockPreview).not.toHaveBeenCalled();
  });
});

describe("TrackEditDialog — 別の曲と統合", () => {
  it("lists the other tracks as merge partners", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));

    const partners = screen.getByRole("radiogroup", { name: "同じ曲" });
    expect(within(partners).getByRole("radio", { name: /Tell Your World/ })).toBeInTheDocument();
    expect(within(partners).getByRole("radio", { name: /メルト/ })).toBeInTheDocument();
    expect(within(partners).queryByRole("radio", { name: /Tell Yuor World/ })).toBeNull();
  });

  it("narrows the partners by a filter ignoring case and width", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));
    await user.type(screen.getByLabelText("曲を絞り込む"), "ＴＥＬＬ");

    const partners = screen.getByRole("radiogroup", { name: "同じ曲" });
    expect(within(partners).getByRole("radio", { name: /Tell Your World/ })).toBeInTheDocument();
    expect(within(partners).queryByRole("radio", { name: /メルト/ })).toBeNull();
  });

  it("matches the filter against the artist too", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));
    await user.type(screen.getByLabelText("曲を絞り込む"), "ryo");

    const partners = screen.getByRole("radiogroup", { name: "同じ曲" });
    expect(within(partners).getByRole("radio", { name: /メルト/ })).toBeInTheDocument();
    expect(within(partners).queryByRole("radio", { name: /Tell Your World/ })).toBeNull();
  });

  it("requires choosing a partner before going on", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));

    expect(screen.getByRole("button", { name: "確認へ" })).toBeDisabled();
  });

  it("defaults the correct one to the more used track and rewrites the other", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));
    await user.click(screen.getByRole("radio", { name: /Tell Your World/ }));

    const correct = screen.getByRole("radiogroup", { name: "正しいのはどちら？" });
    expect(within(correct).getByRole("radio", { name: /Tell Your World/ })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "確認へ" }));

    expect(mockPreview).toHaveBeenCalledWith({
      fromTitle: "Tell Yuor World",
      toTitle: "Tell Your World",
      toArtist: "livetune",
    });
  });

  it("lets the user pick the opened track as the correct one", async () => {
    const user = userEvent.setup();
    renderDialog(right);

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));
    await user.click(screen.getByRole("radio", { name: /Tell Yuor World/ }));
    const correct = screen.getByRole("radiogroup", { name: "正しいのはどちら？" });
    // 開いた曲の方が使用回数が多いので最初からそちらが正
    expect(within(correct).getByRole("radio", { name: /Tell Your World/ })).toBeChecked();
    await user.click(within(correct).getByRole("radio", { name: /Tell Yuor World/ }));
    await user.click(screen.getByRole("button", { name: "確認へ" }));

    expect(mockPreview).toHaveBeenCalledWith({
      fromTitle: "Tell Your World",
      toTitle: "Tell Yuor World",
      toArtist: "kz",
    });
  });

  it("returns to fixing mode from the tab", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));
    await user.click(screen.getByRole("tab", { name: "表記を直す" }));

    expect(screen.getByLabelText("曲名")).toHaveValue("Tell Yuor World");
  });

  it("shows a track without an artist by its title alone", async () => {
    const user = userEvent.setup();
    renderDialog(wrong, [wrong, { title: "No Artist Song", artist: "", count: 1 }]);

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));

    expect(screen.getByRole("radio", { name: /^No Artist Song/ })).toBeInTheDocument();
  });

  it("disables merging when there is no other track", () => {
    renderDialog(wrong, [wrong]);

    expect(screen.getByRole("tab", { name: "別の曲と統合" })).toBeDisabled();
  });

  it("says so when the filter matches nothing", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("tab", { name: "別の曲と統合" }));
    await user.type(screen.getByLabelText("曲を絞り込む"), "zzz");

    expect(screen.getByText("該当する曲がありません")).toBeInTheDocument();
  });
});
