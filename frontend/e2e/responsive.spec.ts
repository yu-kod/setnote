import { test, expect, mockApi, signIn } from "./fixtures";
import type { Page } from "@playwright/test";
import {
  buildPdb,
  TABLE,
  trackRow,
  artistRow,
  historyPlaylistRow,
  historyEntryRow,
} from "../src/test-utils/rekordboxPdb";

/** 2曲の演奏履歴を1つだけ持つ export.pdb。 */
function demoExportPdb() {
  return buildPdb([
    {
      type: TABLE.tracks,
      pages: [
        {
          rows: [
            { bytes: trackRow({ id: 1, artistId: 10, title: "ロキ" }) },
            { bytes: trackRow({ id: 2, artistId: 10, title: "いーあるふぁんくらぶ" }) },
          ],
        },
      ],
    },
    { type: TABLE.artists, pages: [{ rows: [{ bytes: artistRow({ id: 10, name: "みきとP" }) }] }] },
    {
      type: TABLE.historyPlaylists,
      pages: [{ rows: [{ bytes: historyPlaylistRow({ id: 1, name: "HISTORY 001" }) }] }],
    },
    {
      type: TABLE.historyEntries,
      pages: [
        {
          rows: [
            { bytes: historyEntryRow({ trackId: 1, playlistId: 1, index: 1 }) },
            { bytes: historyEntryRow({ trackId: 2, playlistId: 1, index: 2 }) },
          ],
        },
      ],
    },
  ]);
}

/**
 * スマホ表示・PC表示でレイアウトが壊れていないことを確認する。
 * プロジェクト（mobile-small / mobile / desktop）ごとに同じテストが走る。
 */

/** 横方向にはみ出している量（px）。0 なら横スクロールは発生しない。 */
function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
}

/** 縦方向にはみ出している量（px）。0 なら1画面に収まっている。 */
function verticalOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollHeight - root.clientHeight;
  });
}

test.describe("横スクロールが発生しない", () => {
  const publicPages = [
    { path: "/", name: "トップ" },
    { path: "/login", name: "ログイン" },
    { path: "/signup", name: "新規登録" },
    { path: "/s/demo", name: "公開セットリスト" },
    { path: "/terms", name: "利用規約" },
  ];

  for (const { path, name } of publicPages) {
    test(name, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "setnote" })).toBeVisible();

      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test("ダッシュボード（管理者）", async ({ page }) => {
    await signIn(page, { admin: true });
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "ダッシュボード" })).toBeVisible();

    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe("ヘッダー", () => {
  // メニューが最も多くなる管理者ログイン時が、いちばん崩れやすい。
  test("ロゴとメニューが重ならない", async ({ page }) => {
    await signIn(page, { admin: true });
    await page.goto("/dashboard");

    const brand = page.locator("header a", { has: page.getByRole("heading", { name: "setnote" }) });
    const nav = page.locator("header nav");
    await expect(nav.getByRole("link", { name: "管理" })).toBeVisible();

    const brandBox = (await brand.boundingBox())!;
    const navBox = (await nav.boundingBox())!;

    const overlapsHorizontally =
      brandBox.x < navBox.x + navBox.width && navBox.x < brandBox.x + brandBox.width;
    const overlapsVertically =
      brandBox.y < navBox.y + navBox.height && navBox.y < brandBox.y + brandBox.height;

    expect(overlapsHorizontally && overlapsVertically).toBe(false);
  });

  test("メニューが画面の外に出ない", async ({ page }) => {
    await signIn(page, { admin: true });
    await page.goto("/dashboard");
    const nav = page.locator("header nav");
    await expect(nav.getByRole("link", { name: "管理" })).toBeVisible();

    const navBox = (await nav.boundingBox())!;
    const width = page.viewportSize()!.width;

    expect(navBox.x).toBeGreaterThanOrEqual(0);
    expect(navBox.x + navBox.width).toBeLessThanOrEqual(width);
  });
});

test.describe("公開ページの一覧表示", () => {
  // スクリーンショットで全曲を見渡すための表示なので、スクロールが出たら用をなさない。
  // 実際のセットリストに近い長さの曲名で確かめる（折り返しの限界は次のテストで見る）。
  test("20曲のセットが1画面に収まる", async ({ page }) => {
    await mockApi(page, { trackCount: 20, longTitles: false });
    await page.goto("/s/demo?view=list");
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    expect(await verticalOverflow(page)).toBeLessThanOrEqual(0);
  });

  // 行の高さを決め打ちにすると、折り返した行だけ中身が収まらず下の行と重なる。
  test("折り返した行の中身が行からはみ出さない", async ({ page }) => {
    await mockApi(page, { trackCount: 24 });
    await page.goto("/s/demo?view=list");
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    const overflowing = await page.evaluate(() =>
      [...document.querySelectorAll("ol > li")]
        .map((li, i) => {
          const row = li.getBoundingClientRect().height;
          const content = Math.max(
            ...[...li.querySelectorAll("div, span")].map((el) => (el as HTMLElement).scrollHeight)
          );
          return { n: i + 1, row, content };
        })
        .filter((r) => r.content > r.row + 0.5)
    );

    expect(overflowing).toEqual([]);
  });

  // 一覧表示はそのままスクリーンショットを撮るための表示なので、サイトの装飾は出さない。
  test("サイトのヘッダーとフッターを出さない", async ({ page }) => {
    await page.goto("/s/demo?view=list");
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await expect(page.locator("header")).toHaveCount(0);
    await expect(page.locator("footer")).toHaveCount(0);
  });
});

test.describe("公開ページの曲リストの揃い", () => {
  // サムネイルのない曲・BLEND の曲・桁の違う曲番号が混ざっても、曲名の書き出しが縦に揃うこと。
  const TRACKS = 12;

  /** 曲リスト内の、指定した文言の要素の左端（px）を全曲分返す。 */
  async function leftEdges(page: Page, label: (n: number) => string) {
    const list = page.locator("ol");
    const edges: number[] = [];
    for (let n = 1; n <= TRACKS; n++) {
      const box = await list.getByText(label(n), { exact: true }).boundingBox();
      edges.push(Math.round(box!.x));
    }
    return edges;
  }

  test("通常表示で曲名の開始位置が揃う", async ({ page }) => {
    await mockApi(page, { trackCount: TRACKS, longTitles: false, mixedLinks: true });
    await page.goto("/s/demo");

    expect(new Set(await leftEdges(page, (n) => `テスト楽曲 ${n}`)).size).toBe(1);
  });

  test("通常表示で作者名の開始位置が揃う", async ({ page }) => {
    await mockApi(page, { trackCount: TRACKS, longTitles: false, mixedLinks: true });
    await page.goto("/s/demo");

    expect(new Set(await leftEdges(page, (n) => `アーティスト ${n}`)).size).toBe(1);
  });

  test("一覧表示で曲名の開始位置が揃う", async ({ page }) => {
    await mockApi(page, { trackCount: TRACKS, longTitles: false, mixedLinks: true });
    await page.goto("/s/demo?view=list");
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    expect(new Set(await leftEdges(page, (n) => `テスト楽曲 ${n}`)).size).toBe(1);
  });
});

test.describe("編集画面の「まとめて取り込む」", () => {
  test("ダイアログが画面の幅に収まり、export.pdb の演奏履歴を取り込める", async ({ page }) => {
    await signIn(page);
    await page.goto("/setlists/demo/edit");
    await page.getByRole("button", { name: "まとめて取り込む" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("tab", { name: "プレイリスト" })).toBeVisible();
    const box = (await dialog.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);

    await dialog.getByRole("tab", { name: "演奏履歴" }).click();
    await dialog.getByLabel("rekordbox のファイル").setInputFiles({
      name: "export.pdb",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(demoExportPdb()),
    });
    await dialog.getByRole("button", { name: /HISTORY 001/ }).click();
    await expect(
      dialog.getByRole("list", { name: "取り込む曲" }).getByRole("listitem")
    ).toHaveCount(2);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    await dialog.getByRole("button", { name: "2曲を追加" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator('input[value="ロキ"]')).toHaveCount(1);
  });
});

test.describe("編集画面から共有までの導線", () => {
  test("共有ダイアログが画面に収まり、中身が枠からはみ出さない", async ({ page }) => {
    await signIn(page);
    await page.goto("/setlists/demo/edit");
    await page.getByRole("button", { name: "共有" }).click();
    const dialog = page.getByRole("dialog", { name: "共有" });
    // 開くときの拡大アニメーションが終わってから測る。
    await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

    const box = (await dialog.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("一覧表示を開き、戻るで編集画面に帰って来られる", async ({ page }) => {
    await signIn(page);
    await page.goto("/setlists/demo/edit");
    await page.getByRole("button", { name: "共有" }).click();
    await page.getByRole("link", { name: "一覧表示（スクショ用）" }).click();
    await page.getByRole("button", { name: "閉じる" }).click();
    await expect(page.locator("ol > li")).toHaveCount(12);

    await page.goBack();
    await expect(page.getByRole("button", { name: "共有" })).toBeVisible();
  });

  // 未保存のまま見に行っても、編集内容は端末に退避されていて戻ったときに復元できる。
  test("未保存の編集は、公開ページから戻ったあとに復元できる", async ({ page }) => {
    await signIn(page);
    await page.goto("/setlists/demo/edit");
    await page.getByLabel("セットリスト名").fill("書きかけの名前");
    await page.getByRole("button", { name: "共有" }).click();
    await page.getByRole("link", { name: "公開ページ" }).click();
    await expect(page.locator("ol > li")).toHaveCount(12);

    await page.goBack();
    await page.getByRole("button", { name: "復元する" }).click();
    await expect(page.getByLabel("セットリスト名")).toHaveValue("書きかけの名前");
  });
});
