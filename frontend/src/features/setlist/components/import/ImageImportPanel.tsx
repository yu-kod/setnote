import { useState } from "react";
import { toast } from "sonner";
import { parseImageTracks, type ParsedTrack } from "../../api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const VALID_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_SIZE = 5 * 1024 * 1024;

type ImageImportPanelProps = {
  onParsed: (tracks: ParsedTrack[], label: string) => void;
};

export function ImageImportPanel({ onParsed }: ImageImportPanelProps) {
  const [parsing, setParsing] = useState(false);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    if (!VALID_TYPES.has(file.type)) {
      toast.error("PNG, JPEG, WebP, GIF のみ対応しています");
      return;
    }
    if (file.size > MAX_SIZE) {
      toast.error("画像は5MB以下にしてください");
      return;
    }

    setParsing(true);
    try {
      const tracks = await parseImageTracks(await fileToBase64(file), file.type);
      if (tracks.length === 0) {
        toast.error("トラックを読み取れませんでした");
        return;
      }
      onParsed(tracks, file.name);
    } catch {
      toast.error("画像の解析に失敗しました");
    } finally {
      setParsing(false);
      input.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="image-track-import">プレイリスト画像</Label>
      <Input
        id="image-track-import"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleFileChange}
        disabled={parsing}
      />
      <p className="text-xs text-muted-foreground">
        rekordbox, Serato 等のプレイリスト画面のスクリーンショット。AI
        で読み取るため、読み間違いがないか確認してください。
      </p>
      {parsing && <p className="text-sm text-muted-foreground">解析中...</p>}
    </div>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]!);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
