import { useState } from "react";
import { toast } from "sonner";
import { FileInput } from "lucide-react";
import type { ParsedTrack } from "../api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { TextImportPanel } from "./import/TextImportPanel";
import { RekordboxImportPanel, type LoadedLibrary } from "./import/RekordboxImportPanel";
import { ImageImportPanel } from "./import/ImageImportPanel";

const SOURCES = [
  { id: "text", label: "テキスト" },
  { id: "history", label: "演奏履歴" },
  { id: "playlist", label: "プレイリスト" },
  { id: "image", label: "画像" },
] as const;

type Source = (typeof SOURCES)[number]["id"];

type Preview = { label: string; tracks: ParsedTrack[] };

type TrackImportDialogProps = {
  onImport: (tracks: ParsedTrack[]) => void;
};

// 曲をまとめて取り込む入口。方式ごとに読み取り、確認画面を挟んでからセットリストに追加する。
export function TrackImportDialog({ onImport }: TrackImportDialogProps) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source>("text");
  const [text, setText] = useState("");
  // 演奏履歴とプレイリストは同じ export.pdb から読むので、タブを切り替えても読み直さずに済むよう持ち上げる。
  const [library, setLibrary] = useState<LoadedLibrary | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setSource("text");
      setText("");
      setLibrary(null);
      setPreview(null);
    }
  }

  function showPreview(tracks: ParsedTrack[], label: string) {
    setPreview({ label, tracks });
  }

  function confirm(tracks: ParsedTrack[]) {
    onImport(tracks);
    toast.success(`${tracks.length}曲を追加しました`);
    handleOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="w-full">
          <FileInput className="mr-2 h-4 w-4" aria-hidden="true" />
          まとめて取り込む
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>曲をまとめて取り込む</DialogTitle>
          <DialogDescription>
            読み取った曲を確認してから、トラックの末尾に追加します。
          </DialogDescription>
        </DialogHeader>

        {preview ? (
          <PreviewList preview={preview} />
        ) : (
          <div className="min-w-0 space-y-3">
            <div
              role="tablist"
              aria-label="取り込み方式"
              className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 min-[360px]:grid-cols-4"
            >
              {SOURCES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  id={`import-tab-${s.id}`}
                  aria-selected={source === s.id}
                  aria-controls="import-panel"
                  onClick={() => setSource(s.id)}
                  className={cn(
                    "rounded-md px-1 py-1.5 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm",
                    source === s.id
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="import-panel" aria-labelledby={`import-tab-${source}`}>
              {source === "text" && (
                <TextImportPanel
                  text={text}
                  onTextChange={setText}
                  onParsed={(tracks) => showPreview(tracks, "貼り付けたテキスト")}
                />
              )}
              {(source === "history" || source === "playlist") && (
                <RekordboxImportPanel
                  mode={source}
                  library={library}
                  onLibrary={setLibrary}
                  onParsed={showPreview}
                />
              )}
              {source === "image" && <ImageImportPanel onParsed={showPreview} />}
            </div>
          </div>
        )}

        <DialogFooter>
          {preview ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setPreview(null)}>
                戻る
              </Button>
              <Button type="button" onClick={() => confirm(preview.tracks)}>
                {preview.tracks.length}曲を追加
              </Button>
            </>
          ) : (
            <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
              閉じる
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewList({ preview }: { preview: Preview }) {
  return (
    <div className="min-w-0 space-y-2">
      <p className="truncate text-sm font-medium">{preview.label}</p>
      <ol
        aria-label="取り込む曲"
        className="max-h-80 space-y-1 overflow-y-auto rounded-md bg-muted/40 p-2"
      >
        {preview.tracks.map((track, i) => (
          <li key={i} className="flex min-w-0 items-baseline gap-2 text-sm">
            <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {i + 1}
            </span>
            <span className="min-w-0">
              <span className="break-words">{track.title}</span>
              {track.artist && (
                <span className="ml-2 text-xs break-words text-muted-foreground">
                  {track.artist}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
