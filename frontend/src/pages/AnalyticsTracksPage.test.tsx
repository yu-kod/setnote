import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent } from "../test-utils";
import AnalyticsTracksPage from "./AnalyticsTracksPage";
import { fetchTrackUsage, previewTrackRename, renameTrack } from "../features/analytics/api";

vi.mock("../features/analytics/api", () => ({
  fetchTrackUsage: vi.fn(),
  previewTrackRename: vi.fn(),
  renameTrack: vi.fn(),
}));

const mockFetchTrackUsage = vi.mocked(fetchTrackUsage);
const mockPreview = vi.mocked(previewTrackRename);
const mockRename = vi.mocked(renameTrack);

beforeEach(() => {
  mockFetchTrackUsage.mockReset();
  mockPreview.mockReset();
  mockRename.mockReset();
});

describe("AnalyticsTracksPage", () => {
  it("shows the full track-usage ranking after loading", async () => {
    mockFetchTrackUsage.mockResolvedValue([
      { title: "Song A", artist: "DJ X", count: 3 },
      { title: "Song B", artist: "", count: 1 },
    ]);

    renderWithProviders(<AnalyticsTracksPage />);

    expect(await screen.findByText("Song A")).toBeInTheDocument();
    expect(screen.getByText("DJ X")).toBeInTheDocument();
    expect(screen.getByText("Song B")).toBeInTheDocument();
    expect(screen.getByText("3回")).toBeInTheDocument();
    expect(screen.getByText("1回")).toBeInTheDocument();
  });

  it("links back to the analytics overview", async () => {
    mockFetchTrackUsage.mockResolvedValue([]);

    renderWithProviders(<AnalyticsTracksPage />);

    const back = await screen.findByRole("link", { name: /分析トップ/ });
    expect(back).toHaveAttribute("href", "/analytics");
  });

  it("shows an empty state when there is no usage data", async () => {
    mockFetchTrackUsage.mockResolvedValue([]);

    renderWithProviders(<AnalyticsTracksPage />);

    expect(await screen.findByText(/まだ.*ありません/)).toBeInTheDocument();
  });

  it("shows an error message when loading fails", async () => {
    mockFetchTrackUsage.mockRejectedValue(new Error("boom"));

    renderWithProviders(<AnalyticsTracksPage />);

    expect(await screen.findByText("boom")).toBeInTheDocument();
  });

  it("shows a generic message when the failure is not an Error", async () => {
    mockFetchTrackUsage.mockRejectedValue("network down");

    renderWithProviders(<AnalyticsTracksPage />);

    expect(await screen.findByText("エラーが発生しました")).toBeInTheDocument();
  });

  it("shows a loading indicator before data arrives", () => {
    mockFetchTrackUsage.mockReturnValue(new Promise(() => {}));

    renderWithProviders(<AnalyticsTracksPage />);

    expect(screen.getByRole("status", { name: "読み込み中" })).toBeInTheDocument();
  });

  it("opens the edit dialog for a track", async () => {
    mockFetchTrackUsage.mockResolvedValue([{ title: "Song A", artist: "DJ X", count: 3 }]);
    const user = userEvent.setup();
    renderWithProviders(<AnalyticsTracksPage />);

    await user.click(await screen.findByRole("button", { name: "「Song A」を直す" }));

    expect(screen.getByRole("dialog", { name: "曲データを直す" })).toBeInTheDocument();
    expect(screen.getByLabelText("曲名")).toHaveValue("Song A");
  });

  it("closes the dialog on cancel", async () => {
    mockFetchTrackUsage.mockResolvedValue([{ title: "Song A", artist: "DJ X", count: 3 }]);
    const user = userEvent.setup();
    renderWithProviders(<AnalyticsTracksPage />);

    await user.click(await screen.findByRole("button", { name: "「Song A」を直す" }));
    await user.click(screen.getByRole("button", { name: "キャンセル" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reloads the ranking and shows the result after rewriting", async () => {
    mockFetchTrackUsage
      .mockResolvedValueOnce([{ title: "Sogn A", artist: "DJ X", count: 1 }])
      .mockResolvedValueOnce([{ title: "Song A", artist: "DJ X", count: 1 }]);
    mockPreview.mockResolvedValue({ setlists: [{ id: "s1", name: "Set", status: "draft" }] });
    mockRename.mockResolvedValue({
      updated: [{ id: "s1", name: "Set", status: "draft" }],
      conflicts: [],
    });
    const user = userEvent.setup();
    renderWithProviders(<AnalyticsTracksPage />);

    await user.click(await screen.findByRole("button", { name: "「Sogn A」を直す" }));
    await user.clear(screen.getByLabelText("曲名"));
    await user.type(screen.getByLabelText("曲名"), "Song A");
    await user.click(screen.getByRole("button", { name: "確認へ" }));
    await user.click(await screen.findByRole("button", { name: "書き換える" }));

    expect(await screen.findByText("Song A")).toBeInTheDocument();
    expect(screen.queryByText("Sogn A")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1件のセットリストを書き換えました");
    expect(mockFetchTrackUsage).toHaveBeenCalledTimes(2);
  });
});
