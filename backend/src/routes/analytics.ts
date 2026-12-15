import { Hono } from "hono";
import { GetCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { docClient, TABLES } from "../db/client";
import { authMiddleware } from "../middleware/auth";
import { aggregateTrackUsage, type TrackUsageInput } from "../analytics/trackUsage";
import { toViewRows, type ViewRowInput } from "../analytics/views";
import { aggregateLikes, type LikesInput } from "../analytics/likes";
import { z } from "zod/v4";
import { renameTracks } from "../analytics/trackRename";

export const analyticsRoute = new Hono();

// 自分のセットリスト横断で、曲ごとの使用回数を集計して返す（認証必須）。
analyticsRoute.get("/track-usage", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLES.setlists,
      IndexName: "gsi-userId",
      KeyConditionExpression: "userId = :uid",
      ExpressionAttributeValues: { ":uid": userId },
    })
  );

  const setlists = (result.Items ?? []) as TrackUsageInput[];
  return c.json(aggregateTrackUsage(setlists));
});

// 自分のセットリストごとの表示回数(PV)一覧を返す（認証必須）。
analyticsRoute.get("/views", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLES.setlists,
      IndexName: "gsi-userId",
      KeyConditionExpression: "userId = :uid",
      ExpressionAttributeValues: { ":uid": userId },
    })
  );

  const setlists = (result.Items ?? []) as ViewRowInput[];
  return c.json(toViewRows(setlists));
});

// 自分のセットリスト横断で、曲ごとのいいね数を集計して返す（認証必須）。
analyticsRoute.get("/likes", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLES.setlists,
      IndexName: "gsi-userId",
      KeyConditionExpression: "userId = :uid",
      ExpressionAttributeValues: { ":uid": userId },
    })
  );

  const setlists = (result.Items ?? []) as LikesInput[];
  return c.json(aggregateLikes(setlists));
});

// --- 分析画面からの曲データ修正・統合 ---
// 「fromTitle の曲を、自分の全セットリストで toTitle / toArtist に書き換える」1つの操作で、
// 1曲の修正（表記を直す）と2曲の統合（誤った方を正しい方の表記に揃える）の両方を賄う。

const MAX_TEXT = 200;
const renameSchema = z.object({
  fromTitle: z.string().trim().min(1).max(MAX_TEXT),
  toTitle: z.string().trim().min(1).max(MAX_TEXT),
  toArtist: z.string().trim().max(MAX_TEXT),
});

type StoredSetlist = {
  id: string;
  userId: string;
  name: string;
  status: string;
  updatedAt?: string;
  tracks?: { title?: string; artist?: string }[];
};

// GSI の Query は 1MB で打ち切られるため、LastEvaluatedKey を辿って全件読む。
async function queryAllMySetlists(userId: string): Promise<StoredSetlist[]> {
  const items: StoredSetlist[] = [];
  let lastKey: Record<string, unknown> | undefined;
  do {
    const page = await docClient.send(
      new QueryCommand({
        TableName: TABLES.setlists,
        IndexName: "gsi-userId",
        KeyConditionExpression: "userId = :uid",
        ExpressionAttributeValues: { ":uid": userId },
        ...(lastKey && { ExclusiveStartKey: lastKey }),
      })
    );
    items.push(...((page.Items ?? []) as StoredSetlist[]));
    lastKey = page.LastEvaluatedKey;
  } while (lastKey);
  return items;
}

function summarize(s: StoredSetlist) {
  return { id: s.id, name: s.name, status: s.status };
}

function validationError() {
  return {
    error: {
      code: "VALIDATION_ERROR",
      message: "fromTitle, toTitle and toArtist are required (max 200 chars)",
    },
  };
}

async function parseRenameBody(req: { json: () => Promise<unknown> }) {
  return renameSchema.safeParse(await req.json().catch(() => null));
}

// 書き換え対象になるセットリストを返すだけで、DB には書き込まない（確認ダイアログ用）。
analyticsRoute.post("/track-rename/preview", authMiddleware, async (c) => {
  const parsed = await parseRenameBody(c.req);
  if (!parsed.success) return c.json(validationError(), 400);
  const { fromTitle, toTitle, toArtist } = parsed.data;

  const setlists = await queryAllMySetlists(c.get("userId"));
  const targets = setlists.filter(
    (s) => renameTracks(s.tracks, fromTitle, { title: toTitle, artist: toArtist }).changed
  );
  return c.json({ setlists: targets.map(summarize) });
});

// 1セットリストずつ書き換える。各書き込みは
// - 強い整合性で読み直した最新の内容から tracks を作り直す（GSI の結果は古い可能性がある）
// - 所有者と updatedAt を条件にする（その間に編集画面から保存されていたら上書きしない）
// - SET するのは tracks と updatedAt だけ（いいね数・公開状態・名前などには触れない）
// 書き換えは冪等なので、競合したものは画面から再実行すればよい。
analyticsRoute.post("/track-rename", authMiddleware, async (c) => {
  const parsed = await parseRenameBody(c.req);
  if (!parsed.success) return c.json(validationError(), 400);
  const { fromTitle, toTitle, toArtist } = parsed.data;
  const to = { title: toTitle, artist: toArtist };
  const userId = c.get("userId");

  const candidates = (await queryAllMySetlists(userId)).filter(
    (s) => renameTracks(s.tracks, fromTitle, to).changed
  );

  const updated: ReturnType<typeof summarize>[] = [];
  const conflicts: ReturnType<typeof summarize>[] = [];

  for (const candidate of candidates) {
    const { Item } = await docClient.send(
      new GetCommand({
        TableName: TABLES.setlists,
        Key: { id: candidate.id },
        ConsistentRead: true,
      })
    );
    const fresh = Item as StoredSetlist | undefined;
    if (!fresh || fresh.userId !== userId) continue;

    const result = renameTracks(fresh.tracks, fromTitle, to);
    if (!result.changed) continue;

    const hasUpdatedAt = fresh.updatedAt !== undefined;
    try {
      await docClient.send(
        new UpdateCommand({
          TableName: TABLES.setlists,
          Key: { id: fresh.id },
          UpdateExpression: "SET tracks = :tracks, updatedAt = :now",
          ConditionExpression: hasUpdatedAt
            ? "userId = :uid AND updatedAt = :prev"
            : "userId = :uid AND attribute_not_exists(updatedAt)",
          ExpressionAttributeValues: {
            ":tracks": result.tracks,
            ":now": new Date().toISOString(),
            ":uid": userId,
            ...(hasUpdatedAt && { ":prev": fresh.updatedAt }),
          },
        })
      );
      updated.push(summarize(fresh));
    } catch (err) {
      if ((err as Error).name !== "ConditionalCheckFailedException") throw err;
      conflicts.push(summarize(fresh));
    }
  }

  return c.json({ updated, conflicts });
});
