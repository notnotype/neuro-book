/**
 * 用户中心 `/me/*` 的黑盒场景，依据 Spec `site/novels` 的输出 20 到 24：
 * 登录门槛与五节切换、资料页计数、书架（移出、加入、失败回滚、`shelf_full`）、阅读历史（移除、清空、先问服务端）、我的评论、
 * 设置页的笔名与简介、390 宽不溢出，以及两台设备（两个浏览器上下文）经同一份假服务端数据同步阅读位置与删除。
 * 假接口在 `fake-api.ts`：账号数据（书架、阅读位置、删除标记）放在 `fake.account`，两个上下文共用同一份才有“跨设备”。
 */

import type {Browser, Page} from "@playwright/test";

import {fakeNovels, type FakeNovels} from "./fake-api";
import {expect, test} from "./fixtures";

const HOUR_MS = 60 * 60 * 1000;
const POSITION_PREFIX = "nb-site-novels.reading-pos:";
const API = "/api/novels/v1";

const SECTIONS = ["profile", "shelf", "history", "comments", "settings"] as const;

/** 过渡进行中页面上有两份内容；先看到目标内容，再等它落定。 */
async function arrived(page: Page, selector: string): Promise<void> {
    await expect(page.locator(selector).first()).toBeVisible();
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
}

const overflows = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

/** 打开用户中心的一节并等它出现、落定。 */
async function openMe(page: Page, section: (typeof SECTIONS)[number]): Promise<void> {
    await page.goto(`/me/${section}`);
    await expect(page.locator("[data-me-page]")).toHaveAttribute("data-me-current", section);
    await arrived(page, `[data-me-section="${section}"]`);
}

/** 书架、历史、评论三节的行都出齐（骨架过去）。 */
const rowsOf = (page: Page) => page.locator("[data-me-rows] [data-me-row]");
const statusOf = (page: Page, section: string) => page.locator(`[data-me-section="${section}"] [data-me-status]`);

/** 假服务端里预置一条阅读位置。 */
function seedPosition(fake: FakeNovels, workId: string, chapterId: string, agoMs: number): void {
    fake.account.positions.set(workId, {workId, chapterId, paragraphKey: null, blockIndex: null, updatedAt: Date.now() - agoMs});
}

const localPositionKeys = (page: Page): Promise<string[]> =>
    page.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).sort(), POSITION_PREFIX);

const localChapter = (page: Page, workId: string): Promise<string | null> =>
    page.evaluate(
        ([prefix, id]) => {
            const raw = localStorage.getItem(`${prefix}${id}`);
            return raw === null ? null : (JSON.parse(raw) as {chapterId: string}).chapterId;
        },
        [POSITION_PREFIX, workId] as const,
    );

const requestCount = (fake: FakeNovels, call: string): number => fake.requests.filter((request) => request.startsWith(call)).length;

test.describe("登录门槛、五节与资料页", () => {
    test("未登录访问 /me/*：整页跳登录并带回当前地址，不画任何一节", async ({page, fake}) => {
        for (const section of ["shelf", "settings"] as const) {
            await page.goto(`/me/${section}`);
            await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent(`/me/${section}`)}`);
        }
        expect(fake.requests.filter((request) => request.includes(`${API}/me/`)), "没登录不取任何一节的数据").toEqual([]);
    });

    test("/me 重定向到 /me/profile；左栏五节切换时地址与当前节跟着变，当前项被标出", async ({page, fake}) => {
        fake.session = "user";
        await page.goto("/me");
        await expect(page).toHaveURL("/me/profile");
        await arrived(page, '[data-me-section="profile"]');
        await expect(page.locator("[data-me-rail] [data-me-nav]")).toHaveCount(5);

        for (const section of ["shelf", "history", "comments", "settings", "profile"] as const) {
            await page.locator(`[data-me-nav="${section}"]`).click();
            await expect(page).toHaveURL(`/me/${section}`);
            await expect(page.locator("[data-me-page]")).toHaveAttribute("data-me-current", section);
            await arrived(page, `[data-me-section="${section}"]`);
            await expect(page.locator(`[data-me-nav="${section}"]`)).toHaveAttribute("aria-current", "page");
            await expect(page.locator('[data-me-nav][aria-current="page"]')).toHaveCount(1);
        }
        // 换节时左栏是同一个节点：不整页重建，进页时取的计数只取一次。
        expect(requestCount(fake, `GET ${API}/me/summary`)).toBe(1);
    });

    test("资料页：显示名、用户名与角色；四个计数来自 /me/summary，点计数进对应的一节", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        fake.seedBookshelf(["w_1", "w_2", "w_3"]);
        seedPosition(fake, "w_1", "c_1", HOUR_MS);
        seedPosition(fake, "w_2", "c_2", 2 * HOUR_MS);
        fake.seedComment({targetType: "work", authorId: 2, body: "读完了，很喜欢。"});
        fake.seedComment({targetType: "work", authorId: 3, body: "别人的评论不计入。"});
        fake.seedComment({targetType: "work", authorId: 2, body: "我删掉的评论不计入。", state: "deleted"});
        await openMe(page, "profile");

        await expect(page.locator("[data-me-display-name]")).toHaveText("读者甲");
        await expect(page.locator("[data-me-account-meta]")).toHaveText("@reader_jia · 读者");
        await expect(page.locator('[data-me-stat="shelf"]')).toHaveText(/^3\s*书架$/u);
        await expect(page.locator('[data-me-stat="reading"]')).toHaveText(/^2\s*在读$/u);
        await expect(page.locator('[data-me-stat="comments"]')).toHaveText(/^1\s*评论$/u);
        // 读者没有公开作品。
        await expect(page.locator('[data-me-stat="works"]')).toHaveText(/^0\s*公开作品$/u);

        await page.locator('[data-me-stat="shelf"]').click();
        await expect(page).toHaveURL("/me/shelf");
        await arrived(page, '[data-me-section="shelf"]');
    });

    test("资料页计数取不到时给提示与重试，重试后补上", async ({page, fake}) => {
        fake.session = "user";
        fake.seedBookshelf(["w_1"]);
        // 第一次 summary 回 503：借 `page.route` 先挡一次，放行后交回假接口。
        let blocked = true;
        await page.route(`**${API}/me/summary`, (route) => {
            if (!blocked) return route.fallback();
            blocked = false;
            return route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: "unavailable", message: ""})});
        });
        await openMe(page, "profile");
        await expect(page.locator("[data-me-counts-failed]")).toBeVisible();
        await page.locator("[data-me-counts-retry]").click();
        await expect(page.locator("[data-me-counts-failed]")).toHaveCount(0);
        await expect(page.locator('[data-me-stat="shelf"]')).toHaveText(/^1\s*书架$/u);
    });
});

test.describe("书架（输出 20）", () => {
    test("列表按加入时间倒序；读过且有新章的标“有更新”，已完结标“已完结”，没读过的不标；点书名进作品页", async ({page, fake}) => {
        fake.session = "user";
        // w_4 是已完结（下标 3）；w_1 读到第 1 章而已发布 2 章；w_2 没有阅读位置。
        fake.seedBookshelf(["w_2", "w_1", "w_4"]);
        seedPosition(fake, "w_1", "c_1", HOUR_MS);
        await openMe(page, "shelf");
        await expect(rowsOf(page)).toHaveCount(3);

        await expect(rowsOf(page).locator("[data-me-row-link]")).toHaveText(["渡口来信", "青灯录", "纸上王国"]);
        await expect(page.locator("[data-me-count]")).toHaveText("共 3 部");
        await expect(page.locator('[data-me-work="w_1"] [data-me-badge]')).toHaveText("有更新");
        await expect(page.locator('[data-me-work="w_4"] [data-me-badge]')).toHaveText("已完结");
        await expect(page.locator('[data-me-work="w_2"] [data-me-badge]')).toHaveCount(0);

        await page.locator('[data-me-work="w_1"] [data-me-row-link]').click();
        await expect(page).toHaveURL("/novels/w_1");
    });

    test("移出：条目马上消失、请求发出、计数跟上；服务端失败时放回原位并提示，书架不变", async ({page, fake}) => {
        fake.session = "user";
        fake.seedBookshelf(["w_1", "w_2", "w_3"]);
        await openMe(page, "shelf");
        await expect(rowsOf(page)).toHaveCount(3);

        await page.locator('[data-me-work="w_2"] [data-me-remove]').click();
        await expect(page.locator('[data-me-work="w_2"]')).toHaveCount(0);
        await expect(statusOf(page, "shelf")).toHaveText("已把《渡口来信》移出书架");
        expect([...fake.account.bookshelf.keys()].sort()).toEqual(["w_1", "w_3"]);
        expect(fake.writes).toContainEqual({method: "DELETE", path: "/me/bookshelf/w_2", body: null});
        await expect(page.locator("[data-me-count]")).toHaveText("共 2 部");

        // 失败：条目放回原来的位置（中间那一行回到第一与第三之间），服务端没动。
        fake.fail.shelfWrite = true;
        await page.locator('[data-me-work="w_1"] [data-me-remove]').click();
        await expect(statusOf(page, "shelf")).toContainText("《青灯录》没有移出书架：服务暂时不可用");
        await expect(rowsOf(page).locator("[data-me-row-link]")).toHaveText(["青灯录", "雾港纪事"]);
        expect([...fake.account.bookshelf.keys()].sort()).toEqual(["w_1", "w_3"]);
    });

    test("空书架给空态与“去书库逛逛”；分页时“加载更多”追加下一页，没有更多后按钮消失", async ({page, fake}) => {
        fake.session = "user";
        await openMe(page, "shelf");
        await expect(page.locator("[data-me-empty]")).toBeVisible();
        await page.locator("[data-me-browse]").click();
        await expect(page).toHaveURL("/");

        fake.seedBookshelf(["w_1", "w_2", "w_3", "w_4", "w_5"]);
        fake.pageSize = 2;
        await openMe(page, "shelf");
        await expect(rowsOf(page)).toHaveCount(2);
        await page.locator("[data-me-more]").click();
        await expect(rowsOf(page)).toHaveCount(4);
        await page.locator("[data-me-more]").click();
        await expect(rowsOf(page)).toHaveCount(5);
        await expect(page.locator("[data-me-more]")).toHaveCount(0);
        await expect(rowsOf(page).locator("[data-me-row-link]")).toHaveText(["青灯录", "渡口来信", "雾港纪事", "纸上王国", "长夜与盐"]);
    });

    test("列表请求失败给错误与重试，重试后恢复", async ({page, fake}) => {
        fake.session = "user";
        fake.seedBookshelf(["w_1"]);
        let blocked = true;
        await page.route(/\/api\/novels\/v1\/me\/bookshelf\?/u, (route) => {
            if (!blocked) return route.fallback();
            blocked = false;
            return route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: "unavailable", message: ""})});
        });
        await openMe(page, "shelf");
        await expect(page.locator("[data-me-failed]")).toBeVisible();
        await page.locator("[data-me-retry]").click();
        await expect(rowsOf(page)).toHaveCount(1);
    });

    test("详情页加入与移出书架：乐观更新、服务端记下；失败回滚并提示；满了提示上限", async ({page, fake}) => {
        fake.session = "user";
        await page.goto("/novels/w_1");
        const button = page.locator('[data-work-action="shelf"]');
        await expect(button).toHaveAttribute("data-work-shelf", "out");

        await button.click();
        await expect(button).toHaveAttribute("data-work-shelf", "in");
        await expect(page.locator("[data-work-shelf-status]")).toHaveText("已加入书架");
        expect([...fake.account.bookshelf.keys()]).toEqual(["w_1"]);
        expect(fake.writes).toContainEqual({method: "PUT", path: "/me/bookshelf/w_1", body: null});

        await button.click();
        await expect(button).toHaveAttribute("data-work-shelf", "out");
        await expect(page.locator("[data-work-shelf-status]")).toHaveText("已移出书架");
        expect(fake.account.bookshelf.size).toBe(0);

        // 写入失败：按钮回到点之前的状态，书架不变。
        fake.fail.shelfWrite = true;
        await button.click();
        await expect(page.locator("[data-work-shelf-status]")).toContainText("书架没有更新：服务暂时不可用");
        await expect(button).toHaveAttribute("data-work-shelf", "out");
        expect(fake.account.bookshelf.size).toBe(0);

        // 书架满了（409 shelf_full）：同样回滚，提示里写明上限。
        fake.fail.shelfWrite = false;
        fake.shelfFull = true;
        await button.click();
        await expect(page.locator("[data-work-shelf-status]")).toContainText("书架已满（最多 500 部）");
        await expect(button).toHaveAttribute("data-work-shelf", "out");
        expect(fake.account.bookshelf.size).toBe(0);
    });

    test("游客点“加入书架”走登录并带回当前页，不碰书架接口", async ({page, fake}) => {
        await page.goto("/novels/w_1");
        const button = page.locator('[data-work-action="shelf"]');
        await expect(button).toBeVisible();
        await button.click();
        await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent("/novels/w_1")}`);
        expect(fake.requests.filter((request) => request.includes(`${API}/me/`))).toEqual([]);
    });
});

test.describe("阅读历史（输出 21、22）", () => {
    test("列表按最近阅读倒序，行里是书名与读到的章；点行进那一章", async ({page, fake}) => {
        fake.session = "user";
        seedPosition(fake, "w_2", "c_1", 5 * HOUR_MS);
        seedPosition(fake, "w_1", "c_2", HOUR_MS);
        await openMe(page, "history");
        await expect(rowsOf(page)).toHaveCount(2);

        await expect(rowsOf(page).locator("[data-me-row-link]")).toHaveText(["青灯录", "渡口来信"]);
        await expect(page.locator('[data-me-work="w_1"]')).toContainText("读到 第二章 渡口");
        await expect(page.locator('[data-me-work="w_2"]')).toContainText("读到 第一章 雾起");
        await expect(page.locator("[data-me-count]")).toHaveText("共 2 部");

        await page.locator('[data-me-work="w_1"] [data-me-row-link]').click();
        await expect(page).toHaveURL("/novels/w_1/chapters/c_2");
    });

    test("移除一条：先调服务端，成功后本机存档与列表一起去掉；失败时提示失败、列表与本机都不动", async ({page, fake}) => {
        fake.session = "user";
        seedPosition(fake, "w_1", "c_2", HOUR_MS);
        seedPosition(fake, "w_2", "c_1", 2 * HOUR_MS);
        await openMe(page, "history");
        await expect(rowsOf(page)).toHaveCount(2);
        // 会话确认后的同步拉取把服务端记录写进本机；等它落地再删，否则“本机不动”断言空过。
        await expect.poll(() => localPositionKeys(page)).toEqual([`${POSITION_PREFIX}w_1`, `${POSITION_PREFIX}w_2`]);

        fake.fail.historyDelete = true;
        await page.locator('[data-me-work="w_1"] [data-me-remove]').click();
        await expect(statusOf(page, "history")).toContainText("《青灯录》的阅读历史没有移除：服务暂时不可用");
        await expect(rowsOf(page)).toHaveCount(2);
        expect(await localPositionKeys(page)).toEqual([`${POSITION_PREFIX}w_1`, `${POSITION_PREFIX}w_2`]);
        expect([...fake.account.positions.keys()].sort()).toEqual(["w_1", "w_2"]);

        fake.fail.historyDelete = false;
        await page.locator('[data-me-work="w_1"] [data-me-remove]').click();
        await expect(page.locator('[data-me-work="w_1"]')).toHaveCount(0);
        await expect(statusOf(page, "history")).toHaveText("已移除《青灯录》的阅读历史");
        await expect(page.locator("[data-me-count]")).toHaveText("共 1 部");
        expect(await localPositionKeys(page)).toEqual([`${POSITION_PREFIX}w_2`]);
        expect([...fake.account.positions.keys()]).toEqual(["w_2"]);
        expect(fake.writes).toContainEqual({method: "DELETE", path: "/me/reading-positions/w_1", body: null});
    });

    test("清空历史：确认框里先问服务端；失败留在框里显示原因、什么都不删；成功后列表变空态、本机存档清光", async ({page, fake}) => {
        fake.session = "user";
        seedPosition(fake, "w_1", "c_2", HOUR_MS);
        seedPosition(fake, "w_2", "c_1", 2 * HOUR_MS);
        await openMe(page, "history");
        await expect(rowsOf(page)).toHaveCount(2);
        await expect.poll(() => localPositionKeys(page)).toHaveLength(2);

        fake.fail.historyDelete = true;
        await page.locator("[data-me-clear]").click();
        await page.locator("[data-alert-confirm]").click();
        await expect(page.locator("[data-alert-failure]")).toContainText("服务暂时不可用");
        await expect(rowsOf(page)).toHaveCount(2);
        expect(await localPositionKeys(page)).toHaveLength(2);
        expect(fake.account.positions.size).toBe(2);

        fake.fail.historyDelete = false;
        await page.locator("[data-alert-confirm]").click();
        await expect(page.locator("[data-me-empty]")).toBeVisible();
        await expect(statusOf(page, "history")).toHaveText("已清空阅读历史");
        expect(await localPositionKeys(page)).toEqual([]);
        expect(fake.account.positions.size).toBe(0);
        expect(fake.writes).toContainEqual({method: "DELETE", path: "/me/reading-positions", body: null});
    });
});

test.describe("我的评论（输出 22）", () => {
    test("只列自己发的、仍可见的评论与回复，新的在前；段评带原文引文，回复有标记；点行进对应章或作品页", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        const work = fake.seedComment({targetType: "work", authorId: 2, body: "整部都很好。"});
        fake.seedComment({targetType: "work", authorId: 3, parentId: work, replyToCommentId: work, body: "别人的回复不算我的。"});
        fake.seedComment({targetType: "chapter", chapterId: "c_1", authorId: 2, body: "这一章的开头很稳。"});
        fake.seedComment({targetType: "paragraph", chapterId: "c_1", paragraphKey: "p_1", authorId: 2, body: "这一段没有钟的设定很妙。"});
        fake.seedComment({targetType: "work", authorId: 2, parentId: work, replyToCommentId: work, body: "补一句：再读一遍更好。"});
        fake.seedComment({targetType: "work", authorId: 2, body: "我自己删掉的。", state: "deleted"});
        fake.seedComment({targetType: "work", authorId: 2, body: "被作者隐藏的。", state: "hidden"});
        await openMe(page, "comments");

        await expect(page.locator("[data-me-count]")).toHaveText("共 4 条");
        await expect(page.locator("[data-me-section='comments'] [data-me-comment]")).toHaveCount(4);
        // 发表时间倒序：最后发的回复在最前，作品主楼在最后。
        await expect(page.locator("[data-me-text]")).toHaveText(["补一句：再读一遍更好。", "这一段没有钟的设定很妙。", "这一章的开头很稳。", "整部都很好。"]);
        await expect(page.locator("[data-me-reply]")).toHaveCount(1);
        await expect(page.locator("[data-me-comment][data-me-reply] [data-me-reply-badge]")).toHaveText("回复");
        // 只有段评带引文，是发表时存下的原文开头。
        await expect(page.locator("[data-me-quote]")).toHaveCount(1);
        await expect(page.locator("[data-me-quote]")).toContainText("城里没有钟");
        await expect(page.locator("[data-me-section='comments']")).not.toContainText("别人的回复不算我的");
        await expect(page.locator("[data-me-section='comments']")).not.toContainText("我自己删掉的");
        await expect(page.locator("[data-me-section='comments']")).not.toContainText("被作者隐藏的");

        await page.locator("[data-me-comment='cmt_3'] [data-me-row-link]").click();
        await expect(page).toHaveURL("/novels/w_1/chapters/c_1");
        await page.goBack();
        await arrived(page, '[data-me-section="comments"]');
        await page.locator("[data-me-comment='cmt_1'] [data-me-row-link]").click();
        await expect(page).toHaveURL("/novels/w_1");
    });

    test("没有评论给空态；分页“加载更多”追加", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        await openMe(page, "comments");
        await expect(page.locator("[data-me-empty]")).toBeVisible();

        for (const body of ["一", "二", "三"]) fake.seedComment({targetType: "work", authorId: 2, body: `第${body}条`});
        fake.pageSize = 2;
        await openMe(page, "comments");
        await expect(page.locator("[data-me-comment]")).toHaveCount(2);
        await page.locator("[data-me-more]").click();
        await expect(page.locator("[data-me-comment]")).toHaveCount(3);
        await expect(page.locator("[data-me-more]")).toHaveCount(0);
    });
});

test.describe("设置页的作者资料（输出 23）", () => {
    test("笔名与简介保存：请求只带这两项、保存后重开页预填新值；作者主页与书目里的作者名随之变；清掉笔名回到显示名", async ({page, fake}) => {
        fake.session = "user";
        await openMe(page, "settings");
        const form = page.locator("[data-me-author-form]");
        await expect(form).toBeVisible();
        // 没设笔名：输入框是空的，占位是账号显示名；没改过时保存与还原都不可点。
        await expect(page.locator("[data-me-pen-name]")).toHaveValue("");
        await expect(page.locator("[data-me-pen-name]")).toHaveAttribute("placeholder", "林青");
        await expect(page.locator("[data-me-save]")).toBeDisabled();
        await expect(page.locator("[data-me-revert]")).toBeDisabled();

        await page.locator("[data-me-pen-name]").fill("  夜航人 ");
        await page.locator("[data-me-bio]").fill("写雾与灯。");
        await expect(page.locator("[data-me-save]")).toBeEnabled();
        await page.locator("[data-me-save]").click();
        await expect(page.locator('[data-me-section="settings"] [data-me-status]')).toHaveText("已保存");
        expect(fake.writes.filter((write) => write.method === "PATCH")).toEqual([{method: "PATCH", path: "/me/author-profile", body: {penName: "夜航人", bio: "写雾与灯。"}}]);
        expect({penName: fake.account.penName, bio: fake.account.bio}).toEqual({penName: "夜航人", bio: "写雾与灯。"});
        await expect(page.locator("[data-me-pen-name]")).toHaveValue("夜航人");
        await expect(page.locator("[data-me-save]")).toBeDisabled();

        // 重开页：预填的是 `GET /me` 的 author。
        await openMe(page, "settings");
        await expect(page.locator("[data-me-pen-name]")).toHaveValue("夜航人");
        await expect(page.locator("[data-me-bio]")).toHaveValue("写雾与灯。");

        // 作者主页的页头与书目里的作者名都是笔名。
        await page.locator("[data-me-homepage-link]").click();
        await expect(page).toHaveURL("/authors/linqing");
        await expect(page.locator("[data-author-name]")).toHaveText("夜航人");
        await expect(page.locator("[data-author-bio]")).toHaveText("写雾与灯。");
        // 首页书目卡上的作者名也是笔名。
        await page.goto("/");
        await expect(page.locator('[data-work-card="w_1"] [data-discover-field="author"]')).toContainText("夜航人");

        // 清掉笔名：保存的是 null，对外名回到账号显示名。
        await openMe(page, "settings");
        await page.locator("[data-me-pen-name]").fill("");
        await page.locator("[data-me-save]").click();
        await expect(page.locator('[data-me-section="settings"] [data-me-status]')).toHaveText("已保存");
        expect(fake.writes.filter((write) => write.method === "PATCH").at(-1)?.body).toEqual({penName: null, bio: "写雾与灯。"});
        await page.goto("/authors/linqing");
        await expect(page.locator("[data-author-name]")).toHaveText("林青");
    });

    test("还原回到服务端那一份；超长在输入处提示且不能保存；保存失败提示原因、服务端不变", async ({page, fake}) => {
        fake.session = "user";
        fake.account.penName = "旧笔名";
        fake.account.bio = "旧简介";
        await openMe(page, "settings");
        await expect(page.locator("[data-me-pen-name]")).toHaveValue("旧笔名");

        await page.locator("[data-me-pen-name]").fill("改了又不想要");
        await page.locator("[data-me-bio]").fill("也改了");
        await page.locator("[data-me-revert]").click();
        await expect(page.locator("[data-me-pen-name]")).toHaveValue("旧笔名");
        await expect(page.locator("[data-me-bio]")).toHaveValue("旧简介");
        await expect(page.locator("[data-me-save]")).toBeDisabled();

        // 笔名最多 24 个码点：25 个字时保存不可点，页上有说明。
        await page.locator("[data-me-pen-name]").fill("字".repeat(25));
        await expect(page.locator("[data-me-save]")).toBeDisabled();
        await expect(page.locator('[data-me-section="settings"]')).toContainText("笔名最多 24 个字");

        fake.fail.authorSave = true;
        await page.locator("[data-me-pen-name]").fill("新笔名");
        await page.locator("[data-me-save]").click();
        await expect(page.locator('[data-me-section="settings"] [data-me-status]')).toHaveText("服务暂时不可用，请稍后重试。");
        expect(fake.account.penName).toBe("旧笔名");
        // 失败后输入还在、能再试。
        await expect(page.locator("[data-me-pen-name]")).toHaveValue("新笔名");
        await expect(page.locator("[data-me-save]")).toBeEnabled();
    });

    test("读者（没有公开作品）的作者资料卡里没有主页链接", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        await openMe(page, "settings");
        await expect(page.locator("[data-me-author-form]")).toBeVisible();
        await expect(page.locator("[data-me-homepage]")).toHaveCount(0);
    });
});

test.describe("窄屏（390 宽）", () => {
    test.use({viewport: {width: 390, height: 844}});

    test("五节都不横向溢出；分节标签收成顶栏下的横条，点标签换节", async ({page, fake}) => {
        fake.session = "user";
        fake.seedBookshelf(["w_1", "w_2"]);
        seedPosition(fake, "w_1", "c_2", HOUR_MS);
        fake.seedComment({targetType: "paragraph", chapterId: "c_1", paragraphKey: "p_1", authorId: 1, body: "窄屏下一条不短的评论文字，用来看换行不会撑出横向滚动。".repeat(2)});
        for (const section of SECTIONS) {
            await openMe(page, section);
            if (section !== "profile" && section !== "settings") await expect(rowsOf(page).first()).toBeVisible();
            if (section === "settings") await expect(page.locator("[data-me-author-form]")).toBeVisible();
            expect({section, overflows: await overflows(page)}).toEqual({section, overflows: false});
        }

        // 横条：五个标签都在横条里，当前项在屏内；点一个换节。
        const rail = page.locator("[data-me-rail]");
        await expect(rail.locator("[data-me-nav]")).toHaveCount(5);
        await page.locator('[data-me-nav="history"]').click();
        await expect(page).toHaveURL("/me/history");
        await arrived(page, '[data-me-section="history"]');
        const box = (await page.locator('[data-me-nav="history"]').boundingBox())!;
        expect(box.x, "当前标签在屏内").toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.width, "当前标签在屏内").toBeLessThanOrEqual(390.5);
        expect(await overflows(page)).toBe(false);
    });
});

test.describe("站点外壳里的入口（输出 15、20）", () => {
    test("桌面：顶栏有书架图标去 /me/shelf，没有底部标签栏；账号菜单里有“用户中心”与“阅读历史”", async ({page, fake}) => {
        fake.session = "user";
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-novels-tabs]")).toBeHidden();
        await page.locator("[data-novels-shelf]").click();
        await expect(page).toHaveURL("/me/shelf");
        await arrived(page, '[data-me-section="shelf"]');

        await page.locator("[data-nb-site-avatar-menu]").click();
        await page.getByRole("menuitem", {name: "阅读历史"}).click();
        await expect(page).toHaveURL("/me/history");
        await arrived(page, '[data-me-section="history"]');
        await page.locator("[data-nb-site-avatar-menu]").click();
        await page.getByRole("menuitem", {name: "用户中心", exact: true}).click();
        await expect(page).toHaveURL("/me/profile");
    });

    test("游客点顶栏书架图标：到 /me/shelf 后走登录并带回", async ({page}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await page.locator("[data-novels-shelf]").click();
        await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent("/me/shelf")}`);
    });
});

test.describe("手机底部标签栏（390 宽）", () => {
    test.use({viewport: {width: 390, height: 844}});

    test("首页、书架、我的三格：当前格带 aria-current，点格换页；顶栏上的书架图标收起；阅读页没有标签栏", async ({page, fake}) => {
        fake.session = "user";
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        const tabs = page.locator("[data-novels-tabs]");
        await expect(tabs).toBeVisible();
        await expect(page.locator("[data-novels-shelf]")).toBeHidden();
        await expect(tabs.locator('[data-novels-tab="home"]')).toHaveAttribute("aria-current", "page");
        // 栏贴着视口底边。
        const bottom = (await tabs.boundingBox())!;
        expect(Math.abs(bottom.y + bottom.height - 844), "标签栏贴底").toBeLessThanOrEqual(1);

        await tabs.locator('[data-novels-tab="shelf"]').click();
        await expect(page).toHaveURL("/me/shelf");
        await arrived(page, '[data-me-section="shelf"]');
        await expect(tabs.locator('[data-novels-tab="shelf"]')).toHaveAttribute("aria-current", "page");
        await expect(tabs.locator("[aria-current]")).toHaveCount(1);

        await tabs.locator('[data-novels-tab="me"]').click();
        await expect(page).toHaveURL("/me/profile");
        await arrived(page, '[data-me-section="profile"]');
        await expect(tabs.locator('[data-novels-tab="me"]')).toHaveAttribute("aria-current", "page");
        expect(await overflows(page)).toBe(false);

        await tabs.locator('[data-novels-tab="home"]').click();
        await expect(page).toHaveURL("/");

        await page.goto("/novels/w_1/chapters/c_1");
        await expect(page.locator("[data-reader-root]")).toBeVisible();
        await expect(page.locator("[data-novels-tabs]")).toHaveCount(0);
    });

    test("游客点书架与我的格：直接去登录并带回目标页，不先进 /me；点首页格照常", async ({page, fake}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await page.locator('[data-novels-tab="shelf"]').click();
        await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent("/me/shelf")}`);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await page.locator('[data-novels-tab="me"]').click();
        await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent("/me/profile")}`);
        expect(fake.requests.filter((request) => request.includes(`${API}/me/`))).toEqual([]);
    });
});

// ---- 跨设备同步（输出 21、24） ----

/** 新开一个浏览器上下文当“另一台设备”：同一份假服务端账号数据，各自的本机存储与会话。 */
async function openDevice(browser: Browser, baseURL: string | undefined, account: FakeNovels["account"]): Promise<{page: Page; fake: FakeNovels; close: () => Promise<void>}> {
    // 手动建的上下文不继承配置里的 `use`，基址与减弱动效要自己带。
    const context = await browser.newContext({baseURL, reducedMotion: "reduce"});
    const page = await context.newPage();
    const fake = await fakeNovels(page, "user", account);
    return {page, fake, close: () => context.close()};
}

test.describe("两台设备同步阅读位置与删除（输出 24）", () => {
    test("甲读到某章后推送，乙登录拉取后本机位置与继续阅读条跟上；乙再读下一章，甲拉取后跟上", async ({page, fake, browser, baseURL}) => {
        fake.session = "user";
        // 设备甲读第 1 章：位置落本机后去抖推送，服务端出现这条记录。
        await page.goto("/novels/w_1/chapters/c_1");
        await expect(page.locator("[data-reader-root]")).toBeVisible();
        await expect(page.locator("[data-block-index]").first()).toBeVisible();
        await page.goto("/");
        await expect.poll(() => fake.account.positions.get("w_1")?.chapterId, {timeout: 20_000}).toBe("c_1");
        const pushed = fake.writes.filter((write) => write.method === "PUT" && write.path === "/me/reading-positions");
        expect(pushed.length).toBeGreaterThan(0);
        expect(JSON.stringify(pushed.at(-1)!.body)).toContain('"workId":"w_1"');

        const b = await openDevice(browser, baseURL, fake.account);
        try {
            // 乙是一台干净的设备（新上下文，本机没有任何阅读记录），登录后拉取。
            await b.page.goto("/");
            await expect.poll(() => localChapter(b.page, "w_1")).toBe("c_1");
            const resume = b.page.locator("[data-discover-resume]");
            await expect(resume.locator('[data-resume-field="chapter"]')).toContainText("第一章 雾起");

            // 乙读第 2 章并推送；甲重新打开首页拉取，本机位置换成第 2 章，继续阅读条也换。
            await b.page.goto("/novels/w_1/chapters/c_2");
            await expect(b.page.locator("[data-reader-root]")).toBeVisible();
            await expect(b.page.locator("[data-block-index]").first()).toBeVisible();
            await b.page.goto("/");
            await expect.poll(() => fake.account.positions.get("w_1")?.chapterId, {timeout: 20_000}).toBe("c_2");

            await page.goto("/");
            await expect.poll(() => localChapter(page, "w_1")).toBe("c_2");
            await expect(page.locator('[data-discover-resume] [data-resume-field="chapter"]')).toContainText("第二章 渡口");
            expect([b.fake.unexpected, b.fake.contractViolations]).toEqual([[], []]);
        } finally {
            await b.close();
        }
    });

    test("甲在用户中心删除历史后，乙再拉取时本机记录随之删除，也不把它推回服务端", async ({page, fake, browser, baseURL}) => {
        fake.session = "user";
        seedPosition(fake, "w_1", "c_2", 2 * HOUR_MS);
        const b = await openDevice(browser, baseURL, fake.account);
        try {
            // 乙先把这条记录拉到本机。
            await b.page.goto("/");
            await expect.poll(() => localChapter(b.page, "w_1")).toBe("c_2");
            await expect(b.page.locator("[data-discover-resume]")).toHaveAttribute("data-resume-state", "card");

            // 甲在历史页删除。
            await openMe(page, "history");
            await expect(rowsOf(page)).toHaveCount(1);
            await page.locator('[data-me-work="w_1"] [data-me-remove]').click();
            await expect(page.locator('[data-me-work="w_1"]')).toHaveCount(0);
            expect(fake.account.positions.size).toBe(0);
            expect(fake.account.removals.has("w_1")).toBe(true);

            // 乙重新打开：拉取到删除标记，本机记录删掉，继续阅读条没了；它没有把这条再推上去。
            const writesBefore = b.fake.writes.length;
            await b.page.goto("/");
            await expect.poll(() => localChapter(b.page, "w_1")).toBeNull();
            await expect(b.page.locator("[data-discover-resume]")).toHaveCount(0);
            // 再进它自己的历史页：服务端那份也是空的，说明没被推回。
            await openMe(b.page, "history");
            await expect(b.page.locator("[data-me-empty]")).toBeVisible();
            expect(b.fake.writes.slice(writesBefore).filter((write) => write.path === "/me/reading-positions" && write.method === "PUT")).toEqual([]);
            expect(fake.account.positions.size).toBe(0);
            expect([b.fake.unexpected, b.fake.contractViolations]).toEqual([[], []]);
        } finally {
            await b.close();
        }
    });
});
