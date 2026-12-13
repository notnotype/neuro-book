/**
 * 管理区精选板，依据 Spec `site/market-web` 的输出 17 与验收 5：
 * 四个槽位（含空位）；添加、移出、上下移、改编辑语（至多 40 个码位）；每次操作即时整表替换一次、操作排队串行、每次带上一次返回的修订号；
 * `review_stale` 时重读、丢弃排队中的操作并提示；满 4 个添加停用；已失效的项有标记。
 */

import type {Locator, Page} from "@playwright/test";

import {adminReady, buttonOf, featuredItem, inputOf} from "./admin-helpers";
import {expect, test} from "./fixtures";
import type {FakeAdmin} from "./fake-admin";

test.beforeEach(({fake}) => {
    fake.session = "admin";
});

const slotOf = (page: Page, id: string): Locator => page.locator(`[data-featured-id="${id}"]`);
const board = (page: Page): Locator => page.locator('[data-block="featured"]');
/** 板上有内容的槽位里的插件 id，按画面从上到下。 */
const idsOnBoard = (page: Page): Promise<Array<string | null>> => page.locator("[data-featured-id]").evaluateAll((slots) => slots.map((slot) => slot.getAttribute("data-featured-id")));
/** 搜索候选的“添加”按钮：值是插件 id，属性可能在按钮上，也可能在外层。 */
const addButton = (page: Page, id: string): Locator => page.locator(`button[data-featured-add="${id}"], [data-featured-add="${id}"] button`);
/** 假接口收到的整表替换请求。 */
const puts = (admin: FakeAdmin) => admin.writes.filter((write) => write.method === "PUT" && write.path === "/admin/featured").map((write) => write.body as {revision: number; items: Array<{pluginId: string; note?: string}>});
const putIds = (admin: FakeAdmin): string[][] => puts(admin).map((body) => body.items.map((entry) => entry.pluginId));

const A = "acme.outline";
const M = "muer.persona";
const L = "linyu.ink";

async function openBoard(page: Page): Promise<void> {
    await page.goto("/admin/featured");
    await adminReady(page, "featured");
    await expect(board(page)).toHaveAttribute("data-state", "ready");
}

async function search(page: Page, q: string): Promise<void> {
    await inputOf(page, "featured-search").fill(q);
    await buttonOf(page, "featured-search-submit").click();
}

test.describe("精选：槽位与添加（输出 17）", () => {
    test("一共四个槽位，有内容的按序号 0 到 3 排在前面，空位带 data-empty", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, "编辑语一", {displayName: "大纲卡片"}), featuredItem(M, null));
        await openBoard(page);
        await expect(page.locator("[data-featured-slot]")).toHaveCount(4);
        expect(await page.locator("[data-featured-slot]").evaluateAll((slots) => slots.map((slot) => slot.getAttribute("data-featured-slot")))).toEqual(["0", "1", "2", "3"]);
        await expect(page.locator("[data-featured-slot][data-empty]")).toHaveCount(2);
        expect(await idsOnBoard(page)).toEqual([A, M]);
        await expect(inputOf(slotOf(page, A), "featured-note")).toHaveValue("编辑语一");
        await expect(board(page)).toHaveAttribute("data-revision", "0");
        // 没有操作过，没有写请求；未满 4 个，没有“已满”提示。
        expect(admin.writes).toEqual([]);
        await expect(page.locator("[data-featured-full]")).toHaveCount(0);
    });

    test("搜索公开目录后点候选的“添加”：一次整表替换，带当前修订号，新项排在最后，修订号随响应更新", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, "编辑语一"), featuredItem(M, null));
        await openBoard(page);
        await search(page, "墨色");
        await expect(addButton(page, L)).toBeEnabled();
        await addButton(page, L).click();

        await expect(slotOf(page, L)).toBeVisible();
        expect(await idsOnBoard(page)).toEqual([A, M, L]);
        await expect(board(page)).toHaveAttribute("data-revision", "1");
        expect(putIds(admin)).toEqual([[A, M, L]]);
        expect(puts(admin)[0]!.revision).toBe(0);
        expect(puts(admin)[0]!.items[0]!.note).toBe("编辑语一");
        await expect(page.locator("[data-featured-slot][data-empty]")).toHaveCount(1);
    });

    test("满 4 个时“添加”停用并写“已满 4 个”，移出一个后恢复", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, null), featuredItem(M, null), featuredItem("qingyou.epub", null), featuredItem("acme.wordgoal", null));
        await openBoard(page);
        await expect(page.locator("[data-featured-slot][data-empty]")).toHaveCount(0);
        await expect(page.locator("[data-featured-full]")).toContainText("已满 4 个");
        await search(page, "墨色");
        await expect(addButton(page, L)).toBeDisabled();

        await buttonOf(slotOf(page, "acme.wordgoal"), "featured-remove").click();
        await expect(slotOf(page, "acme.wordgoal")).toHaveCount(0);
        await expect(page.locator("[data-featured-full]")).toHaveCount(0);
        await expect(addButton(page, L)).toBeEnabled();
        expect(putIds(admin)).toEqual([[A, M, "qingyou.epub"]]);
    });

    test("已失效的项（visible 为假）带“已失效”标记，别的项没有；失效项可以移出", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, null), featuredItem("ghost.gone", "旧推荐", {visible: false}));
        await openBoard(page);
        await expect(slotOf(page, "ghost.gone").locator("[data-featured-invalid]")).toBeVisible();
        await expect(slotOf(page, A).locator("[data-featured-invalid]")).toHaveCount(0);
        await expect(page.locator("[data-featured-invalid]")).toHaveCount(1);

        await buttonOf(slotOf(page, "ghost.gone"), "featured-remove").click();
        await expect(slotOf(page, "ghost.gone")).toHaveCount(0);
        expect(putIds(admin)).toEqual([[A]]);
    });
});

test.describe("精选：移出、换序、编辑语（输出 17）", () => {
    test("移出、下移、上移、改编辑语各提交一次，后一次带前一次返回的修订号", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, null), featuredItem(M, null), featuredItem(L, null));
        await openBoard(page);

        await buttonOf(slotOf(page, M), "featured-remove").click();
        await expect(board(page)).toHaveAttribute("data-revision", "1");
        expect(await idsOnBoard(page)).toEqual([A, L]);

        await buttonOf(slotOf(page, A), "featured-down").click();
        await expect(board(page)).toHaveAttribute("data-revision", "2");
        expect(await idsOnBoard(page)).toEqual([L, A]);

        await buttonOf(slotOf(page, A), "featured-up").click();
        await expect(board(page)).toHaveAttribute("data-revision", "3");
        expect(await idsOnBoard(page)).toEqual([A, L]);

        const note = inputOf(slotOf(page, A), "featured-note");
        await note.fill("新的编辑语");
        await note.blur();
        await expect(board(page)).toHaveAttribute("data-revision", "4");

        expect(putIds(admin)).toEqual([[A, L], [L, A], [A, L], [A, L]]);
        expect(puts(admin).map((body) => body.revision)).toEqual([0, 1, 2, 3]);
        expect(puts(admin)[3]!.items[0]!.note).toBe("新的编辑语");
        expect(admin.featured.map((entry) => entry.note)).toEqual(["新的编辑语", null]);
    });

    test("前一个提交还在途时排上的第二个操作排队等着，前一个返回后带它返回的修订号提交", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, null), featuredItem(M, null), featuredItem(L, null));
        await openBoard(page);
        const release = admin.holdFeaturedPut();

        await buttonOf(slotOf(page, M), "featured-remove").click();
        await buttonOf(slotOf(page, L), "featured-remove").click();
        release();

        await expect(board(page)).toHaveAttribute("data-revision", "2");
        expect(await idsOnBoard(page)).toEqual([A]);
        // 第二个若在第一个返回前就发出，会带着旧修订号撞上 review_stale（假接口按修订号核对），这里两次都成功且修订号接续。
        expect(puts(admin).map((body) => body.revision)).toEqual([0, 1]);
        expect(putIds(admin)).toEqual([[A, L], [A]]);
        await expect(page.locator("[data-featured-stale]")).toHaveCount(0);
    });

    test("编辑语按码位计：40 个码位（80 个 UTF-16 单元）照常提交，计数显示 40/40", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, null));
        await openBoard(page);
        const note = inputOf(slotOf(page, A), "featured-note");
        const forty = "😀".repeat(40);
        await note.fill(forty);
        await expect(slotOf(page, A).locator("[data-featured-count]")).toContainText("40");
        await note.blur();
        await expect(board(page)).toHaveAttribute("data-revision", "1");
        expect(puts(admin)[0]!.items[0]!.note).toBe(forty);
    });

    test("编辑语超过 40 个码位：不提交，计数显示超限；之后别的槽位的修改照常提交，且带的还是原来的编辑语", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, "编辑语一"), featuredItem(M, null));
        await openBoard(page);
        const noteA = inputOf(slotOf(page, A), "featured-note");
        await noteA.fill("字".repeat(41));
        await expect(slotOf(page, A).locator("[data-featured-count]")).toContainText("41");
        await noteA.blur();

        // 用一个走同一条队列、结果看得见的动作当屏障：它提交完，前面那次失焦若会提交，请求早已在它之前发出。
        const noteM = inputOf(slotOf(page, M), "featured-note");
        await noteM.fill("第二条");
        await noteM.blur();
        await expect(board(page)).toHaveAttribute("data-revision", "1");

        expect(puts(admin)).toHaveLength(1);
        expect(puts(admin)[0]!.items.map((entry) => entry.note)).toEqual(["编辑语一", "第二条"]);
        await expect(slotOf(page, A).locator("[data-featured-count]")).toContainText("41");
    });
});

test.describe("精选：别的管理员先改了（输出 17、验收 5）", () => {
    test("带旧修订号的提交输了：看到“别人先改了”，板重读成别人改后的内容，排队中的操作丢弃", async ({page, admin}) => {
        admin.featured.push(featuredItem(A, null), featuredItem(M, null), featuredItem(L, null));
        await openBoard(page);
        await expect(board(page)).toHaveAttribute("data-revision", "0");
        const release = admin.holdFeaturedPut();

        // 第一个操作在途（被扣住），第二个排在它后面。
        await buttonOf(slotOf(page, A), "featured-remove").click();
        await buttonOf(slotOf(page, L), "featured-remove").click();
        // 这时另一个管理员先把精选改成只剩 M，修订号加一。
        admin.featured = [featuredItem(M, "别人改的", {displayName: "人物透镜"})];
        admin.bumpFeatured();
        release();

        await expect(page.locator("[data-featured-stale]")).toBeVisible();
        await expect(board(page)).toHaveAttribute("data-revision", "1");
        expect(await idsOnBoard(page)).toEqual([M]);
        await expect(inputOf(slotOf(page, M), "featured-note")).toHaveValue("别人改的");

        // 屏障：重读之后做一次新的添加。丢弃的操作若被重放，它会排在这次添加之前，请求数就不是两次。
        await search(page, "墨色");
        await addButton(page, L).click();
        await expect(board(page)).toHaveAttribute("data-revision", "2");

        // 第一次是输掉的那个（删 A 后剩 M、L，带旧修订号 0），第二次是屏障（在别人改后的内容上加 L，带新修订号 1）；中间没有别的请求。
        expect(puts(admin).map((body) => body.revision)).toEqual([0, 1]);
        expect(putIds(admin)).toEqual([[M, L], [M, L]]);
        expect(puts(admin)[1]!.items[0]!.note).toBe("别人改的");
    });
});
