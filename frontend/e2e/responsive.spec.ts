import { test, expect, mockApi, signIn } from "./fixtures";
import type { Page } from "@playwright/test";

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
