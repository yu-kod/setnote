import { Link } from "react-router-dom";
import { ChevronRight, Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Props = {
  id: string;
  publicUrl: string;
  postText: string;
  tracklistText: string;
  dirty: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnpublish: () => void;
  unpublishing: boolean;
};

const listClass = "divide-y overflow-hidden rounded-md border bg-card";
const rowClass =
  "flex w-full items-center gap-3 px-3 py-3 text-left text-sm font-medium transition-colors hover:bg-muted";
const iconClass = "size-4 shrink-0 text-muted-foreground";

// 公開後に使う操作（開く・コピー・非公開にする）をまとめ、編集画面にはボタンを1つだけ出す。
// 投稿の仕方（引用・ハッシュタグなど）は人によって違うので、X を直接開かずコピーまでにする。
export function ShareDialog({
  id,
  publicUrl,
  postText,
  tracklistText,
  dirty,
  open,
  onOpenChange,
  onUnpublish,
  unpublishing,
}: Props) {
  const copyItems = [
    { label: "URL", description: publicUrl, text: publicUrl },
    { label: "投稿文", description: "名前・イベント・日付・URL", text: postText },
    { label: "曲順", description: "曲名と作者名の一覧・URL", text: tracklistText },
  ];

  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text);
    toast.success(`${label}をコピーしました`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Share2 aria-hidden="true" />
          共有
        </Button>
      </DialogTrigger>
      {/* 列幅の下限を外さないと、狭い画面で長い説明文が枠を押し広げる。 */}
      <DialogContent className="grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>共有</DialogTitle>
          <DialogDescription className={dirty ? undefined : "sr-only"}>
            {dirty
              ? "未保存の変更は公開ページに反映されていません"
              : "公開中のセットリストを開いたり、共有用にコピーしたりできます"}
          </DialogDescription>
        </DialogHeader>

        <section aria-labelledby="share-open" className="space-y-2">
          <h3 id="share-open" className="text-xs text-muted-foreground">
            開く
          </h3>
          {/* 同じタブで移動し、ブラウザの戻るで編集画面に帰って来られるようにする。 */}
          <div className={listClass}>
            <Link to={`/s/${id}`} className={rowClass}>
              <span className="flex-1">公開ページ</span>
              <ChevronRight aria-hidden="true" className={iconClass} />
            </Link>
            <Link to={`/s/${id}?view=list`} className={rowClass}>
              <span className="flex-1">一覧表示（スクショ用）</span>
              <ChevronRight aria-hidden="true" className={iconClass} />
            </Link>
          </div>
        </section>

        <section aria-labelledby="share-copy" className="space-y-2">
          <h3 id="share-copy" className="text-xs text-muted-foreground">
            コピー
          </h3>
          <div className={listClass}>
            {copyItems.map(({ label, description, text }) => (
              <button
                key={label}
                type="button"
                onClick={() => copy(label, text)}
                className={rowClass}
              >
                <span className="min-w-0 flex-1">
                  <span className="block">{label}</span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {description}
                  </span>
                </span>
                <Copy aria-hidden="true" className={iconClass} />
              </button>
            ))}
          </div>
        </section>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={onUnpublish}
          disabled={unpublishing}
        >
          {unpublishing ? "処理中..." : "非公開にする"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
