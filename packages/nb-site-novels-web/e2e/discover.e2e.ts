/**
 * 首页、搜索页与“继续阅读”条的黑盒场景，依据 Spec `site/novels` 的输出 16、18、19：
 * 列表与标题、筛选（浮层与抽屉）、搜索与命中标亮、空与错、继续阅读条的内容、不位移、移除与撤销、不出现的情形，以及 390 像素不横向溢出。
 * 假接口在 `fake-api.ts`；继续阅读的本机记录由 `addInitScript` 预置。
 */

import type {Page} from "@playwright/test";

import type {FakeNovels} from "./fake-api";
import {expect, test} from "./fixtures";

const RESUME_KEY_PREFIX = "nb-site-novels.reading-pos:";
const RESUME_REQUEST = "POST /api/novels/v1/works/resume";
const HOUR_MS = 60 * 60 * 1000;

/** 过渡进行中页面上有两份内容；先看到目标内容，再等它落定。 */
async function arrived(page: Page, selector: string): Promise<void> {
    await expect(page.locator(selector).first()).toBeVisible();
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
}

/** 页面能不能横着滚。 */
const overflows = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

/** 书库列表的请求（`GET works?…`），批量水合是 POST、`/me` 另有路径，都不混进来。 */
const listRequests = (fake: FakeNovels): string[] => fake.requests.filter((request) => request.startsWith("GET /api/novels/v1/works?"));
const lastListRequest = (fake: FakeNovels): string => listRequests(fake).at(-1) ?? "";
const resumeRequests = (fake: FakeNovels): string[] => fake.requests.filter((request) => request.startsWith(RESUME_REQUEST));

interface SeedRecord {
    readonly workId: string;
    readonly chapterId: string;
    /** 距现在多久以前读的（毫秒）。 */
    readonly agoMs: number;
}

/**
 * 预置本机阅读记录。只在这个标签页的会话里种一次：`addInitScript` 每次整页加载都会再跑，不挡的话刷新或重新打开首页会把
 * 用户已经移除的记录写回来。
 */
async function seedReading(page: Page, records: readonly SeedRecord[]): Promise<void> {
    const now = Date.now();
    const entries = records.map((record) => [record.workId, {chapterId: record.chapterId, updatedAt: now - record.agoMs}] as const);
    await page.addInitScript(
        ({entries: seeded, prefix}) => {
            if (sessionStorage.getItem("e2e-reading-seeded") !== null) return;
            sessionStorage.setItem("e2e-reading-seeded", "1");
            for (const [workId, record] of seeded) localStorage.setItem(`${prefix}${workId}`, JSON.stringify(record));
        },
        {entries, prefix: RESUME_KEY_PREFIX},
    );
}

const storedKeys = (page: Page): Promise<string[]> =>
    page.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).sort(), RESUME_KEY_PREFIX);

const rectOf = (page: Page, selector: string): Promise<{top: number; bottom: number; height: number}> =>
    page.locator(selector).first().evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {top: rect.top, bottom: rect.bottom, height: rect.height};
    });

/** 扣住批量水合的回应，直到调用 `release`；放行时交回先注册的假接口，不绕过合同核对。 */
async function holdResume(page: Page): Promise<() => void> {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route("**/api/novels/v1/works/resume", async (route) => {
        await held;
        await route.fallback();
    });
    return release;
}

test.describe("首页与搜索页的列表（输出 19）", () => {
    test("首页按最近更新平铺，写着标题与结果数；没有阅读记录时没有继续阅读条，也不请求批量接口", async ({page, fake}) => {
        await page.setViewportSize({width: 1280, height: 800});
        await page.goto("/");
        await arrived(page, "[data-library-grid]");

        await expect(page.locator("[data-discover-heading]")).toHaveText("最近更新");
        await expect(page.locator("[data-discover-total]")).toHaveText("共 8 部公开作品");
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        expect(listRequests(fake)[0]).toContain("sort=updated");
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
        expect(resumeRequests(fake)).toEqual([]);
        await expect(page.locator("[data-discover-chip]")).toHaveCount(0);
        await expect(page.locator("[data-discover-clear]")).toHaveCount(0);
    });

    test("筛选：每个选项都带着对应的值重取；入口标出非默认项个数，点芯片只移除这一项", async ({page, fake}) => {
        await page.setViewportSize({width: 1280, height: 800});
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-filter-count]")).toHaveCount(0);

        await page.locator("[data-discover-filter-trigger]").click();
        // 枚举取全：四种连载状态与三种创作标注各请求一次。分段里“暂停更新”写短名“暂停”（五段并排放不下四个字），芯片仍写全名。
        for (const [label, value] of [["连载中", "ongoing"], ["已完结", "completed"], ["暂停", "hiatus"], ["已弃坑", "dropped"]] as const) {
            await page.getByRole("radio", {name: label, exact: true}).click();
            await expect.poll(() => lastListRequest(fake)).toContain(`serialStatus=${value}`);
        }
        for (const [label, value] of [["人工原创", "human"], ["AI 辅助", "ai_assisted"], ["AI 生成", "ai_generated"]] as const) {
            await page.getByRole("radio", {name: label, exact: true}).click();
            await expect.poll(() => lastListRequest(fake)).toContain(`aiDisclosure=${value}`);
        }
        // 回到“连载中”加“AI 生成”：两项非默认。
        await page.getByRole("radio", {name: "连载中", exact: true}).click();
        await expect.poll(() => lastListRequest(fake)).toContain("serialStatus=ongoing");
        await expect(page.locator("[data-discover-filter-count]")).toHaveText("2");
        await expect(page.locator("[data-discover-chip]")).toHaveCount(2);
        await expect(page.locator('[data-discover-chip="serial"]')).toBeVisible();
        await expect(page.locator('[data-discover-chip="ai"]')).toBeVisible();

        // 浮层盖着摘要行时点芯片会被 Playwright 滚动着去点：先收起并等它真的消失。
        await page.keyboard.press("Escape");
        await expect(page.getByRole("radio", {name: "连载中", exact: true})).toBeHidden();
        await page.locator('[data-discover-chip="serial"]').click();
        await expect.poll(() => lastListRequest(fake)).not.toContain("serialStatus");
        expect(lastListRequest(fake)).toContain("aiDisclosure=ai_generated");
        await expect(page.locator('[data-discover-chip="serial"]')).toHaveCount(0);
        await expect(page.locator('[data-discover-chip="ai"]')).toBeVisible();
        await expect(page.locator("[data-discover-filter-count]")).toHaveText("1");
    });

    test("排序只在非默认时成为芯片；“清除筛选”去掉全部条件，条件没有时它不存在", async ({page, fake}) => {
        await page.setViewportSize({width: 1280, height: 800});
        await page.goto("/");
        await arrived(page, "[data-library-grid]");

        await page.locator("[data-discover-filter-trigger]").click();
        await page.locator("[data-discover-sort]").click();
        await page.getByRole("option", {name: "最新发布", exact: true}).click();
        await expect.poll(() => lastListRequest(fake)).toContain("sort=newest");
        await expect(page.locator("[data-discover-heading]")).toHaveText("最新发布");
        await expect(page.locator('[data-discover-chip="sort"]')).toBeVisible();
        await expect(page.locator("[data-discover-filter-count]")).toHaveText("1");
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-discover-filter-panel]")).toBeHidden();

        await page.locator("[data-discover-clear]").click();
        await expect.poll(() => lastListRequest(fake)).toContain("sort=updated");
        await expect(page.locator("[data-discover-chip]")).toHaveCount(0);
        await expect(page.locator("[data-discover-clear]")).toHaveCount(0);
        await expect(page.locator("[data-discover-filter-count]")).toHaveCount(0);
        await expect(page.locator("[data-discover-heading]")).toHaveText("最近更新");
    });

    test("条件增减不推动下面的列表；骨架条目与真实条目等高", async ({page}) => {
        await page.setViewportSize({width: 1280, height: 800});
        // 扣住第一次列表请求，量骨架；放行后量真实条目。
        let release = (): void => {};
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        await page.route("**/api/novels/v1/works?*", async (route) => {
            await held;
            await route.fallback();
        });
        await page.goto("/");
        await expect(page.locator("[data-discover-loading]")).toBeVisible();
        const skeleton = await rectOf(page, "[data-discover-loading] > *");
        release();
        await arrived(page, "[data-library-grid]");
        const card = await rectOf(page, "[data-work-card]");
        expect(skeleton.height).toBeGreaterThan(0);
        expect(skeleton.height).toBe(card.height);

        const before = await rectOf(page, "[data-library-grid]");
        await page.locator("[data-discover-filter-trigger]").click();
        await page.getByRole("radio", {name: "连载中", exact: true}).click();
        await expect(page.locator('[data-discover-chip="serial"]')).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("radio", {name: "连载中", exact: true})).toBeHidden();
        await arrived(page, "[data-library-grid]");
        expect((await rectOf(page, "[data-library-grid]")).top).toBe(before.top);
        await page.locator('[data-discover-chip="serial"]').click();
        await expect(page.locator('[data-discover-chip="serial"]')).toHaveCount(0);
        await arrived(page, "[data-library-grid]");
        expect((await rectOf(page, "[data-library-grid]")).top).toBe(before.top);
    });

    test("书目里的标签：点一下按它筛，标题改成“#标签”，再点取消", async ({page, fake}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");

        await page.locator("[data-discover-tag]", {hasText: "奇幻"}).first().click();
        await expect(page).toHaveURL(`/?tag=${encodeURIComponent("奇幻")}`);
        await expect(page.locator("[data-discover-heading]")).toHaveText("#奇幻");
        await expect.poll(() => lastListRequest(fake)).toContain("tag=奇幻");
        await expect(page.locator("[data-work-card]")).toHaveCount(4);
        await expect(page.locator('[data-discover-chip="tag"]')).toBeVisible();
        for (const tag of await page.locator("[data-discover-tag]", {hasText: "奇幻"}).all()) await expect(tag).toHaveAttribute("aria-pressed", "true");

        await page.locator("[data-discover-tag]", {hasText: "奇幻"}).first().click();
        await expect(page).toHaveURL("/");
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        await expect(page.locator("[data-discover-heading]")).toHaveText("最近更新");
    });

    test("搜索：标题带着词，请求带 q；命中的词在标题、简介、作者显示名里是 <mark>", async ({page, fake}) => {
        await page.goto(`/search?q=${encodeURIComponent("渡口")}`);
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-heading]")).toHaveText("搜索“渡口”");
        expect(lastListRequest(fake)).toContain("q=渡口");
        await expect(page.locator("[data-discover-total]")).toHaveText("找到 1 部作品");

        // 标题与简介里的“渡口”各标一处；作者名不含这个词，不标。
        const card = page.locator("[data-work-card]");
        await expect(card).toHaveCount(1);
        await expect(card.locator('[data-discover-field="title"] mark')).toHaveText(["渡口"]);
        await expect(card.locator('[data-discover-field="synopsis"] mark')).toHaveText(["渡口"]);
        await expect(card.locator('[data-discover-field="author"] mark')).toHaveCount(0);

        // 只在简介里出现的词：标题不标。
        await page.goto(`/search?q=${encodeURIComponent("守灯人")}`);
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-work-card]")).toHaveCount(1);
        await expect(page.locator('[data-discover-field="synopsis"] mark')).toHaveText(["守灯人"]);
        await expect(page.locator('[data-discover-field="title"] mark')).toHaveCount(0);

        // 只在作者显示名里出现的词：每张卡的作者名标亮，标题与简介不标。
        await page.goto(`/search?q=${encodeURIComponent("林青")}`);
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        await expect(page.locator('[data-discover-field="author"] mark')).toHaveCount(8);
        await expect(page.locator('[data-discover-field="title"] mark, [data-discover-field="synopsis"] mark')).toHaveCount(0);
    });

    test("搜索：标亮只落在卡面上的标题、作者与简介里，标题与副标题同含的词只标标题那一处", async ({page, fake}) => {
        fake.extraWork = true;
        await page.goto(`/search?q=${encodeURIComponent("夜航")}`);
        await arrived(page, "[data-library-grid]");

        // 假作品“夜航船”的副标题“夜航补记”也含这个词；副标题不参与匹配也不在卡面上，所以整张卡只有标题里一处标亮。
        const card = page.locator("[data-work-card]");
        await expect(card).toHaveCount(1);
        await expect(card.locator('[data-discover-field="title"]')).toContainText("夜航船");
        await expect(card.locator("mark")).toHaveText(["夜航"]);
        const strayMarks = await page.locator("[data-work-card] mark").evaluateAll((marks) => marks.filter((mark) => mark.closest("[data-discover-field]") === null).length);
        expect(strayMarks).toBe(0);
    });

    test("书目里的作者名是链接：点它去 /authors/<用户名>，不进作品页；地址与链接文字都跟着用户名与对外名", async ({page, fake}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        const link = page.locator('[data-work-card="w_1"] [data-discover-author-link]');
        await expect(link).toHaveText("林青");
        await expect(link).toHaveAttribute("href", "/authors/linqing");
        // 整张卡的标题链接仍去作品页；作者名链接叠在它上面，点作者名只走作者主页。
        await link.click();
        await expect(page).toHaveURL("/authors/linqing");
        await arrived(page, "[data-author-works-grid]");
        await expect(page.locator("[data-author-name]")).toHaveText("林青");

        // 笔名生效后书目上的链接文字是笔名，地址还是账号用户名。
        fake.account.penName = "夜航人";
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await expect(link).toHaveText("夜航人");
        await expect(link).toHaveAttribute("href", "/authors/linqing");
    });

    test("搜索标亮的作者名仍在链接里：命中词在 <a> 内标亮，点它去作者主页", async ({page}) => {
        await page.goto(`/search?q=${encodeURIComponent("林青")}`);
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        await expect(page.locator('[data-discover-author-link] mark')).toHaveCount(8);
        // 每一处标亮都在链接里，没有落在链接外的作者名文字上。
        const outside = await page.locator('[data-discover-field="author"] mark').evaluateAll((marks) => marks.filter((mark) => mark.closest("[data-discover-author-link]") === null).length);
        expect(outside).toBe(0);
        await expect(page.locator('[data-work-card="w_1"] [data-discover-author-link] mark')).toHaveText("林青");

        await page.locator('[data-work-card="w_1"] [data-discover-author-link]').click();
        await expect(page).toHaveURL("/authors/linqing");
    });

    test("详情页头区的作者名也是链接，去作者主页", async ({page}) => {
        await page.goto("/novels/w_1");
        const link = page.locator("[data-work-author-link]");
        await expect(link).toHaveText("林青");
        await expect(link).toHaveAttribute("href", "/authors/linqing");
        await link.click();
        await expect(page).toHaveURL("/authors/linqing");
        await arrived(page, "[data-author-works-grid]");
    });

    test("搜不到时给无结果与“清除筛选”“修改搜索词”；修改搜索词后顶栏搜索框获得焦点", async ({page}) => {
        await page.setViewportSize({width: 1280, height: 800});
        await page.goto(`/search?q=${encodeURIComponent("不存在的书名")}`);
        await arrived(page, "[data-discover-empty-match]");
        await expect(page.locator("[data-discover-empty-match]")).toContainText("没有符合条件的作品");
        await expect(page.locator("[data-work-card]")).toHaveCount(0);
        await expect(page.locator("[data-discover-empty-clear]")).toHaveText("清除筛选");

        await page.locator("[data-discover-edit-search]").click();
        await expect(page.locator("[data-novels-search] input")).toBeFocused();

        await page.locator("[data-discover-empty-clear]").click();
        await expect(page).toHaveURL("/search");
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
    });

    test("列表请求失败时显示错误与重试，重试后恢复", async ({page, fake}) => {
        fake.worksFailures = 1;
        await page.goto("/");
        await arrived(page, "[data-discover-error]");
        await expect(page.locator("[data-discover-error]")).toContainText("作品列表加载失败");
        await expect(page.locator("[data-library-grid]")).toHaveCount(0);

        await page.locator("[data-discover-retry]").click();
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        await expect(page.locator("[data-discover-error]")).toHaveCount(0);
    });
});

test.describe("继续阅读条（输出 18、19）", () => {
    test.use({viewport: {width: 1280, height: 800}});

    test("只有一部时显示它：书名、章名与“继续阅读”；没有“其余”按钮；点按钮去那一章的阅读页", async ({page}) => {
        await seedReading(page, [{workId: "w_1", chapterId: "c_2", agoMs: 3 * HOUR_MS}]);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");

        const bar = page.locator("[data-discover-resume]");
        await expect(bar).toHaveAttribute("data-resume-state", "card");
        await expect(bar.locator('[data-resume-field="title"]')).toHaveText("青灯录");
        await expect(bar.locator('[data-resume-field="chapter"]')).toContainText("第二章 渡口");
        await expect(bar.locator('[data-resume-field="age"]')).toContainText("3 小时前");
        await expect(bar.locator('[data-resume-action="others"]')).toHaveCount(0);

        await bar.locator('[data-resume-action="open"]').click();
        await expect(page).toHaveURL("/novels/w_1/chapters/c_2");
    });

    test("多部时最近读的在主条，其余按记录里的时间排在“其余 N 部”下拉里，点下拉项去对应阅读页", async ({page}) => {
        // 存入的先后与时间的先后不同：顺序只看 updatedAt。
        await seedReading(page, [
            {workId: "w_3", chapterId: "c_1", agoMs: 5 * HOUR_MS},
            {workId: "w_1", chapterId: "c_2", agoMs: 30 * HOUR_MS},
            {workId: "w_2", chapterId: "c_2", agoMs: 1 * HOUR_MS},
        ]);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");

        const bar = page.locator("[data-discover-resume]");
        await expect(bar.locator("[data-resume-card]")).toHaveAttribute("data-resume-work-id", "w_2");
        await expect(bar.locator('[data-resume-field="title"]')).toHaveText("渡口来信");
        const others = bar.locator('[data-resume-action="others"]');
        await expect(others).toContainText("其余 2 部");

        await others.click();
        const items = page.getByRole("menuitem");
        await expect(items).toHaveCount(2);
        await expect(items.nth(0)).toContainText("雾港纪事");
        await expect(items.nth(1)).toContainText("青灯录");
        await items.nth(0).click();
        await expect(page).toHaveURL("/novels/w_3/chapters/c_1");
    });

    test("移除：记录从本机消失、下一部接棒；移除最后一条后原位出现回执与撤销，撤销写回；离开再回来已删的不再出现", async ({page}) => {
        await seedReading(page, [
            {workId: "w_1", chapterId: "c_1", agoMs: 4 * HOUR_MS},
            {workId: "w_2", chapterId: "c_2", agoMs: 1 * HOUR_MS},
        ]);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        const bar = page.locator("[data-discover-resume]");
        const originalW1 = await page.evaluate((key) => localStorage.getItem(key), `${RESUME_KEY_PREFIX}w_1`);
        expect(originalW1).not.toBeNull();

        await bar.locator('[data-resume-action="remove"]').click();
        await expect(bar.locator("[data-resume-card]")).toHaveAttribute("data-resume-work-id", "w_1");
        expect(await storedKeys(page)).toEqual([`${RESUME_KEY_PREFIX}w_1`]);
        await expect(bar.locator('[data-resume-action="others"]')).toHaveCount(0);

        await bar.locator('[data-resume-action="remove"]').click();
        await expect(bar).toHaveAttribute("data-resume-state", "receipt");
        await expect(bar.locator("[data-resume-receipt]")).toContainText("已移除《青灯录》的阅读记录");
        expect(await storedKeys(page)).toEqual([]);

        // 撤销：存档按移除前的内容原样写回。
        await bar.locator('[data-resume-action="undo"]').click();
        await expect(bar).toHaveAttribute("data-resume-state", "card");
        await expect(bar.locator("[data-resume-card]")).toHaveAttribute("data-resume-work-id", "w_1");
        // 内容不变；写回时会补上空的 paragraphKey 字段，所以按字段比，不按字符串比。
        const restored = await page.evaluate((key) => localStorage.getItem(key), `${RESUME_KEY_PREFIX}w_1`);
        expect(JSON.parse(restored ?? "null")).toMatchObject(JSON.parse(originalW1 ?? "null") as Record<string, unknown>);

        // 再移除、离开首页再回来：已删的不再出现，本机也没有它。
        await bar.locator('[data-resume-action="remove"]').click();
        await expect(bar).toHaveAttribute("data-resume-state", "receipt");
        await page.locator("[data-work-card] a").first().click();
        await arrived(page, "[data-work-root]");
        await page.locator("[data-novels-brand]").click();
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
        expect(await storedKeys(page)).toEqual([]);
    });

    test("接口没有返回的作品与章不显示，也不从本机记录里删除", async ({page, fake}) => {
        await seedReading(page, [
            {workId: "w_999", chapterId: "c_1", agoMs: 1 * HOUR_MS},
            {workId: "w_2", chapterId: "c_9", agoMs: 2 * HOUR_MS},
            {workId: "w_1", chapterId: "c_1", agoMs: 3 * HOUR_MS},
        ]);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");

        const bar = page.locator("[data-discover-resume]");
        await expect(bar.locator("[data-resume-card]")).toHaveAttribute("data-resume-work-id", "w_1");
        await expect(bar.locator('[data-resume-action="others"]')).toHaveCount(0);
        // 请求里确实带了这两项，没有被页面先行过滤；本机记录三条都在。
        const asked = fake.writes.find((write) => write.path === "/works/resume")?.body as {items: {workId: string}[]} | undefined;
        expect(asked?.items.map((item) => item.workId)).toEqual(["w_999", "w_2", "w_1"]);
        expect(await storedKeys(page)).toEqual([`${RESUME_KEY_PREFIX}w_1`, `${RESUME_KEY_PREFIX}w_2`, `${RESUME_KEY_PREFIX}w_999`]);
    });

    test("一条都解不出来时整条不出现，也不删本机记录", async ({page}) => {
        await seedReading(page, [{workId: "w_999", chapterId: "c_1", agoMs: HOUR_MS}]);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
        expect(await storedKeys(page)).toEqual([`${RESUME_KEY_PREFIX}w_999`]);
    });

    test("批量接口 503 时整条不出现，首页其余照常", async ({page, fake}) => {
        fake.resumeUnavailable = true;
        await seedReading(page, [{workId: "w_1", chapterId: "c_1", agoMs: HOUR_MS}]);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        // 先确认页面真的去请求了，再看条没有出现（回应到达前骨架还在）。
        await expect.poll(() => resumeRequests(fake).length).toBe(1);
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        await expect(page.locator("[data-discover-error]")).toHaveCount(0);
        expect(await storedKeys(page)).toEqual([`${RESUME_KEY_PREFIX}w_1`]);
    });

    test("搜索页与带标签的首页没有继续阅读条，也不请求批量接口；回到不带标签的首页又出现", async ({page, fake}) => {
        await seedReading(page, [{workId: "w_1", chapterId: "c_1", agoMs: HOUR_MS}]);

        await page.goto(`/search?q=${encodeURIComponent("渡口")}`);
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
        expect(resumeRequests(fake)).toEqual([]);

        await page.goto(`/?tag=${encodeURIComponent("奇幻")}`);
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
        expect(resumeRequests(fake)).toEqual([]);

        // 站内：首页的条在点标签后消失，取消标签后回来。
        await page.locator("[data-discover-tag]", {hasText: "奇幻"}).first().click();
        await expect(page).toHaveURL("/");
        await expect(page.locator("[data-discover-resume]")).toBeVisible();
        // 等列表换完（骨架退场、八部回来）再点：换页过渡里的旧条目点不到。
        await expect(page.locator("[data-work-card]")).toHaveCount(8);
        await page.locator("[data-discover-tag]", {hasText: "奇幻"}).first().click();
        await expect(page.locator("[data-discover-heading]")).toHaveText("#奇幻");
        await expect(page.locator("[data-discover-resume]")).toHaveCount(0);
    });
});

/** 继续阅读条的外框高度与它下面多出的间距（有记录时列表比没有记录时低出的量减去条高）；桌面与窄屏各一份。间距取自首次实测：桌面 32、窄屏 24。 */
const RESUME_LAYOUTS = [
    {label: "桌面 1280", viewport: {width: 1280, height: 800}, barHeight: 100, gap: 32},
    {label: "窄屏 390", viewport: {width: 390, height: 844}, barHeight: 136, gap: 24},
] as const;

for (const {label, viewport, barHeight, gap} of RESUME_LAYOUTS) {
    test.describe(`继续阅读条不位移（${label}）`, () => {
        test.use({viewport});

        test("水合前后条的外框高度不变，列表位置不变", async ({page}) => {
            await seedReading(page, [
                {workId: "w_1", chapterId: "c_1", agoMs: 3 * HOUR_MS},
                {workId: "w_2", chapterId: "c_2", agoMs: 1 * HOUR_MS},
            ]);
            const release = await holdResume(page);
            await page.goto("/");
            await arrived(page, "[data-library-grid]");
            const bar = page.locator("[data-discover-resume]");
            await expect(bar).toHaveAttribute("data-resume-state", "hydrating");
            await expect(bar.locator("[data-resume-skeleton]")).toBeVisible();
            const before = {bar: await rectOf(page, "[data-discover-resume]"), grid: await rectOf(page, "[data-library-grid]")};
            expect(Math.round(before.bar.height)).toBe(barHeight);

            release();
            await expect(bar).toHaveAttribute("data-resume-state", "card");
            await expect(bar.locator("[data-resume-skeleton]")).toHaveCount(0);
            const after = {bar: await rectOf(page, "[data-discover-resume]"), grid: await rectOf(page, "[data-library-grid]")};
            expect(Math.round(after.bar.height)).toBe(barHeight);
            expect(after.bar.top).toBeCloseTo(before.bar.top, 0);
            expect(after.grid.top).toBeCloseTo(before.grid.top, 0);
        });

        test("有记录比没有记录时列表低出条的高度加条与标题之间的固定间距", async ({page}) => {
            await page.goto("/");
            await arrived(page, "[data-library-grid]");
            const without = await rectOf(page, "[data-library-grid]");

            // 写入记录后重新打开首页（不用 addInitScript：两次打开之间的差只来自条）。
            await page.evaluate(
                ({key, updatedAt}) => localStorage.setItem(key, JSON.stringify({chapterId: "c_1", updatedAt})),
                {key: `${RESUME_KEY_PREFIX}w_1`, updatedAt: Date.now() - HOUR_MS},
            );
            await page.reload();
            await arrived(page, "[data-library-grid]");
            await expect(page.locator("[data-discover-resume]")).toHaveAttribute("data-resume-state", "card");
            const withBar = await rectOf(page, "[data-library-grid]");
            const bar = await rectOf(page, "[data-discover-resume]");

            expect(Math.round(bar.height)).toBe(barHeight);
            expect(Math.round(withBar.top - without.top)).toBe(barHeight + gap);
        });
    });
}

test.describe("筛选抽屉与 390 像素不横向溢出", () => {
    test.use({viewport: {width: 390, height: 844}});

    test("窄屏的筛选是抽屉：页脚写着结果数，点它关闭", async ({page, fake}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await page.locator("[data-discover-filter-trigger]").click();
        const done = page.getByRole("button", {name: /^查看 \d+ 部$/u});
        await expect(done).toHaveText("查看 8 部");

        await page.getByRole("radio", {name: "连载中", exact: true}).click();
        await expect.poll(() => lastListRequest(fake)).toContain("serialStatus=ongoing");
        await expect(done).toHaveText("查看 6 部");
        await done.click();
        await expect(page.getByRole("radio", {name: "连载中", exact: true})).toBeHidden();
        await expect(page.locator('[data-discover-chip="serial"]')).toBeVisible();
        await expect(page.locator("[data-discover-filter-count]")).toHaveText("1");
    });

    test("首页、搜索页、有条件时与继续阅读条出现时都不横向溢出", async ({page}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        expect(await overflows(page)).toBe(false);

        await page.goto(`/search?q=${encodeURIComponent("的")}`);
        await arrived(page, "[data-library-grid]");
        expect(await overflows(page)).toBe(false);

        await page.goto(`/?tag=${encodeURIComponent("奇幻")}`);
        await arrived(page, "[data-library-grid]");
        await page.locator("[data-discover-filter-trigger]").click();
        await page.getByRole("radio", {name: "已完结", exact: true}).click();
        await page.getByRole("button", {name: /^查看 \d+ 部$/u}).click();
        await expect(page.locator("[data-discover-chip]")).toHaveCount(2);
        expect(await overflows(page)).toBe(false);
    });

    test("继续阅读条在水合中、在读与回执时都不横向溢出", async ({page}) => {
        await seedReading(page, [
            {workId: "w_3", chapterId: "c_1", agoMs: 5 * HOUR_MS},
            {workId: "w_1", chapterId: "c_2", agoMs: HOUR_MS},
        ]);
        const release = await holdResume(page);
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        const bar = page.locator("[data-discover-resume]");
        await expect(bar).toHaveAttribute("data-resume-state", "hydrating");
        expect(await overflows(page)).toBe(false);

        release();
        await expect(bar).toHaveAttribute("data-resume-state", "card");
        expect(await overflows(page)).toBe(false);

        await bar.locator('[data-resume-action="remove"]').first().click();
        await bar.locator('[data-resume-action="remove"]').first().click();
        await expect(bar).toHaveAttribute("data-resume-state", "receipt");
        expect(await overflows(page)).toBe(false);
    });
});
