import type { ParsedTrack } from "../../api";
import { parseTrackText } from "../../import/trackText";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type TextImportPanelProps = {
  text: string;
  onTextChange: (text: string) => void;
  onParsed: (tracks: ParsedTrack[]) => void;
};

export function TextImportPanel({ text, onTextChange, onParsed }: TextImportPanelProps) {
  const tracks = parseTrackText(text);

  return (
    <div className="space-y-2">
      <Label htmlFor="import-text">曲リスト</Label>
      <textarea
        id="import-text"
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        rows={8}
        placeholder={"1. ロキ - みきとP\n2. 千本桜 / 黒うさP"}
        className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
      />
      <p className="text-xs text-muted-foreground">
        1行に1曲。「曲名 - 作者名」「曲名 / 作者名」などの形で読み取ります。行頭の番号は無視します。
        AI に書き出させた曲リストや、rekordbox の書き出しをそのまま貼り付けられます。
      </p>
      <Button
        type="button"
        className="w-full"
        disabled={tracks.length === 0}
        onClick={() => onParsed(tracks)}
      >
        読み取る
      </Button>
    </div>
  );
}
