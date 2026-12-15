// 分析画面からの曲データ修正・統合用の純粋ロジック。
// 集計（trackUsage）と同じく「trim した曲名」を同じ曲とみなすキーにする。
// 書き換えるのは title と artist だけで、id・リンク・カスタム項目・BLEND の groupId などは保持する。

export type RenameTarget = { title: string; artist: string };

type TrackLike = { title?: string; artist?: string; [key: string]: unknown };

export function renameTracks<T extends TrackLike>(
  tracks: T[] | undefined,
  fromTitle: string,
  to: RenameTarget
): { tracks: T[]; changed: boolean } {
  let changed = false;
  const renamed = (tracks ?? []).map((track) => {
    if ((track.title ?? "").trim() !== fromTitle) return track;
    if (track.title === to.title && track.artist === to.artist) return track;
    changed = true;
    return { ...track, title: to.title, artist: to.artist };
  });
  return { tracks: renamed, changed };
}
