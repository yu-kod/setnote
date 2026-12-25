import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  fetchSetlist,
  updateSetlist,
  publishSetlist,
  unpublishSetlist,
  deleteSetlist,
  fetchTrackSuggestions,
  type UpdateSetlistInput,
} from "../api";
import type { Setlist, Track } from "../types";
import type { ParsedTrack } from "../api";
import { matchImportedTracks } from "../importMatch";
import { hasEmptyTitleTracks } from "../trackValidation";
import { buildTracklistText } from "../tracklistText";
import { loadDraft, saveDraft, clearDraft, hasUnsavedChanges, type SetlistDraft } from "../draft";
// ImageDown はシェア画像の導線を戻すときに使う（封印中）。
import { ClipboardList, GripVertical, Link2, Unlink2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field, FieldGroup } from "@/components/ui/field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Sortable, SortableItem, SortableItemHandle } from "@/components/ui/sortable";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import NotFoundPage from "@/pages/NotFoundPage";
import { AddTrackForm } from "./AddTrackForm";
import { TrackImportDialog } from "./TrackImportDialog";
import { VocadbSearch } from "./VocadbSearch";
import { TrackCard } from "./TrackCard";
import { toggleGroup } from "../trackGroup";

type FormState = {
  name: string;
  artistName: string;
  eventName: string;
  eventLink: string;
  eventDate: string;
};

type Status = Setlist["status"];

const nullToEmpty = (v: string | null) => v ?? "";
const toNullable = (v: string) => (v.trim() ? v.trim() : null);

export function SetlistEditor({ id }: { id: string }) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [form, setForm] = useState<FormState>({
    name: "",
    artistName: "",
    eventName: "",
    eventLink: "",
    eventDate: "",
  });
  const [status, setStatus] = useState<Status>("draft");
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [suggestions, setSuggestions] = useState<Track[]>([]);
  // 直近の保存内容。今の編集内容と突き合わせて未保存かどうかを判定する。
  const [savedSnapshot, setSavedSnapshot] = useState<SetlistDraft | null>(null);
  // 前回の訪問で保存せずに離れた編集内容。復元するか破棄するかを選んでもらうまで保持する。
  const [pendingDraft, setPendingDraft] = useState<SetlistDraft | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    // サジェストは非必須。取得失敗しても編集は続行できるよう握りつぶす。
    fetchTrackSuggestions()
      .then(setSuggestions)
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchSetlist(id)
      .then((data) => {
        if (!data) {
          setNotFound(true);
          return;
        }
        const loaded: SetlistDraft = {
          name: data.name,
          artistName: nullToEmpty(data.artistName),
          eventName: nullToEmpty(data.eventName),
          eventLink: nullToEmpty(data.eventLink),
          eventDate: nullToEmpty(data.eventDate),
          tracks: data.tracks,
        };
        setTracks(loaded.tracks);
        setStatus(data.status);
        setForm(loaded);
        setSavedSnapshot(loaded);

        // サーバーの内容と食い違う下書きが残っていれば、まず扱いを尋ねる。
        const draft = loadDraft(id);
        if (draft && hasUnsavedChanges(draft, loaded)) {
          setPendingDraft(draft);
        }
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [id]);

  // 未保存の間だけローカルに退避し、保存済みになったら捨てる。
  // 復元するか破棄するかを尋ねている間は、その下書きを上書きしないよう触らない。
  useEffect(() => {
    if (savedSnapshot === null || pendingDraft !== null) return;
    const draft = { ...form, tracks };
    if (hasUnsavedChanges(draft, savedSnapshot)) {
      saveDraft(id, draft);
    } else {
      clearDraft(id);
    }
  }, [id, form, tracks, savedSnapshot, pendingDraft]);

  function restoreDraft() {
    const draft = pendingDraft!;
    setForm({
      name: draft.name,
      artistName: draft.artistName,
      eventName: draft.eventName,
      eventLink: draft.eventLink,
      eventDate: draft.eventDate,
    });
    setTracks(draft.tracks);
    setPendingDraft(null);
  }

  function discardDraft() {
    clearDraft(id);
    setPendingDraft(null);
  }

  function update<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function addTrack(track: Track) {
    setTracks((prev) => [...prev, track]);
  }

  function updateTrack(trackId: string, updated: Track) {
    setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
  }

  function removeTrack(trackId: string) {
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
  }

  function importTracks(parsed: ParsedTrack[]) {
    const newTracks = matchImportedTracks(parsed, suggestions);
    setTracks((prev) => [...prev, ...newTracks]);
  }

  function currentDraft(): SetlistDraft {
    return { ...form, tracks };
  }

  function currentInput(): UpdateSetlistInput {
    return {
      name: form.name.trim(),
      artistName: toNullable(form.artistName),
      eventName: toNullable(form.eventName),
      eventLink: toNullable(form.eventLink),
      eventDate: toNullable(form.eventDate),
      tracks,
    };
  }

  async function handleSave() {
    if (hasEmptyTitleTracks(tracks)) {
      toast.error("曲名が入力されていないトラックがあります");
      return;
    }
    setSaving(true);
    try {
      await updateSetlist(id, currentInput());
      setSavedSnapshot(currentDraft());
      toast.success("保存しました");
    } catch {
      toast.error("保存に失敗しました");
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (hasEmptyTitleTracks(tracks)) {
      toast.error("曲名が入力されていないトラックがあります");
      return;
    }
    setPublishing(true);
    try {
      await updateSetlist(id, currentInput());
      setSavedSnapshot(currentDraft());
      const updated = await publishSetlist(id);
      setStatus(updated.status);
      toast.success("公開しました");
    } catch {
      toast.error("公開に失敗しました");
    } finally {
      setPublishing(false);
    }
  }

  async function handleUnpublish() {
    setPublishing(true);
    try {
      const updated = await unpublishSetlist(id);
      setStatus(updated.status);
      toast.success("非公開にしました");
    } catch {
      toast.error("非公開に失敗しました");
    } finally {
      setPublishing(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await deleteSetlist(id);
      toast.success("削除しました");
      navigate("/dashboard");
    } catch {
      toast.error("削除に失敗しました");
      setDeleting(false);
    }
  }

  const publicUrl = `${window.location.origin}/s/${id}`;
  const dirty = savedSnapshot !== null && hasUnsavedChanges(currentDraft(), savedSnapshot);

  async function handleCopy() {
    await navigator.clipboard.writeText(publicUrl);
    toast.success("コピーしました");
  }

  // X などに貼るためのプレーンテキスト。保存前の編集内容もそのまま反映する。
  function shareText(listedTracks: Track[]) {
    return buildTracklistText({
      name: form.name.trim(),
      eventName: toNullable(form.eventName),
      eventDate: toNullable(form.eventDate),
      publicUrl: status === "published" ? publicUrl : null,
      tracks: listedTracks,
    });
  }

  async function handleCopyTracklist() {
    await navigator.clipboard.writeText(shareText(tracks));
    toast.success("曲順をコピーしました");
  }

  if (loading) {
    return (
      <div role="status" aria-label="読み込み中" className="space-y-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (notFound) {
    return <NotFoundPage />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-primary">
          ← ダッシュボードへ戻る
        </Link>
        {status === "published" ? (
          <Button variant="outline" size="sm" onClick={handleUnpublish} disabled={publishing}>
            {publishing ? "処理中..." : "非公開にする"}
          </Button>
        ) : (
          <Button size="sm" onClick={handlePublish} disabled={publishing || !form.name.trim()}>
            {publishing ? "公開中..." : "公開する"}
          </Button>
        )}
      </div>

      {status === "published" && (
        <div className="flex items-center gap-2">
          <Input readOnly aria-label="公開URL" value={publicUrl} className="text-xs" />
          <Button type="button" variant="outline" size="sm" onClick={handleCopy}>
            コピー
          </Button>
          {/* シェア画像の生成は封印中。共有はセットリストの一覧表示を
              スクリーンショットして行う方針にしたため、導線だけを閉じている。
              生成の実装（SetlistDesigner / shareImage）とルートは残してあるので、
              再開するときはこのブロックのコメントを外すだけでよい。
          <Button type="button" variant="outline" size="sm" asChild>
            <Link to={`/setlists/${id}/design`}>
              <ImageDown className="size-4" aria-hidden="true" />
              シェア画像
            </Link>
          </Button>
          */}
        </div>
      )}

      {/* 公開後の流れ（見え方を確かめる → 一覧表示をスクショする → X に投稿する）の順に並べる。
          ページ内遷移にして、ブラウザの戻るでこの画面に帰って来られるようにする。 */}
      {status === "published" && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="flex-1" asChild>
            <Link to={`/s/${id}`}>公開ページを開く</Link>
          </Button>
          <Button variant="outline" size="sm" className="flex-1" asChild>
            <Link to={`/s/${id}?view=list`}>一覧表示を開く</Link>
          </Button>
          <Button variant="outline" size="sm" className="flex-1" asChild>
            {/* 曲順は一覧表示のスクショで見せるので、本文はセットリスト名とURLまでにする。 */}
            <a
              href={`https://x.com/intent/tweet?text=${encodeURIComponent(shareText([]))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Xに投稿
            </a>
          </Button>
          {dirty && (
            <p className="w-full text-xs text-muted-foreground">
              未保存の変更は公開ページに反映されていません
            </p>
          )}
        </div>
      )}

      {pendingDraft && (
        <Alert>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>未保存の変更があります</span>
            <span className="flex gap-2">
              <Button type="button" size="sm" onClick={restoreDraft}>
                復元する
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={discardDraft}>
                破棄する
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>セットリストを編集</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <Label htmlFor="setlist-name">セットリスト名</Label>
              <Input
                id="setlist-name"
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
                required
              />
            </Field>
            <Field>
              <Label htmlFor="artist-name">名義（DJ / アーティスト名）</Label>
              <Input
                id="artist-name"
                value={form.artistName}
                onChange={(e) => update("artistName", e.target.value)}
                placeholder="公開ページに表示される作成者名"
              />
            </Field>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <Field>
                <Label htmlFor="event-name">イベント名</Label>
                <Input
                  id="event-name"
                  value={form.eventName}
                  onChange={(e) => update("eventName", e.target.value)}
                />
              </Field>
              <Field>
                <Label htmlFor="event-date">開催日</Label>
                <Input
                  id="event-date"
                  type="date"
                  value={form.eventDate}
                  onChange={(e) => update("eventDate", e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <Label htmlFor="event-link">イベントリンク</Label>
              <Input
                id="event-link"
                type="url"
                value={form.eventLink}
                onChange={(e) => update("eventLink", e.target.value)}
                placeholder="https://"
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-muted-foreground">トラック</h3>
        <Sortable
          value={tracks}
          onValueChange={setTracks}
          getItemValue={(t) => t.id}
          className="space-y-3"
        >
          {tracks.map((track, i) => {
            const next = tracks[i + 1];
            const isGrouped = next && track.groupId !== null && track.groupId === next.groupId;
            return (
              <div key={track.id}>
                <SortableItem value={track.id}>
                  <TrackCard
                    track={track}
                    index={i}
                    onChange={(updated) => updateTrack(track.id, updated)}
                    onDelete={() => removeTrack(track.id)}
                    suggestions={suggestions}
                    dragHandle={
                      <SortableItemHandle asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="並べ替え"
                          className="text-muted-foreground"
                        >
                          <GripVertical />
                        </Button>
                      </SortableItemHandle>
                    }
                  />
                </SortableItem>
                {next && (
                  <div className="flex justify-center py-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 gap-1 text-xs text-muted-foreground"
                      onClick={() => setTracks(toggleGroup(tracks, i))}
                    >
                      {isGrouped ? (
                        <>
                          <Unlink2 aria-hidden="true" className="size-3.5" />
                          結合解除
                        </>
                      ) : (
                        <>
                          <Link2 aria-hidden="true" className="size-3.5" />
                          結合
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </Sortable>
        {/* 1曲ずつ足す（手入力・VocaDB）と、まとめて取り込む（テキスト・rekordbox・画像）の3つの入口。 */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <AddTrackForm onAdd={addTrack} />
          <VocadbSearch onAdd={addTrack} />
          <TrackImportDialog onImport={importTracks} />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          {dirty ? "未保存の変更あり" : "保存済み"}
        </span>
        <Button type="button" variant="outline" onClick={handleCopyTracklist}>
          <ClipboardList className="size-4" aria-hidden="true" />
          曲順をテキストでコピー
        </Button>
        <Button type="button" onClick={handleSave} disabled={saving || !form.name.trim()}>
          {saving ? "保存中..." : "保存"}
        </Button>
      </div>

      {/* 危険な操作（削除）は下部に分離し、確認ダイアログを挟む。 */}
      <div className="border-t pt-4">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="destructive" size="sm" disabled={deleting}>
              {deleting ? "削除中..." : "セットリストを削除"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>セットリストを削除しますか？</AlertDialogTitle>
              <AlertDialogDescription>
                この操作は取り消せません。「{form.name}」を完全に削除します。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>キャンセル</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDelete}
                className={buttonVariants({ variant: "destructive" })}
              >
                削除する
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
