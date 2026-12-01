import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  fetchPublicSetlist,
  recordSetlistView,
  likeTrack,
  unlikeTrack,
} from "../features/setlist/api";
import { getLikedTrackIds, markLiked, unmarkLiked } from "../features/setlist/likes";
import { groupTracks } from "../features/setlist/trackGroup";
import type { Setlist, Track } from "../features/setlist/types";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ExternalLink, Heart } from "lucide-react";
import { MediaEmbed } from "../features/setlist/components/MediaEmbed";
import { getThumbnailProxyUrl } from "../features/setlist/thumbnail";
import {
  shrinkToFit,
  thumbnailSizeFor,
  rowPaddingFor,
  MAX_FONT_SIZE,
} from "../features/setlist/listLayout";
import NotFoundPage from "./NotFoundPage";

const isUrl = (s: string) => /^https?:\/\//.test(s);

// 一番下の行が画面の縁に貼り付かないようにするための余白（px）。
const LIST_BOTTOM_MARGIN = 8;

function formatEventDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${year}/${Number(month)}/${Number(day)}`;
}

export default function SetlistPage() {
  const { id } = useParams<{ id: string }>();
  const [setlist, setSetlist] = useState<Setlist | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 一覧表示：プレイヤーといいねを畳み、全曲を詰めて並べる。
  // スクロールせずにセット全体を見渡すための表示モード。
  // URL に持たせることで、ブラウザの戻るがそのまま解除操作になる。
  // 一覧表示中は解除ボタンを画面から消す（スクリーンショットに写り込むため）。
  // 代わりに、入った直後にモーダルで戻り方を案内する。
  const [searchParams, setSearchParams] = useSearchParams();
  const listView = searchParams.get("view") === "list";
  const [guideDismissed, setGuideDismissed] = useState(false);
  const guideOpen = listView && !guideDismissed;
  // 一覧表示では全曲が1画面に収まる必要がある。
  // 行の高さを決め打ちすると折り返した行がはみ出すので、
  // 中身の高さは行に任せ、描画された実測値が収まるまで文字サイズを下げる。
  const listElement = useRef<HTMLOListElement | null>(null);
  const [fontSize, setFontSize] = useState(MAX_FONT_SIZE);
  const measureList = useCallback((node: HTMLOListElement | null) => {
    listElement.current = node;
  }, []);
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [liked, setLiked] = useState<Set<string>>(() => getLikedTrackIds(id!));
  const playerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchPublicSetlist(id!)
      .then((s) => {
        setSetlist(s);
        setLikeCounts(s.likeCounts ?? {});
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    // 公開ページ表示のPVを計測（fire-and-forget）。
    recordSetlistView(id!);
  }, [id]);

  // 表示モードの切り替えや画面の回転で使える高さが変わる。
  // いったん最大まで戻してから測り直すことで、広くなった画面では文字も大きく戻る。
  useEffect(() => {
    const reset = () => setFontSize(MAX_FONT_SIZE);
    reset();
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, [listView]);

  // 描画のたびに実測し、はみ出していれば1段小さくして測り直す。
  // 収まるか下限に達した時点で shrinkToFit が null を返し、繰り返しが止まる。
  useLayoutEffect(() => {
    const node = listElement.current;
    if (!listView || !node) return;
    const available = window.innerHeight - node.getBoundingClientRect().top - LIST_BOTTOM_MARGIN;
    const next = shrinkToFit(fontSize, node.scrollHeight, available);
    if (next !== null) setFontSize(next);
  });

  // いいねのトグル（曲ごと1回まで）。未いいねなら付け、いいね済みなら取り消す。
  // 成功したら数を更新し、端末ローカルの記録も切り替える。
  const handleToggleLike = async (trackId: string) => {
    const alreadyLiked = liked.has(trackId);
    try {
      const count = alreadyLiked ? await unlikeTrack(id!, trackId) : await likeTrack(id!, trackId);
      setLikeCounts((prev) => ({ ...prev, [trackId]: count }));
      setLiked((prev) => {
        const next = new Set(prev);
        if (alreadyLiked) next.delete(trackId);
        else next.add(trackId);
        return next;
      });
      if (alreadyLiked) unmarkLiked(id!, trackId);
      else markLiked(id!, trackId);
    } catch {
      // いいねの失敗はページ操作を妨げない。
    }
  };

  if (loading) {
    return (
      <div role="status" aria-label="読み込み中" className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  // 未公開・削除・存在しないIDはすべて共通の404（情報漏洩防止）。
  if (!setlist) {
    return <NotFoundPage />;
  }

  const tracks = setlist.tracks;
  const thumbnail = thumbnailSizeFor(fontSize);
  const rowPadding = rowPaddingFor(fontSize);
  const groups = groupTracks(tracks);
  const hasThumbnails = tracks.some((t) => getThumbnailProxyUrl(t.songLink) !== null);
  // 「10.」のように最大桁数＋ピリオドが入る幅。
  const numberWidth = `${String(groups.length).length + 1}ch`;
  const trackNumber = new Map<string, number>();
  groups.forEach((group, gi) => {
    for (const t of group) trackNumber.set(t.id, gi + 1);
  });
  // 未選択（初期表示）は先頭曲を開いた状態にする。
  const selected = tracks.find((t) => t.id === selectedId) ?? tracks[0];
  const selectedGroup: Track[] = selected
    ? groups.find((g) => g.some((t) => t.id === selected.id))!
    : [];

  const handleSelect = (trackId: string) => {
    setSelectedId(trackId);
    // 長いリストでも下のプレイヤーが画面内に来るよう寄せる。
    // playerRef は目次を描画している間（＝行がクリックできる間）は必ず存在する。
    playerRef.current!.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className={listView ? "space-y-3" : "space-y-6"}>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="break-words text-xl font-bold tracking-tight sm:text-2xl">
            {setlist.name}
          </h1>
          {setlist.artistName && (
            <p className="text-sm font-medium text-foreground">by {setlist.artistName}</p>
          )}
        </div>
        {/* イベント情報は広い画面でのみ右寄せ。狭い画面では縦に積んで、
            タイトルと重ならないようにする。リンクがあればイベント名自体をリンク化する。 */}
        <div className="min-w-0 space-y-1 sm:shrink-0 sm:text-right">
          {setlist.eventName &&
            (setlist.eventLink ? (
              <a
                href={setlist.eventLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 break-words text-sm font-medium text-primary underline underline-offset-4"
              >
                {setlist.eventName}
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
            ) : (
              <p className="break-words text-sm font-medium sm:text-base">{setlist.eventName}</p>
            ))}
          {setlist.eventDate && (
            <p className="text-sm text-muted-foreground">{formatEventDate(setlist.eventDate)}</p>
          )}
        </div>
      </div>

      {selected ? (
        <div className={listView ? "" : "space-y-4"}>
          {!listView && (
            <div className="flex items-center gap-3">
              {/* ハートが「件数の表示」に見えて押せると伝わらないため、
                  まだいいねしていない閲覧者にだけ一言添える。一度押せば消える。 */}
              {liked.size === 0 && (
                <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  <Heart aria-hidden="true" className="size-3.5 shrink-0" />
                  気に入った曲にいいねできます
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="ml-auto shrink-0"
                onClick={() => {
                  setGuideDismissed(false);
                  setSearchParams({ view: "list" });
                }}
              >
                一覧表示
              </Button>
            </div>
          )}

          {/* 戻り方が分からなくなると詰むため、見落とされない形で一度だけ案内する。
              閉じたあとは画面に何も残らないので、そのままスクリーンショットを撮れる。 */}
          <Dialog open={guideOpen} onOpenChange={() => setGuideDismissed(true)}>
            <DialogContent showCloseButton={false}>
              <DialogHeader>
                <DialogTitle>一覧表示にしました</DialogTitle>
                <DialogDescription>
                  ブラウザの戻る（スマートフォンなら戻るジェスチャー）で通常表示に戻ります。
                  この案内を閉じると画面にはセットリストだけが残るので、そのままスクリーンショットを撮って共有できます。
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button">閉じる</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* 目次：全曲を一覧表示。行をタップすると下のプレイヤーが切り替わる。
              背景より一段明るい面（bg-card）に載せて、上のセットリスト名との境目を作る。
              行は「サムネイル枠｜曲番号｜曲名と作者名｜いいね」の固定の列で組む。
              曲番号・曲名・作者名をそれぞれ横並びの要素にすると、文字数に応じて幅を
              奪い合い、行ごとに書き出し位置がばらつくため、曲名と作者名は1つの塊にまとめる。 */}
          <ol ref={measureList} className="overflow-hidden rounded-md border bg-card">
            {tracks.map((track, i) => {
              // 一覧表示では選択の概念がないため、ハイライトも出さない。
              const active = !listView && track.id === selected.id;
              const alreadyLiked = liked.has(track.id);
              // サムネイルは YouTube Data API 経由のプロキシから取得し、
              // 動画ページへのリンクを添える（YouTube の利用条件に沿わせるため）。
              const thumbnailUrl = getThumbnailProxyUrl(track.songLink);
              const prevTrack = tracks[i - 1];
              const isGroupedWithPrev =
                prevTrack && track.groupId != null && prevTrack.groupId === track.groupId;
              const blendBadge = isGroupedWithPrev && (
                <span className="ml-1.5 inline-block rounded bg-primary/10 px-1 py-0.5 align-middle text-[0.7em] leading-none font-semibold text-primary">
                  BLEND
                </span>
              );
              // 曲番号は最大桁数ぶんの幅を取って右揃えにし、9曲目と10曲目で曲名がずれないようにする。
              const number = (
                <span
                  style={{ minWidth: numberWidth }}
                  className="shrink-0 text-right text-muted-foreground tabular-nums"
                >
                  {trackNumber.get(track.id)}.
                </span>
              );
              return (
                <li
                  key={track.id}
                  // 一覧表示は全曲を1画面に収めるため文字サイズを絞る。
                  // 高さは指定せず中身に合わせる（折り返した行はその分だけ高くなる）。
                  style={listView ? { fontSize } : undefined}
                  className={`relative flex items-stretch ${
                    i > 0 && !isGroupedWithPrev ? "border-t" : ""
                  } ${active ? "bg-muted" : ""}`}
                >
                  {/* BLEND の目印は行の左端に重ねる。幅を取ると、その行だけ中身が右にずれる。 */}
                  {track.groupId != null && (
                    <div
                      className="absolute inset-y-0 left-0 z-10 w-1 bg-primary"
                      aria-hidden="true"
                    />
                  )}
                  {/* サムネイルのある曲が1曲でもあれば、ない曲にも同じ大きさの空き枠を置いて
                      曲名の書き出しを揃える。1曲もなければ枠ごと省いて左に詰める。 */}
                  {thumbnailUrl ? (
                    <a
                      href={track.songLink}
                      target="_blank"
                      rel="noreferrer"
                      className="flex shrink-0 items-center transition-colors hover:bg-muted/50"
                    >
                      <img
                        src={thumbnailUrl}
                        alt={`${track.title} のサムネイル`}
                        loading="lazy"
                        style={listView ? thumbnail : undefined}
                        className={`object-cover ${listView ? "" : "h-9 w-16"}`}
                      />
                    </a>
                  ) : (
                    hasThumbnails && (
                      <div
                        data-testid="thumbnail-placeholder"
                        aria-hidden="true"
                        style={listView ? { width: thumbnail.width } : undefined}
                        className={`shrink-0 ${listView ? "" : "w-16"}`}
                      />
                    )
                  )}
                  {listView ? (
                    // 一覧表示は高さを節約するため、作者名を曲名の後ろに続けて1つの文として流す。
                    <div
                      style={{ paddingBlock: rowPadding }}
                      className="flex min-w-0 flex-1 items-center px-2 leading-tight"
                    >
                      <div className="flex min-w-0 items-baseline gap-2">
                        {number}
                        <p className="min-w-0 break-words">
                          <span className="font-medium">{track.title}</span>
                          {track.artist && (
                            // ダッシュは作者名とくっつけ、行末にダッシュだけが取り残されないようにする。
                            <span className="text-muted-foreground">
                              {" "}
                              {`—\u00A0${track.artist}`}
                            </span>
                          )}
                          {blendBadge}
                        </p>
                      </div>
                    </div>
                  ) : (
                    // 通常表示は曲名の下に作者名を置き、どの行でも作者名が同じ位置から始まるようにする。
                    <button
                      type="button"
                      onClick={() => handleSelect(track.id)}
                      aria-current={active ? "true" : undefined}
                      className="flex min-w-0 flex-1 items-center px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted/50"
                    >
                      <span className="flex min-w-0 items-baseline gap-2">
                        {number}
                        <span className="min-w-0 break-words">
                          <span className="block">
                            <span className="font-medium">{track.title}</span>
                            {blendBadge}
                          </span>
                          {track.artist && (
                            <span className="block text-xs text-muted-foreground">
                              {track.artist}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  )}
                  {!listView && (
                    <button
                      type="button"
                      onClick={() => handleToggleLike(track.id)}
                      aria-label={`${track.title}にいいね`}
                      aria-pressed={alreadyLiked}
                      className="flex shrink-0 items-center px-2 text-xs transition-colors hover:bg-muted/50"
                    >
                      {/* 枠で囲んでボタンの形にする（裸のハートと数字は件数の表示に見える）。 */}
                      <span
                        className={`flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                          alreadyLiked
                            ? "border-primary/50 bg-primary/10 text-primary"
                            : "text-foreground/80"
                        }`}
                      >
                        <Heart
                          aria-hidden="true"
                          className={`size-4 ${alreadyLiked ? "fill-primary text-primary" : ""}`}
                        />
                        {/* 件数の桁でボタンの幅が変わると、行ごとに曲名の折り返し位置がずれる。 */}
                        <span className="min-w-[2ch] text-center tabular-nums">
                          {likeCounts[track.id] ?? 0}
                        </span>
                      </span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>

          {/* 選択中のグループをプレイヤーとして開く。一覧表示では畳む。 */}
          {!listView && (
            <div ref={playerRef} role="region" aria-label="選択中の曲">
              <Card>
                <CardContent className="space-y-3">
                  {selectedGroup.map((t) => (
                    <div key={t.id} className="space-y-3">
                      {t.songLink ? (
                        <MediaEmbed url={t.songLink} />
                      ) : (
                        <p className="text-sm text-muted-foreground">再生リンクはありません</p>
                      )}
                      <div>
                        <p className="font-semibold">{t.title}</p>
                        {t.artist && <p className="text-sm text-muted-foreground">{t.artist}</p>}
                      </div>
                      {t.source &&
                        (isUrl(t.source) ? (
                          <a
                            href={t.source}
                            target="_blank"
                            rel="noreferrer"
                            className="block text-sm text-primary underline underline-offset-4"
                          >
                            入手元
                          </a>
                        ) : (
                          <p className="text-sm text-muted-foreground">入手元: {t.source}</p>
                        ))}
                      {t.customFields.length > 0 && (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {t.customFields.map((f) => (
                            <span key={f.id}>
                              {f.label}: {f.value}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      ) : (
        <p className="text-muted-foreground">曲がまだありません</p>
      )}
    </div>
  );
}
