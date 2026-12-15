import { authorizedGet, authorizedPost } from "../../api/authorized";

const ERROR_MESSAGE = "分析データの取得に失敗しました";

export type TrackUsage = {
  title: string;
  artist: string;
  count: number;
};

export type ViewRow = {
  id: string;
  name: string;
  viewCount: number;
};

// 自分のセットリスト横断の曲使用回数ランキングを取得する。
export function fetchTrackUsage(): Promise<TrackUsage[]> {
  return authorizedGet<TrackUsage[]>("/api/analytics/track-usage", ERROR_MESSAGE);
}

// 自分のセットリストごとの表示回数(PV)一覧を取得する。
export function fetchViews(): Promise<ViewRow[]> {
  return authorizedGet<ViewRow[]>("/api/analytics/views", ERROR_MESSAGE);
}

export type TrackLike = {
  title: string;
  artist: string;
  likes: number;
};

// 自分のセットリスト横断で、曲ごとのいいね数ランキングを取得する。
export function fetchLikes(): Promise<TrackLike[]> {
  return authorizedGet<TrackLike[]>("/api/analytics/likes", ERROR_MESSAGE);
}

// --- 分析画面からの曲データ修正・統合 ---

export type TrackRenameInput = {
  // 書き換え元の曲名（集計と同じく trim 済みの曲名で一致させる）
  fromTitle: string;
  toTitle: string;
  toArtist: string;
};

export type AffectedSetlist = {
  id: string;
  name: string;
  status: string;
};

const RENAME_ERROR_MESSAGE = "曲データの書き換えに失敗しました";

// 書き換え対象のセットリストを確認する（DB は変更しない）。
export function previewTrackRename(
  input: TrackRenameInput
): Promise<{ setlists: AffectedSetlist[] }> {
  return authorizedPost("/api/analytics/track-rename/preview", input, RENAME_ERROR_MESSAGE);
}

// 自分の全セットリストで、該当する曲の曲名・作者名を書き換える。
export function renameTrack(
  input: TrackRenameInput
): Promise<{ updated: AffectedSetlist[]; conflicts: AffectedSetlist[] }> {
  return authorizedPost("/api/analytics/track-rename", input, RENAME_ERROR_MESSAGE);
}
