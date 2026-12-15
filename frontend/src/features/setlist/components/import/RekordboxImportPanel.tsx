import { toast } from "sonner";
import type { ParsedTrack } from "../../api";
import { readRekordboxExport, type RekordboxLibrary } from "../../import/rekordboxPdb";
import { decodeTextFile, parseTrackText } from "../../import/trackText";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type LoadedLibrary = { fileName: string; library: RekordboxLibrary };

type Entry = { key: string; name: string; path: string[]; tracks: ParsedTrack[] };

type RekordboxImportPanelProps = {
  mode: "history" | "playlist";
  library: LoadedLibrary | null;
  onLibrary: (library: LoadedLibrary | null) => void;
  onParsed: (tracks: ParsedTrack[], label: string) => void;
};

const UNREADABLE =
  "読み取れませんでした。export.pdb か rekordbox で書き出した .txt を選んでください";

export function RekordboxImportPanel({
  mode,
  library,
  onLibrary,
  onParsed,
}: RekordboxImportPanelProps) {
  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    const buffer = await file.arrayBuffer();

    try {
      onLibrary({ fileName: file.name, library: readRekordboxExport(buffer) });
      return;
    } catch {
      // export.pdb でなければ、PC の rekordbox で書き出したテキストとして読んでみる。
    }

    if (!/\.(txt|tsv)$/i.test(file.name) && !file.type.startsWith("text/")) {
      toast.error(UNREADABLE);
      return;
    }
    const tracks = parseTrackText(decodeTextFile(new Uint8Array(buffer)));
    if (tracks.length === 0) {
      toast.error("曲が見つかりませんでした");
      return;
    }
    onParsed(tracks, file.name);
  }

  if (!library) {
    return (
      <div className="space-y-2">
        <Label htmlFor="rekordbox-file">rekordbox のファイル</Label>
        {/* .pdb は端末によって MIME 型が付かず、accept で絞ると選べなくなるため絞らない。 */}
        <Input id="rekordbox-file" type="file" onChange={handleFileChange} />
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">USB から：</span>
            PIONEER → rekordbox フォルダの <code>export.pdb</code> を選びます。
            {mode === "history"
              ? "CDJ / XDJ で再生した履歴が入っています。"
              : "USB に入れたプレイリストが入っています。"}
          </p>
          <p>
            <span className="font-medium text-foreground">PC の rekordbox から：</span>
            {mode === "history" ? "履歴" : "プレイリスト"}
            を右クリックして「プレイリストのエクスポート」→
            テキストファイル（.txt）で書き出したファイルを選びます。
          </p>
          <p>ファイルはこの端末の中だけで読み取り、サーバーには送りません。</p>
        </div>
      </div>
    );
  }

  const entries: Entry[] =
    mode === "history"
      ? library.library.histories.map((h) => ({
          key: `h${h.id}`,
          name: h.name,
          path: [],
          tracks: h.tracks,
        }))
      : library.library.playlists.map((p) => ({
          key: `p${p.id}`,
          name: p.name,
          path: p.path,
          tracks: p.tracks,
        }));

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs text-muted-foreground">{library.fileName}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          onClick={() => onLibrary(null)}
        >
          別のファイルを選ぶ
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {mode === "history"
            ? "このファイルには演奏履歴がありません"
            : "このファイルにはプレイリストがありません"}
        </p>
      ) : (
        <ul className="max-h-80 space-y-1 overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.key}>
              <button
                type="button"
                onClick={() => onParsed(entry.tracks, [...entry.path, entry.name].join(" / "))}
                className="w-full min-w-0 rounded-md px-3 py-2 text-left hover:bg-muted"
              >
                <span className="block truncate text-sm font-medium">
                  {entry.path.length > 0 && (
                    <span className="font-normal text-muted-foreground">
                      {entry.path.join(" / ")} /{" "}
                    </span>
                  )}
                  {entry.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {entry.tracks.length}曲 · {entry.tracks[0]!.title}
                  {entry.tracks.length > 1 && " ほか"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
