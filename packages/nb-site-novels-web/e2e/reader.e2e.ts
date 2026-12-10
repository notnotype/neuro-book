/**
 * 小说站阅读页在真浏览器里的行为（docs/specs/site/novels.md 输出 14 的站点部分）：
 * 手机 390 宽不溢出且沉浸栏能唤出；换章不把旧章的位置写进新章；离开阅读页时（路由离开、pagehide）位置落盘；
 * 访客写段评走登录并在回来后取回草稿；改稿后的 409 恢复；各一条治理动作；点正文里的链接不翻页；方言块在亮暗两色下对比度够。
 *
 * 阅读器本体的版式、分页与手势在 Lab 场景里量（`packages/neuro-book/e2e/lab-nb-reader.e2e.ts`），这里只测站点自己装配的那部分。
 * 阅读位置的存储键见 `src/host/storage.ts`：每个作品一条，记录里带章 id。
 */

import type {Page} from "@playwright/test";

import {expect, test} from "./fixtures";

const SEL = {
    root: "[data-reader-root]",
    scrollBody: "[data-reader-scroll-body]",
    stage: "[data-reader-stage]",
    block: "[data-block-index]",
    topbar: "[data-reader-topbar]",
    action: (name: string) => `[data-reader-action="${name}"]`,
    nav: (name: "prev-chapter" | "next-chapter") => `[data-reader-nav="${name}"]`,
    bubble: (paragraphKey: string) => `[data-para-bubble="${paragraphKey}"]`,
    dock: "[data-reader-comments-dock]",
    input: "[data-comment-input]",
    submit: "[data-comment-submit]",
    login: "[data-comment-login]",
    statusAction: "[data-comment-status-action]",
    comment: (id: string) => `[data-comment-id="${id}"]`,
} as const;

const POSITION_KEY = "nb-site-novels.reading-pos:w_1";
const PREFS_KEY = "nb-site-novels.reader-prefs";
const CHAPTER_PATH = "/novels/w_1/chapters/c_1";

interface StoredPosition {
    readonly chapterId: string;
    readonly paragraphKey: string | null;
    readonly blockIndex: number | null;
    readonly pageIndex: number | null;
    readonly scrollTop: number | null;
}

async function frames(page: Page): Promise<void> {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** 打开阅读页并等正文出来（骨架过去、块已渲染）。 */
async function openReader(page: Page, path = CHAPTER_PATH): Promise<void> {
    await page.goto(path);
    await expect(page.locator(SEL.root)).toBeVisible();
    await expect(page.locator(`${SEL.block}`).first()).toBeVisible();
    await frames(page);
}

const storedPosition = (page: Page): Promise<StoredPosition | null> =>
    page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw === null ? null : (JSON.parse(raw) as StoredPosition);
    }, POSITION_KEY);

/** 点一下，状态没变就再点（外壳刚挂载时第一下常没选上）；成了就不再点，免得切两回。 */
async function tapUntil(page: Page, tap: () => Promise<void>, done: () => Promise<boolean>): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
        await frames(page);
        await tap();
        for (let wait = 0; wait < 12; wait += 1) {
            await frames(page);
            if (await done()) return;
        }
    }
    expect(await done(), "点击多次后状态仍没变").toBe(true);
}

/** 桌面上打开某段的评论并栏：鼠标移到段上气泡才显出来，点它。 */
async function openParagraphDock(page: Page, paragraphKey: string): Promise<void> {
    const index = paragraphKey.slice(2);
    await tapUntil(
        page,
        async () => {
            await page.locator(`${SEL.block}[data-block-index="${index}"]`).hover();
            await page.locator(SEL.bubble(paragraphKey)).click();
        },
        async () => (await page.locator(SEL.root).getAttribute("data-drawer")) === "paragraph",
    );
    await expect(page.locator(SEL.dock)).toBeVisible();
}

/** 桌面顶栏的评论入口：打开章评。 */
async function openChapterDock(page: Page): Promise<void> {
    await page.locator(SEL.topbar).locator(SEL.action("comments")).click();
    await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "chapter");
    await expect(page.locator(SEL.dock)).toBeVisible();
}

const commentInput = (page: Page) => page.locator(`textarea${SEL.input}, ${SEL.input} textarea`).first();

// ---- 手机 ----

test.describe("手机（390 宽）", () => {
    test.use({viewport: {width: 390, height: 844}});

    test("14a 不横向溢出；点正文中部唤出沉浸栏，再点收起", async ({page, fake}) => {
        fake.longChapters = true;
        await openReader(page);
        await expect(page.locator(SEL.root)).toHaveAttribute("data-viewport-kind", "mobile");
        await expect(page.locator(SEL.root)).toHaveAttribute("data-bars-open", "false");

        const overflow = await page.evaluate(
            ({scrollBody, root}) => {
                const scroller = document.querySelector<HTMLElement>(scrollBody)!;
                const shell = document.querySelector<HTMLElement>(root)!;
                return {document: document.documentElement.scrollWidth - document.documentElement.clientWidth, shell: shell.scrollWidth - shell.clientWidth, body: scroller.scrollWidth - scroller.clientWidth};
            },
            {scrollBody: SEL.scrollBody, root: SEL.root},
        );
        // 页面级的滚动条占位会让 `scrollWidth` 比 `clientWidth` 小，所以只看有没有超出。
        expect(overflow.document, "页面横向溢出").toBeLessThanOrEqual(0);
        expect(overflow.shell, "外壳横向溢出").toBeLessThanOrEqual(0);
        expect(overflow.body, "正文区横向溢出").toBeLessThanOrEqual(0);

        const barsOpen = async (): Promise<string | null> => page.locator(SEL.root).getAttribute("data-bars-open");
        const tapMiddle = async (): Promise<void> => {
            const box = (await page.locator(SEL.root).boundingBox())!;
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        };
        await tapUntil(page, tapMiddle, async () => (await barsOpen()) === "true");
        await expect(page.locator(SEL.topbar)).toHaveAttribute("data-bar-visible", "true");
        await tapUntil(page, tapMiddle, async () => (await barsOpen()) === "false");
        await expect(page.locator(SEL.topbar)).toHaveAttribute("data-bar-visible", "false");
    });

    test("14d 点正文里的链接：在新标签页打开、本页不翻页；同一位置点普通文字才翻页", async ({page, context, fake}) => {
        // 第一块是一整段链接：折行后第一行从左排到右，能点在右三分之一里。
        const linkText = "这是一条很长很长的链接文字，".repeat(6);
        const filler = (index: number): {blockIndex: number; paragraphKey: string; commentable: boolean; blockType: string; renderedHtml: string} => ({
            blockIndex: index,
            paragraphKey: `p_${String(index)}`,
            commentable: true,
            blockType: "paragraph",
            renderedHtml: `<p>第${String(index)}段。${"雾是在子时之前漫上来的，守灯人把灯芯拨了拨。".repeat(5)}</p>`,
        });
        fake.blocksOverride["c_1"] = [
            {blockIndex: 0, paragraphKey: "p_0", commentable: true, blockType: "paragraph", renderedHtml: `<p><a href="https://links.example.test/target">${linkText}</a></p>`},
            ...Array.from({length: 30}, (_, index) => filler(index + 1)),
        ];
        await context.route("https://links.example.test/**", (route) => route.fulfill({contentType: "text/html; charset=utf-8", body: "<!doctype html><title>外链</title><h1>外链</h1>"}));
        // 用偏好直接进分页：与读者在设置里选“分页”落到同一份存储。
        await page.addInitScript(
            ([key]) => localStorage.setItem(key!, JSON.stringify({fontSize: 17, lineHeight: 1.85, measure: 700, theme: "follow", mode: "paged-single", fontFamily: "serif", paraSpacing: 0.92, folio: "centered", showParagraphComments: true})),
            [PREFS_KEY],
        );
        await openReader(page);
        await expect(page.locator(SEL.root)).toHaveAttribute("data-effective-mode", "paged-single");
        await expect(page.locator(SEL.stage)).toHaveAttribute("data-measure-state", "ready");
        const pageNumber = async (): Promise<number> => Number(await page.locator(SEL.stage).getAttribute("data-current-page"));
        expect(await pageNumber()).toBe(1);
        expect(Number(await page.locator(SEL.stage).getAttribute("data-page-count"))).toBeGreaterThanOrEqual(3);

        // 链接首行的右三分之一处。
        const target = await page.locator("a[href='https://links.example.test/target']").evaluate((link) => {
            const first = link.getClientRects()[0]!;
            return {x: first.left + first.width * 0.85, y: first.top + first.height / 2, width: first.width};
        });
        const root = (await page.locator(SEL.root).boundingBox())!;
        expect(target.x, "点位在页面右三分之一").toBeGreaterThan(root.x + (root.width * 2) / 3);

        const popupPromise = page.waitForEvent("popup");
        await page.mouse.click(target.x, target.y);
        const popup = await popupPromise;
        await expect(popup).toHaveURL("https://links.example.test/target");
        await popup.close();
        await frames(page);
        expect(await pageNumber(), "点链接不翻页").toBe(1);
        expect(await page.locator(SEL.root).getAttribute("data-bars-open")).toBe("false");

        // 对照：同样落在右三分之一的普通文字，一下就翻页。
        await tapUntil(
            page,
            async () => {
                const y = await page.locator(`${SEL.block}[data-block-index="2"]`).evaluate((block) => {
                    const box = block.getBoundingClientRect();
                    return box.top + Math.min(box.height / 2, 40);
                });
                await page.mouse.click(target.x, y);
            },
            async () => (await pageNumber()) === 2,
        );
    });

    test("位置按章落盘：换章后第一条记录是新章章首，不再写旧章", async ({page, fake}) => {
        fake.longChapters = true;
        // 记录每次写阅读位置：换章时的串位只在写入序列里看得见。
        await page.addInitScript((key) => {
            const writes: string[] = [];
            (window as unknown as {__positionWrites: string[]}).__positionWrites = writes;
            const original = Storage.prototype.setItem;
            Storage.prototype.setItem = function (name: string, value: string): void {
                if (name === key) writes.push(value);
                original.call(this, name, value);
            };
        }, POSITION_KEY);
        await openReader(page);
        const recorded = (): Promise<StoredPosition[]> => page.evaluate(() => (window as unknown as {__positionWrites: string[]}).__positionWrites.map((raw) => JSON.parse(raw) as StoredPosition));

        // 在第一章里读到靠后，位置记下一个非零的块。
        await page.locator(`${SEL.block}[data-block-index="30"]`).scrollIntoViewIfNeeded();
        await expect.poll(async () => (await recorded()).filter((entry) => entry.chapterId === "c_1").some((entry) => (entry.blockIndex ?? 0) >= 20)).toBe(true);

        // 滚到章末，点“下一章”。
        await page.locator(SEL.scrollBody).evaluate((element) => {
            element.scrollTop = element.scrollHeight;
        });
        await frames(page);
        await expect(page.locator(SEL.nav("next-chapter"))).toBeVisible();
        await page.locator(SEL.nav("next-chapter")).click();
        await expect(page).toHaveURL(/\/chapters\/c_2$/u);
        await expect.poll(async () => (await recorded()).some((entry) => entry.chapterId === "c_2")).toBe(true);

        const all = await recorded();
        const firstNew = all.findIndex((entry) => entry.chapterId === "c_2");
        expect(all.slice(firstNew).filter((entry) => entry.chapterId !== "c_2"), "新章第一条记录之后不能再有旧章的记录").toEqual([]);
        const fresh = all[firstNew]!;
        expect(fresh.blockIndex ?? 0, "新章从章首记起").toBe(0);
        expect(fresh.scrollTop ?? 0).toBe(0);
        // 存的那一条最终也是新章。
        expect((await storedPosition(page))?.chapterId).toBe("c_2");
    });
});

// ---- 位置落盘 ----

/** 把正文滚到第 `index` 块并立刻返回，不等 600 毫秒的节流：用来制造“还没来得及写就离开”。 */
async function scrollToBlock(page: Page, index: number): Promise<void> {
    await page.locator(SEL.scrollBody).evaluate((element, blockIndex) => {
        const block = element.querySelector<HTMLElement>(`[data-block-index="${String(blockIndex)}"]`)!;
        element.scrollTop = block.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop;
    }, index);
}

test.describe("阅读位置在离开时落盘", () => {
    test.use({viewport: {width: 1440, height: 900}});

    test("路由离开：节流窗口里滚到的位置不丢", async ({page, fake}) => {
        fake.longChapters = true;
        await openReader(page);
        // 先滚一次让“首个变化立即发出”那条记录写下较靠前的块，再马上滚到靠后的块，后一个位置还在节流窗口里排队。
        await scrollToBlock(page, 8);
        await frames(page);
        await scrollToBlock(page, 30);
        await page.locator(SEL.topbar).locator(SEL.action("back")).click();
        await expect(page).toHaveURL(/\/novels\/w_1$/u);
        await expect(page.locator("[data-work-root]")).toBeVisible();

        const saved = await storedPosition(page);
        expect(saved?.chapterId).toBe("c_1");
        expect(saved?.blockIndex ?? 0, "离开前最后到的位置").toBeGreaterThanOrEqual(29);
        expect(saved?.paragraphKey).toMatch(/^p_(29|30|31)$/u);
    });

    test("pagehide：关页或整页跳走时同样写下最后的位置", async ({page, fake}) => {
        fake.longChapters = true;
        await openReader(page);
        await scrollToBlock(page, 8);
        await frames(page);
        await scrollToBlock(page, 30);
        // 整页跳走（不是路由）：浏览器触发 pagehide，之后在同源的另一页读存储。
        await page.goto("/novels/w_1");
        await expect(page.locator("[data-work-root]")).toBeVisible();

        const saved = await storedPosition(page);
        expect(saved?.chapterId).toBe("c_1");
        expect(saved?.blockIndex ?? 0, "pagehide 前最后到的位置").toBeGreaterThanOrEqual(29);
    });
});

// ---- 评论 ----

test.describe("评论", () => {
    test.use({viewport: {width: 1440, height: 900}});

    test("访客写段评：先去登录，回来重新打开这一段，草稿取回，登录后能发表", async ({page, fake}) => {
        await openReader(page);
        await openParagraphDock(page, "p_1");
        const input = commentInput(page);
        await input.fill("这一段写得很好，灯下那张纸是谁写的？");
        await page.locator(SEL.login).click();

        // 真的整页去了登录入口，带着回到本章的地址。
        await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent(CHAPTER_PATH)}`);
        // 登录完成后回到原地址。
        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        await page.goto(CHAPTER_PATH);
        await expect(page.locator(SEL.root)).toBeVisible();
        await expect(page.locator(`${SEL.block}`).first()).toBeVisible();

        // 草稿跟着“段”走：回来后打开同一段才取回。
        await openParagraphDock(page, "p_1");
        await expect(commentInput(page)).toHaveValue("这一段写得很好，灯下那张纸是谁写的？");
        await page.locator(SEL.submit).click();
        await expect.poll(() => fake.writes.filter((write) => write.method === "POST" && write.path === "/chapters/c_1/paragraphs/p_1/comments")).toHaveLength(1);
        expect(fake.writes.at(-1)?.body).toMatchObject({body: "这一段写得很好，灯下那张纸是谁写的？", revisionId: "rev_1"});
        await expect(page.locator(SEL.dock).locator("[data-comment-id]")).toHaveCount(1);
        await expect(commentInput(page)).toHaveValue("");
    });

    test("409 恢复：作者改稿后发表被拦，点“刷新本章”后草稿还在，再发表成功", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        await openReader(page);
        await openParagraphDock(page, "p_1");
        await commentInput(page).fill("改稿之前写的想法");
        // 读者写的时候，作者发布了新修订，p_1 还在。
        fake.publishRevision("c_1", "rev_9");
        await page.locator(SEL.submit).click();
        await expect(page.locator(SEL.statusAction)).toBeVisible();
        expect(fake.writes.filter((write) => write.method === "POST" && write.path === "/chapters/c_1/paragraphs/p_1/comments")).toHaveLength(1);
        await expect(commentInput(page)).toHaveValue("改稿之前写的想法");

        await page.locator(SEL.statusAction).click();
        await expect(page.locator(SEL.statusAction)).toHaveCount(0);
        await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "paragraph");
        await expect(commentInput(page)).toHaveValue("改稿之前写的想法");

        await page.locator(SEL.submit).click();
        await expect.poll(() => fake.writes.filter((write) => write.method === "POST" && write.path === "/chapters/c_1/paragraphs/p_1/comments")).toHaveLength(2);
        expect(fake.writes.at(-1)?.body).toMatchObject({body: "改稿之前写的想法", revisionId: "rev_9"});
        await expect(page.locator(SEL.dock).locator("[data-comment-id]")).toHaveCount(1);
    });

    test("409 恢复：原段已被改稿删掉时，草稿转进章评输入框，由读者改发到章评", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        await openReader(page);
        await openParagraphDock(page, "p_1");
        await commentInput(page).fill("这段后来被删了");
        fake.publishRevision("c_1", "rev_9", ["p_1"]);
        await page.locator(SEL.submit).click();
        await page.locator(SEL.statusAction).click();

        await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "chapter");
        await expect(commentInput(page)).toHaveValue("这段后来被删了");
        await page.locator(SEL.submit).click();
        await expect.poll(() => fake.writes.filter((write) => write.method === "POST" && write.path === "/chapters/c_1/comments")).toHaveLength(1);
        expect(fake.writes.at(-1)?.body).toMatchObject({body: "这段后来被删了"});
        await expect(page.locator(SEL.dock).locator("[data-comment-id]")).toHaveCount(1);
    });

    test("作者置顶段评：发出置顶请求，条目出现“取消置顶”", async ({page, fake}) => {
        fake.session = "user";
        const id = fake.seedComment({targetType: "paragraph", chapterId: "c_1", paragraphKey: "p_1", authorId: 2, body: "第一条段评"});
        fake.seedComment({targetType: "paragraph", chapterId: "c_1", paragraphKey: "p_1", authorId: 3, body: "第二条段评"});
        await openReader(page);
        await openParagraphDock(page, "p_1");
        const thread = page.locator(SEL.comment(id));
        await expect(thread).toBeVisible();
        await thread.getByRole("button", {name: "置顶", exact: true}).click();
        await expect.poll(() => fake.writes.some((write) => write.method === "POST" && write.path === `/comments/${id}/pin`)).toBe(true);
        await expect(page.locator(SEL.comment(id)).getByRole("button", {name: "取消置顶"})).toBeVisible();
        // 置顶的排到最前。
        await expect(page.locator(SEL.dock).locator("[data-comment-id]").first()).toHaveAttribute("data-comment-id", id);
    });

    test("作者隐藏章评：确认后发出隐藏请求，原位变成占位", async ({page, fake}) => {
        fake.session = "user";
        const id = fake.seedComment({targetType: "chapter", chapterId: "c_1", authorId: 2, body: "不合适的章评"});
        // 软删的主楼只有在下面还有可见回复时才留占位；没有回复就整条不出现。
        fake.seedComment({targetType: "chapter", chapterId: "c_1", parentId: id, authorId: 3, body: "路过的回复"});
        await openReader(page);
        await openChapterDock(page);
        await expect(page.locator(SEL.comment(id))).toBeVisible();
        await page.locator(SEL.comment(id)).getByRole("button", {name: "隐藏", exact: true}).first().click();
        await page.getByRole("button", {name: "确认隐藏"}).click();
        await expect.poll(() => fake.writes.some((write) => write.method === "POST" && write.path === `/comments/${id}/hide`)).toBe(true);
        await expect(page.locator(SEL.dock)).toContainText("该评论已被作品作者隐藏");
        await expect(page.locator(SEL.dock)).toContainText("路过的回复");
        await expect(page.locator(SEL.dock)).not.toContainText("不合适的章评");
    });

    test("评论作者删除自己的段评：确认后发出删除请求，原位变成占位", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        const id = fake.seedComment({targetType: "paragraph", chapterId: "c_1", paragraphKey: "p_1", authorId: 2, body: "我自己写的"});
        fake.seedComment({targetType: "paragraph", chapterId: "c_1", paragraphKey: "p_1", parentId: id, authorId: 3, body: "路过的回复"});
        await openReader(page);
        await openParagraphDock(page, "p_1");
        await page.locator(SEL.comment(id)).getByRole("button", {name: "删除", exact: true}).click();
        await page.getByRole("button", {name: "确认删除"}).click();
        await expect.poll(() => fake.writes.some((write) => write.method === "DELETE" && write.path === `/comments/${id}`)).toBe(true);
        await expect(page.locator(SEL.dock)).toContainText("该评论已被作者删除");
        await expect(page.locator(SEL.dock)).toContainText("路过的回复");
        await expect(page.locator(SEL.dock)).not.toContainText("我自己写的");
    });

    test("管理员下架章评：确认后发出下架请求，原位变成占位", async ({page, fake}) => {
        fake.session = "admin";
        fake.userId = 3;
        fake.displayName = "管理员";
        const id = fake.seedComment({targetType: "chapter", chapterId: "c_1", authorId: 2, body: "违规内容"});
        fake.seedComment({targetType: "chapter", chapterId: "c_1", parentId: id, authorId: 3, body: "路过的回复"});
        await openReader(page);
        await openChapterDock(page);
        await page.locator(SEL.comment(id)).getByRole("button", {name: "下架评论"}).first().click();
        await page.getByRole("button", {name: "确认下架"}).click();
        await expect.poll(() => fake.writes.some((write) => write.method === "POST" && write.path === `/admin/comments/${id}/remove`)).toBe(true);
        await expect(page.locator(SEL.dock)).toContainText("该评论已被管理员下架");
        await expect(page.locator(SEL.dock)).toContainText("路过的回复");
        await expect(page.locator(SEL.dock)).not.toContainText("违规内容");
    });
});

// ---- 方言块的对比度 ----

/** 在页面里算一组元素的文字对比度（WCAG）：背景沿祖先合成到不透明为止。 */
async function textContrasts(page: Page, selectors: readonly string[]): Promise<{selector: string; ratio: number | null; color: string}[]> {
    return page.evaluate((list) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext("2d", {willReadFrequently: true})!;
        const parse = (css: string): [number, number, number, number] => {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = "#000";
            context.fillStyle = css;
            context.fillRect(0, 0, 1, 1);
            const data = context.getImageData(0, 0, 1, 1).data;
            return [data[0]!, data[1]!, data[2]!, data[3]! / 255];
        };
        const over = (top: [number, number, number, number], bottom: [number, number, number]): [number, number, number] => [
            top[0] * top[3] + bottom[0] * (1 - top[3]),
            top[1] * top[3] + bottom[1] * (1 - top[3]),
            top[2] * top[3] + bottom[2] * (1 - top[3]),
        ];
        const channel = (value: number): number => {
            const unit = value / 255;
            return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
        };
        const luminance = (rgb: [number, number, number]): number => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
        return list.map((selector) => {
            const element = document.querySelector<HTMLElement>(selector);
            if (element === null) return {selector, ratio: null, color: ""};
            const layers: [number, number, number, number][] = [];
            for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
                const layer = parse(getComputedStyle(node).backgroundColor);
                if (layer[3] > 0) layers.push(layer);
                if (layer[3] >= 0.999) break;
            }
            let background: [number, number, number] = [255, 255, 255];
            for (const layer of layers.reverse()) background = over(layer, background);
            const computed = getComputedStyle(element).color;
            const ink = over(parse(computed), background);
            const [light, dark] = [luminance(ink), luminance(background)].sort((a, b) => b - a) as [number, number];
            return {selector, ratio: (light + 0.05) / (dark + 0.05), color: computed};
        });
    }, selectors);
}

test.describe("方言块", () => {
    test.use({viewport: {width: 1440, height: 900}});

    for (const scheme of ["light", "dark"] as const) {
        test(`${scheme === "light" ? "亮" : "暗"}色下文字色、高亮、标注块与引用的对比度不低于 4.5`, async ({page, fake}) => {
            const colors = ["red", "orange", "gold", "green", "teal", "blue", "purple", "gray"];
            fake.blocksOverride["c_1"] = [
                {
                    blockIndex: 0,
                    paragraphKey: "p_0",
                    commentable: true,
                    blockType: "paragraph",
                    renderedHtml: `<p>${colors.map((color) => `<span data-color="${color}">文字色${color}</span>`).join("，")}</p>`,
                },
                {
                    blockIndex: 1,
                    paragraphKey: "p_1",
                    commentable: true,
                    blockType: "paragraph",
                    renderedHtml: `<p>${colors.map((color) => `<mark data-color="${color}">高亮${color}</mark>`).join("，")}</p>`,
                },
                ...(["note", "tip", "warning", "danger"] as const).map((kind, offset) => ({
                    blockIndex: 2 + offset,
                    paragraphKey: `p_${String(2 + offset)}`,
                    commentable: true,
                    blockType: "callout",
                    renderedHtml: `<aside class="nb-callout" data-kind="${kind}"><p class="nb-callout-title">${kind} 标题</p><p>${kind} 正文内容，写得够长以便取样。</p></aside>`,
                })),
                {blockIndex: 6, paragraphKey: "p_6", commentable: true, blockType: "quote", renderedHtml: "<blockquote><p>城里没有钟。</p><p>——守灯人</p></blockquote>"},
            ];
            await page.emulateMedia({colorScheme: scheme});
            await openReader(page);
            await expect(page.locator(`${SEL.block}[data-block-index="6"]`)).toBeVisible();

            const targets = [
                ...colors.map((color) => `span[data-color="${color}"]`),
                ...colors.map((color) => `mark[data-color="${color}"]`),
                ...(["note", "tip", "warning", "danger"] as const).flatMap((kind) => [`.nb-callout[data-kind="${kind}"] .nb-callout-title`, `.nb-callout[data-kind="${kind}"] p:not(.nb-callout-title)`]),
                "blockquote p",
            ];
            const measured = await textContrasts(page, targets);
            const failures = measured.filter((item) => item.ratio === null || item.ratio < 4.5).map((item) => `${item.selector} ${item.color} ${item.ratio === null ? "不存在" : item.ratio.toFixed(2)}`);
            expect(failures, `${scheme} 下对比度不足的元素`).toEqual([]);
        });
    }
});

/** 页面里已加载完的字体片，按字体族分组计数。字体片是 `unicode-range` 切好的，没用到的族一片也不会下载。 */
function loadedFontFaces(page: Page): Promise<Record<string, number>> {
    return page.evaluate(() => {
        const counts: Record<string, number> = {};
        for (const face of document.fonts) {
            if (face.status !== "loaded") continue;
            const family = face.family.replace(/^["']|["']$/gu, "");
            counts[family] = (counts[family] ?? 0) + 1;
        }
        return counts;
    });
}

test.describe("字体", () => {
    test.use({viewport: {width: 1440, height: 900}});

    const SERIF = "Noto Serif SC";
    const KAI = "LXGW WenKai GB Screen";

    for (const [fontFamily, label] of [["serif", "宋体"], ["kai", "楷体"], ["sans", "黑体"]] as const) {
        test(`14d 字体偏好选${label}：正文取对应的字体族，只下载这一款用到的字体片，旧存档的值仍有效`, async ({page}) => {
            // 偏好存档写成旧版形状的子集：只有字体一项，别的字段缺失回缺省，证明旧存档与新取值兼容。
            await page.addInitScript(
                ([key, value]) => localStorage.setItem(key!, JSON.stringify({fontFamily: value})),
                [PREFS_KEY, fontFamily] as const,
            );
            await openReader(page);

            const stack = await page.locator(`${SEL.block}`).first().evaluate((element) => getComputedStyle(element.querySelector("p") ?? element).fontFamily);
            if (fontFamily === "serif") expect(stack).toMatch(/^"?Noto Serif SC"?,/u);
            else if (fontFamily === "kai") expect(stack).toMatch(/^"?LXGW WenKai GB Screen"?,/u);
            else expect(stack).not.toMatch(/Noto Serif SC|LXGW/u);

            // 字体样式表在后台加载，字体片随后到位：等“加载完成”这个可观察状态，不按固定时长等。
            if (fontFamily === "sans") {
                await frames(page);
                const loaded = await loadedFontFaces(page);
                expect({[SERIF]: loaded[SERIF] ?? 0, [KAI]: loaded[KAI] ?? 0}, "黑体用系统字体，内置字体片一片也不该下载").toEqual({[SERIF]: 0, [KAI]: 0});
                return;
            }
            const own = fontFamily === "serif" ? SERIF : KAI;
            const other = fontFamily === "serif" ? KAI : SERIF;
            await expect.poll(async () => (await loadedFontFaces(page))[own] ?? 0, {message: `${own} 的字体片加载完成`}).toBeGreaterThan(0);
            expect((await loadedFontFaces(page))[other] ?? 0, `没选的 ${other} 不下载`).toBe(0);
        });
    }
});
