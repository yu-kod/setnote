import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  previewTrackRename,
  renameTrack,
  type AffectedSetlist,
  type TrackRenameInput,
  type TrackUsage,
} from "../api";

type Props = {
  target: TrackUsage;
  tracks: TrackUsage[];
  onClose: () => void;
  onRenamed: (message: string) => void;
};

type Mode = "fix" | "merge";

type Step =
  { kind: "edit" } | { kind: "confirm"; input: TrackRenameInput; setlists: AffectedSetlist[] };

// 全角/半角・大文字小文字の違いを無視して絞り込む。
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "エラーが発生しました";
}

function trackLabel(track: TrackUsage): string {
  return track.artist ? `${track.title} — ${track.artist}` : track.title;
}

// 分析画面から曲データを直すダイアログ。
// 「表記を直す」も「別の曲と統合」も、最終的には「この曲名の曲を、全セットリストでこの表記に書き換える」
// という同じ操作になる。必ず書き換え対象を確認してから実行する。
export function TrackEditDialog({ target, tracks, onClose, onRenamed }: Props) {
  const [mode, setMode] = useState<Mode>("fix");
  const [step, setStep] = useState<Step>({ kind: "edit" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [title, setTitle] = useState(target.title);
  const [artist, setArtist] = useState(target.artist);

  const [filter, setFilter] = useState("");
  const [partner, setPartner] = useState<TrackUsage | null>(null);
  const [correctIsTarget, setCorrectIsTarget] = useState(false);

  const others = tracks.filter((t) => t.title !== target.title);
  const filteredOthers = others.filter((t) =>
    normalize(`${t.title} ${t.artist}`).includes(normalize(filter.trim()))
  );

  function buildInput(): TrackRenameInput | null {
    if (mode === "fix") {
      const toTitle = title.trim();
      const toArtist = artist.trim();
      if (!toTitle) return null;
      if (toTitle === target.title && toArtist === target.artist) return null;
      return { fromTitle: target.title, toTitle, toArtist };
    }
    if (!partner) return null;
    const [correct, wrong] = correctIsTarget ? [target, partner] : [partner, target];
    return { fromTitle: wrong.title, toTitle: correct.title, toArtist: correct.artist };
  }

  const input = buildInput();

  function choosePartner(track: TrackUsage) {
    setPartner(track);
    // 使用回数が多い方を「正しい表記」の初期値にする。
    setCorrectIsTarget(target.count > track.count);
  }

  async function goConfirm(input: TrackRenameInput) {
    setBusy(true);
    setError("");
    try {
      const { setlists } = await previewTrackRename(input);
      setStep({ kind: "confirm", input, setlists });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function run(input: TrackRenameInput) {
    setBusy(true);
    setError("");
    try {
      const { updated, conflicts } = await renameTrack(input);
      let message = `${updated.length}件のセットリストを書き換えました`;
      if (conflicts.length > 0) {
        const names = conflicts.map((s) => s.name).join("、");
        message += `。${conflicts.length}件（${names}）は直前に編集されていたため書き換えていません。もう一度お試しください`;
      }
      onRenamed(message);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  // 常に開いた状態で描画し、閉じる操作（Esc・外側クリック）はそのまま onClose に渡す。
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>曲データを直す</DialogTitle>
          <DialogDescription>
            あなたの全セットリストで、この曲の曲名・作者名をまとめて書き換えます。
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {step.kind === "edit" ? (
          <>
            <div role="tablist" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(
                [
                  ["fix", "表記を直す"],
                  ["merge", "別の曲と統合"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={mode === value}
                  disabled={value === "merge" && others.length === 0}
                  onClick={() => setMode(value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50",
                    mode === value ? "bg-background text-foreground" : "text-muted-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === "fix" ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="track-edit-title">曲名</Label>
                  <Input
                    id="track-edit-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="track-edit-artist">作者名</Label>
                  <Input
                    id="track-edit-artist"
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <MergeForm
                target={target}
                filter={filter}
                onFilterChange={setFilter}
                candidates={filteredOthers}
                partner={partner}
                onPartnerChange={choosePartner}
                correctIsTarget={correctIsTarget}
                onCorrectChange={setCorrectIsTarget}
              />
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                キャンセル
              </Button>
              <Button
                type="button"
                disabled={!input || busy}
                onClick={() => input && void goConfirm(input)}
              >
                確認へ
              </Button>
            </DialogFooter>
          </>
        ) : (
          <ConfirmStep
            input={step.input}
            setlists={step.setlists}
            busy={busy}
            onBack={() => setStep({ kind: "edit" })}
            onRun={() => void run(step.input)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

type MergeFormProps = {
  target: TrackUsage;
  filter: string;
  onFilterChange: (value: string) => void;
  candidates: TrackUsage[];
  partner: TrackUsage | null;
  onPartnerChange: (track: TrackUsage) => void;
  correctIsTarget: boolean;
  onCorrectChange: (value: boolean) => void;
};

function MergeForm({
  target,
  filter,
  onFilterChange,
  candidates,
  partner,
  onPartnerChange,
  correctIsTarget,
  onCorrectChange,
}: MergeFormProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="track-merge-filter">曲を絞り込む</Label>
        <Input
          id="track-merge-filter"
          type="search"
          value={filter}
          onChange={(e) => onFilterChange(e.target.value)}
          placeholder="曲名・作者名"
        />
      </div>

      <p className="text-sm text-muted-foreground">「{target.title}」と同じ曲を選んでください</p>
      <div
        role="radiogroup"
        aria-label="同じ曲"
        className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-1"
      >
        {candidates.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">該当する曲がありません</p>
        ) : (
          candidates.map((track) => (
            <label
              key={track.title}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
            >
              <input
                type="radio"
                name="track-merge-partner"
                checked={partner?.title === track.title}
                onChange={() => onPartnerChange(track)}
              />
              <span className="min-w-0 flex-1 truncate">{trackLabel(track)}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{track.count}回</span>
            </label>
          ))
        )}
      </div>

      {partner && (
        <fieldset className="space-y-1">
          <div role="radiogroup" aria-label="正しいのはどちら？" className="space-y-1">
            <p className="text-sm font-medium">正しいのはどちら？</p>
            {[
              { track: target, isTarget: true },
              { track: partner, isTarget: false },
            ].map(({ track, isTarget }) => (
              <label
                key={isTarget ? "target" : "partner"}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
              >
                <input
                  type="radio"
                  name="track-merge-correct"
                  checked={correctIsTarget === isTarget}
                  onChange={() => onCorrectChange(isTarget)}
                />
                <span className="min-w-0 flex-1 truncate">{trackLabel(track)}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            選ばなかった方を使っているセットリストが、正しい方の曲名・作者名に書き換わります。
          </p>
        </fieldset>
      )}
    </div>
  );
}

type ConfirmStepProps = {
  input: TrackRenameInput;
  setlists: AffectedSetlist[];
  busy: boolean;
  onBack: () => void;
  onRun: () => void;
};

function ConfirmStep({ input, setlists, busy, onBack, onRun }: ConfirmStepProps) {
  const publishedCount = setlists.filter((s) => s.status === "published").length;

  return (
    <>
      <div className="space-y-3 text-sm">
        <p>
          「{input.fromTitle}」→「{input.toTitle}」
          {input.toArtist && <span className="text-muted-foreground">（{input.toArtist}）</span>}
        </p>
        {setlists.length === 0 ? (
          <p className="text-muted-foreground">書き換えるセットリストはありません</p>
        ) : (
          <>
            <p className="font-medium">{setlists.length}件のセットリストを書き換えます</p>
            <ul
              aria-label="書き換えるセットリスト"
              className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-2"
            >
              {setlists.map((s) => (
                <li key={s.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  {s.status === "published" && <Badge variant="secondary">公開中</Badge>}
                </li>
              ))}
            </ul>
            {publishedCount > 0 && (
              <p className="text-amber-500">
                公開中の{publishedCount}件は公開ページにもすぐ反映されます。
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              編集画面を開いたままのセットリストがあれば、書き換えたあとに開き直してから保存してください。
            </p>
          </>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack} disabled={busy}>
          戻る
        </Button>
        {setlists.length > 0 && (
          <Button type="button" onClick={onRun} disabled={busy}>
            書き換える
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
