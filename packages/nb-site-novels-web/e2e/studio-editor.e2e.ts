/**
 * 作者工作台写作视图（`/studio/works/:workId`）的富文本编辑器与外壳，黑盒场景，依据 Spec `site/novels` 的输出 26（26a 至 26f）与验收 26。
 *
 * 只经页面上可观察的东西断言：`data-studio-*` 约定（计划 t05 的“测试分工”）、假接口收到的草稿 `contentMd`、请求先后。
 * 约定之外用到的定位点在用例里就近注明：批注卡与链接卡的 `data-comment-*`、`data-link-*`，斜杠菜单与下拉菜单的选项按 ARIA 角色加名称。
 * 桌面 1440x900 与手机 390x844 两种视口：编辑流、工具条、冲突各跑两遍，外壳的几何各自单测。
 */

import type {Locator, Page} from "@playwright/test";

import type {FakeNovels} from "./fake-api";
import {expect, test} from "./fixtures";

const DESKTOP = {width: 1440, height: 900} as const;
const MOBILE = {width: 390, height: 844} as const;
const DRAFT_PATH = "/chapters/c_1/draft";

const bodyOf = (page: Page): Locator => page.locator("[data-studio-editor-body]");
const railOf = (page: Page): Locator => page.locator("[data-studio-status-rail]");
const toolOf = (page: Page, id: string): Locator => page.locator(`[data-studio-tool="${id}"]`);
const savedBodies = (fake: FakeNovels): string[] => fake.writes.filter((write) => write.method === "PUT" && write.path === DRAFT_PATH).map((write) => (write.body as {contentMd: string}).contentMd);
const requestsOf = (fake: FakeNovels, prefix: string): number[] => fake.requests.flatMap((request, index) => (request.startsWith(prefix) ? [index] : []));

/** 开页并等草稿读进编辑器：骨架过去、稿面不再忙。 */
async function openStudio(page: Page, fake: FakeNovels, contentMd?: string): Promise<void> {
    fake.session = "user";
    if (contentMd !== undefined) fake.drafts.c_1.contentMd = contentMd;
    await page.goto("/studio/works/w_1");
    await expect(page.locator("[data-studio-paper]")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator("[data-studio-skeleton]")).toHaveCount(0);
    await expect(bodyOf(page).locator("p, div").first()).toBeVisible();
}

/** 两帧之后：ProseMirror 经 `selectionchange` 异步同步选区，机器忙时晚一拍。 */
const twoFrames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/**
 * 浮层展开后用 Esc 收起。鼠标不移开：点开浮层后鼠标还停在按钮上，工具提示不能先吃掉这次 Esc（26b 要求一次就收起）。
 */
async function escapeFromOpenLayer(page: Page): Promise<void> {
    await page.keyboard.press("Escape");
}

/**
 * 开着的工具提示。reka 给读屏留的那份 `role="tooltip"` 带 `aria-hidden`，默认的角色定位看不到它，要 `includeHidden`；
 * 它在提示开着时才在 DOM 里，所以按“在不在”断言，不按可见。
 */
const tooltipOf = (page: Page): Locator => page.getByRole("tooltip", {includeHidden: true});

/** 三击选中含这段文字的段落，并等选区同步完再返回（见 browser-tests 的“用键盘选字之后”）。 */
async function selectParagraph(page: Page, text: string): Promise<void> {
    await bodyOf(page).locator("p, h1, h2, h3", {hasText: text}).first().click({clickCount: 3});
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(0);
    await twoFrames(page);
}

/** 光标放到含这段文字的段落末尾。 */
async function caretAtEndOf(page: Page, text: string): Promise<void> {
    await bodyOf(page).locator("p, h1, h2, h3", {hasText: text}).first().click();
    await page.keyboard.press("End");
    await twoFrames(page);
}

/**
 * 浮在稿面之上的层：reka 的定位外框、nb-ui 的锚定浮层与建议菜单、对话框、菜单、列表框、提示与固定工具条之外的 toolbar。
 * 只数看得见的：reka 给读屏留的隐藏副本不算。选中文字“不弹浮动条”要靠它断言，所以另有用例在方言块里光标处对照，证明它看得到浮层。
 */
const floatingLayers = (page: Page): Locator =>
    page
        .locator("[data-reka-popper-content-wrapper], [data-anchored-popover], [data-suggestion-menu], [role=dialog], [role=menu], [role=listbox], [role=tooltip], [role=toolbar]:not([data-studio-toolbar] *):not([data-studio-toolbar])")
        .filter({visible: true});

const codePoints = (text: string): number => [...text].length;

/** 造恰好 `count` 个码点的草稿：每 400 个码点一段，段间 `\n\n` 也计入；`fill` 是段落里用的字（可以是增补平面字）。 */
function draftOfLength(count: number, fill = "字"): string {
    const paragraphs: string[] = [];
    let used = 0;
    while (used < count) {
        const room = count - used - (paragraphs.length > 0 ? 2 : 0);
        const length = Math.min(400, room);
        if (length <= 0) break;
        paragraphs.push(fill.repeat(length));
        used += length + (paragraphs.length > 1 ? 2 : 0);
    }
    return paragraphs.join("\n\n");
}

/** 点“发布本章”后弹出发布对话框（修订备注），确认是它的最后一个按钮。 */
async function confirmPublish(page: Page): Promise<void> {
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button").last().click();
}

interface Geometry {
    readonly paperY: number;
    readonly paperHeight: number;
    readonly railY: number;
    readonly railHeight: number;
    /** 状态轨里最左边一个叶子元素（图标、圆点或文字）的左缘。 */
    readonly leftX: number;
}

/** 稿面纸张与状态轨的位置、高度，以及状态轨最左端的叶子元素；用叶子元素而不是某个类名，状态不同时左端是圆点或图标。 */
const measureShell = (page: Page): Promise<Geometry> =>
    page.evaluate(() => {
        const paper = document.querySelector("[data-studio-paper]")!.getBoundingClientRect();
        const rail = document.querySelector("[data-studio-status-rail]")!;
        const railBox = rail.getBoundingClientRect();
        const leaves = Array.from(rail.querySelectorAll("*")).filter((element) => element.children.length === 0 && element.getBoundingClientRect().width > 0);
        return {paperY: paper.y, paperHeight: paper.height, railY: railBox.y, railHeight: railBox.height, leftX: Math.min(...leaves.map((element) => element.getBoundingClientRect().x))};
    });

const overflows = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

for (const [name, viewport] of [["桌面 1440", DESKTOP], ["手机 390", MOBILE]] as const) {
    test.describe(`编辑与保存（${name}）`, () => {
        test.use({viewport});

        test("验收 26：输入、加粗（快捷键与工具条）、斜杠插提示块、写批注；自动保存后草稿是方言写法，没动的段落字节不变", async ({page, fake}) => {
            const A = "第一段保持原样。";
            const B = "第二段用快捷键加粗。";
            const C = "第三段用工具条加粗。";
            const D = "第四段要写批注。";
            await openStudio(page, fake, [A, B, C, D].join("\n\n"));

            // 在末尾另起一段输入，再另起一行用斜杠插提示块。
            await caretAtEndOf(page, D);
            await page.keyboard.press("Enter");
            await page.keyboard.type("新写的一句。");
            await expect(railOf(page)).toHaveAttribute("data-state", "dirty");
            await page.keyboard.press("Enter");
            await page.keyboard.type("/");
            const slash = page.locator("[data-studio-slash]");
            await expect(slash).toBeVisible();
            await slash.getByRole("option", {name: "提示块"}).click();
            await expect(slash).toHaveCount(0);
            await page.keyboard.type("提示内容");

            // 加粗：一段用快捷键，一段用工具条。
            await selectParagraph(page, B);
            await page.keyboard.press("ControlOrMeta+b");
            await expect(toolOf(page, "bold")).toHaveAttribute("aria-pressed", "true");
            await selectParagraph(page, C);
            await toolOf(page, "bold").click();
            await expect(bodyOf(page).locator("strong", {hasText: C})).toBeVisible();

            // 批注：选中一段，点批注，写意见，添加。
            await selectParagraph(page, D);
            await toolOf(page, "comment").click();
            await page.locator("[data-comment-input]").fill("这里改成黄昏");
            await page.locator("[data-comment-save]").click();
            await expect(page.locator("[data-studio-note-count]")).toHaveText("1");

            const expected = [A, `**${B}**`, `**${C}**`, `<comment body="这里改成黄昏">${D}</comment>`, "新写的一句。", "> [!NOTE]\n> 提示内容"].join("\n\n");
            await expect.poll(() => fake.drafts.c_1.contentMd, {message: "自动保存后的草稿"}).toBe(expected);
            await expect(railOf(page)).toHaveAttribute("data-state", "saved");
            // 没动过的第一段在每一次保存里都原样。
            expect(savedBodies(fake).every((saved) => saved.startsWith(`${A}\n\n`))).toBe(true);
        });

        test("26b：固定工具条十五个按钮都在，空选区时撤销、重做、批注禁用；按下态随选区变；每个按钮都有可见的效果；选中文字不弹浮动条", async ({page, fake}) => {
            const P1 = "普通的一段。";
            const P2 = "带粗体的一段。";
            const P3 = "要居中的一段。";
            const P4 = "要成提示块的一段。";
            await openStudio(page, fake, [P1, P2, P3, P4].join("\n\n"));

            const ids = ["undo", "redo", "block", "bold", "italic", "strike", "color", "bullet", "ordered", "quote", "callout", "align", "comment", "link", "more"];
            await expect(page.locator("[data-studio-tool]")).toHaveCount(ids.length);
            for (const id of ids) await expect(toolOf(page, id), id).toHaveCount(1);
            for (const id of ids.filter((id) => !["undo", "redo", "comment"].includes(id))) await expect(toolOf(page, id), `${id} 可用`).toBeEnabled();
            for (const id of ["undo", "redo", "comment"]) await expect(toolOf(page, id), `${id} 空选区时禁用`).toBeDisabled();

            // 撤销与重做：输入后可撤销，撤销后可重做，来回之后稿子不变。
            await caretAtEndOf(page, P3);
            await page.keyboard.type("甲");
            await expect(bodyOf(page)).toContainText(`${P3}甲`);
            await toolOf(page, "undo").click();
            await expect(bodyOf(page)).not.toContainText(`${P3}甲`);
            await expect(toolOf(page, "redo")).toBeEnabled();
            await toolOf(page, "redo").click();
            await expect(bodyOf(page)).toContainText(`${P3}甲`);
            await toolOf(page, "undo").click();
            await expect(bodyOf(page)).not.toContainText(`${P3}甲`);

            // 行内与块级的开关按钮：开则按下、稿面出现对应元素，再点一下复原。
            await selectParagraph(page, P2);
            await expect(toolOf(page, "comment")).toBeEnabled();
            // 选中文字时没有浮动条：等选区同步、浮层若要出现也该出现了（两帧），再看页面上没有任何浮层。
            // 固定工具条是页面上唯一的 toolbar。方言块里光标处会弹编辑条，对照用例见“选中文字不弹浮动条”。
            await twoFrames(page);
            await expect(floatingLayers(page)).toHaveCount(0);
            await expect(page.locator("[role=toolbar]")).toHaveCount(1);
            for (const [id, element] of [["bold", "strong"], ["italic", "em"], ["strike", "s, del"], ["bullet", "ul > li"], ["ordered", "ol > li"], ["quote", "blockquote"]] as const) {
                await expect(toolOf(page, id), `${id} 起始未按下`).toHaveAttribute("aria-pressed", "false");
                await toolOf(page, id).click();
                await expect(toolOf(page, id), `${id} 按下`).toHaveAttribute("aria-pressed", "true");
                await expect(bodyOf(page).locator(element).first(), `${id} 稿面出现 ${element}`).toBeVisible();
                await toolOf(page, id).click();
                await expect(toolOf(page, id), `${id} 复原`).toHaveAttribute("aria-pressed", "false");
                await expect(bodyOf(page).locator(element), `${id} 稿面复原`).toHaveCount(0);
            }
            // 光标移进粗体里按下态跟着变，移出来熄掉。
            await toolOf(page, "bold").click();
            await caretAtEndOf(page, P2);
            await expect(toolOf(page, "bold")).toHaveAttribute("aria-pressed", "true");
            await caretAtEndOf(page, P1);
            await expect(toolOf(page, "bold")).toHaveAttribute("aria-pressed", "false");
            await selectParagraph(page, P2);
            await toolOf(page, "bold").click();
            await expect(toolOf(page, "bold")).toHaveAttribute("aria-pressed", "false");

            // 菜单与浮层型的按钮：展开、关掉；块类型菜单能改成一级标题。
            for (const id of ["color", "align", "more"]) {
                await toolOf(page, id).click();
                await expect(toolOf(page, id), `${id} 展开`).toHaveAttribute("aria-expanded", "true");
                // aria-expanded 先于浮层挂上：等浮层真出现再收，免得 Esc 落在它还没接管键盘的时候（机器忙时会）。
                await expect(page.getByRole(id === "color" ? "dialog" : "menu").last()).toBeVisible();
                // 再点一次触发器收起（色板的 Esc 见下面单独的用例）。
                if (id === "color") await toolOf(page, id).click();
                else await escapeFromOpenLayer(page);
                await expect(toolOf(page, id), `${id} 收起`).toHaveAttribute("aria-expanded", "false");
            }
            await selectParagraph(page, P1);
            await toolOf(page, "block").click();
            await page.getByRole("menuitemradio", {name: /一级标题/u}).click();
            await expect(bodyOf(page).locator("h1", {hasText: P1})).toBeVisible();
            await selectParagraph(page, P3);
            await toolOf(page, "align").click();
            await page.getByRole("menuitemradio", {name: "居中对齐"}).click();
            await caretAtEndOf(page, P4);
            await toolOf(page, "callout").click();
            await expect(bodyOf(page).locator("[data-callout]")).toBeVisible();

            // 批注卡与链接卡：打开再关。
            await selectParagraph(page, P2);
            await toolOf(page, "comment").click();
            await expect(page.locator("[data-comment-input]")).toBeVisible();
            await page.locator("[data-comment-cancel]").click();
            await expect(page.locator("[data-comment-input]")).toHaveCount(0);
            await selectParagraph(page, P2);
            await toolOf(page, "link").click();
            await expect(page.locator("[data-link-href-input]")).toBeVisible();
            await page.locator("[data-link-close]").click();
            await expect(page.locator("[data-link-href-input]")).toHaveCount(0);

            // 上面的开关来回、撤销来回之后，没动的段落字节不变；动过的是预期的写法。
            const expected = [`# ${P1}`, P2, `<align value="center">\n${P3}\n</align>`, `> [!NOTE]\n> ${P4}`].join("\n\n");
            await expect.poll(() => fake.drafts.c_1.contentMd).toBe(expected);
        });

        // 对照“选中文字不弹浮动条”：浮层定位器在会弹浮层的场景里必须数得到，否则那条否定断言可能空过。
        test("26b：光标进提示块时弹出方言编辑条（浮层定位器看得到），选中普通文字则没有浮层", async ({page, fake}) => {
            await openStudio(page, fake, "前一段。\n\n> [!NOTE]\n> 提示内容\n\n后一段。");
            await expect(floatingLayers(page)).toHaveCount(0);
            await bodyOf(page).locator("[data-callout]").getByText("提示内容").click();
            await expect(page.locator("[data-studio-dialect-bar]")).toBeVisible();
            await expect(floatingLayers(page)).not.toHaveCount(0);

            await selectParagraph(page, "后一段。");
            await expect(page.locator("[data-studio-dialect-bar]")).toHaveCount(0);
            await twoFrames(page);
            await expect(floatingLayers(page)).toHaveCount(0);
        });

        test("26b：空行输入 / 唤出块插入菜单，Esc 收起；选中块后插入", async ({page, fake}) => {
            await openStudio(page, fake, "前一段。");
            await caretAtEndOf(page, "前一段。");
            await page.keyboard.press("Enter");
            const slash = page.locator("[data-studio-slash]");
            await expect(slash).toHaveCount(0);
            await page.keyboard.type("/");
            await expect(slash).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(slash).toHaveCount(0);
            await page.keyboard.press("Backspace");
            await page.keyboard.type("/");
            await expect(slash).toBeVisible();
            await slash.getByRole("option", {name: "引用"}).click();
            await expect(slash).toHaveCount(0);
            await expect(bodyOf(page).locator("blockquote")).toBeVisible();
            await page.keyboard.type("引的话");
            await expect.poll(() => fake.drafts.c_1.contentMd).toBe("前一段。\n\n> 引的话");
        });

        test("26b：对齐与更多的菜单，按 Esc 一次就收起", async ({page, fake}) => {
            await openStudio(page, fake, "一段。");
            await selectParagraph(page, "一段。");
            for (const id of ["align", "more"]) {
                await toolOf(page, id).click();
                await expect(toolOf(page, id), `${id} 展开`).toHaveAttribute("aria-expanded", "true");
                await expect(page.getByRole("menu").last()).toBeVisible();
                await escapeFromOpenLayer(page);
                await expect(toolOf(page, id), `${id} 收起`).toHaveAttribute("aria-expanded", "false");
            }
        });

        // 色板展开后焦点落在一个色块上，色块的工具提示随焦点冒出来（nb-ui 的色板自带）：Esc 不能先被提示吃掉。
        test("26b：色板展开后按 Esc 一次就收起", async ({page, fake}) => {
            await openStudio(page, fake, "一段。");
            await selectParagraph(page, "一段。");
            await toolOf(page, "color").click();
            await expect(page.getByRole("dialog")).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(toolOf(page, "color")).toHaveAttribute("aria-expanded", "false", {timeout: 2_000});
            await expect(page.getByRole("dialog")).toHaveCount(0);
        });

        // 手机没有悬停，下拉触发器的工具提示只在桌面。
        if (viewport === DESKTOP) {
            test("26b：鼠标停在按钮上、提示已冒出来时点开下拉，提示随即收起，按 Esc 一次就收起浮层", async ({page, fake}) => {
                await openStudio(page, fake, "一段。");
                await selectParagraph(page, "一段。");
                for (const id of ["block", "align", "more"]) {
                    await toolOf(page, id).hover();
                    // 工具提示有出现延迟：等它出现再点，免得没有提示的一遍空过。
                    await expect(tooltipOf(page), `${id} 悬停提示`).toBeAttached();
                    await toolOf(page, id).click();
                    await expect(page.getByRole("menu").last()).toBeVisible();
                    await expect(toolOf(page, id), `${id} 展开`).toHaveAttribute("aria-expanded", "true");
                    await expect(tooltipOf(page), `${id} 展开后提示收起`).toHaveCount(0);
                    await page.keyboard.press("Escape");
                    await expect(toolOf(page, id), `${id} 收起`).toHaveAttribute("aria-expanded", "false", {timeout: 2_000});
                    await expect(page.getByRole("menu")).toHaveCount(0);
                    // 鼠标移开，免得下一轮的悬停没有“进入”事件。
                    await page.mouse.move(5, (page.viewportSize()?.height ?? 0) - 5);
                    await expect(tooltipOf(page)).toHaveCount(0);
                }
            });
        }

        test("26d：另一个标签页先保存，本页自动保存得到 409，状态轨给出“载入”与“覆盖”，冲突期间不再保存；载入后本地输入被丢弃并重读", async ({page, fake}) => {
            await openStudio(page, fake, "本页读到的稿。");
            fake.remoteSave("c_1", "另一个标签页先存的稿。");
            await caretAtEndOf(page, "本页读到的稿。");
            await page.keyboard.type("本页新写的");
            await expect(railOf(page)).toHaveAttribute("data-state", "conflict");
            await expect(page.locator("[data-studio-load-remote]")).toBeVisible();
            await expect(page.locator("[data-studio-overwrite-remote]")).toBeVisible();
            // 服务端的稿没被本页的 409 请求动过；本页只发过一次保存。
            expect(fake.drafts.c_1.contentMd).toBe("另一个标签页先存的稿。");
            expect(savedBodies(fake)).toEqual(["本页读到的稿。本页新写的"]);

            // 载入前有确认框：先说明本页未保存的修改会被替换；选“保留本地修改”什么都不变。
            await page.locator("[data-studio-load-remote]").click();
            const confirm = page.getByRole("alertdialog");
            await expect(confirm).toContainText("未保存的修改将被远端版本替换");
            await confirm.getByRole("button", {name: "保留本地修改"}).click();
            await expect(confirm).toHaveCount(0);
            await expect(railOf(page)).toHaveAttribute("data-state", "conflict");
            await expect(bodyOf(page)).toHaveText("本页读到的稿。本页新写的");
            await page.locator("[data-studio-load-remote]").click();
            await confirm.getByRole("button", {name: "载入远端草稿"}).click();
            await expect(bodyOf(page)).toHaveText("另一个标签页先存的稿。");
            await expect(railOf(page)).toHaveAttribute("data-state", "saved");
            await expect(page.locator("[data-studio-load-remote]")).toHaveCount(0);
            // 载入后本页的输入没有再被存上去。
            expect(fake.drafts.c_1.contentMd).toBe("另一个标签页先存的稿。");
            expect(savedBodies(fake)).toHaveLength(1);
        });

        test("26d：冲突时选“覆盖”，草稿为本页的内容", async ({page, fake}) => {
            await openStudio(page, fake, "本页读到的稿。");
            fake.remoteSave("c_1", "另一个标签页先存的稿。");
            await caretAtEndOf(page, "本页读到的稿。");
            await page.keyboard.type("本页新写的");
            await expect(railOf(page)).toHaveAttribute("data-state", "conflict");

            await page.locator("[data-studio-overwrite-remote]").click();
            await expect.poll(() => fake.drafts.c_1.contentMd).toBe("本页读到的稿。本页新写的");
            await expect(railOf(page)).toHaveAttribute("data-state", "saved");
            await expect(page.locator("[data-studio-overwrite-remote]")).toHaveCount(0);
            await expect(bodyOf(page)).toHaveText("本页读到的稿。本页新写的");
        });

        test("26d：状态在原位切换，不推动稿面：已保存、未保存、保存中、保存失败、远端已更新各态下，稿面与状态轨的位置与高度不变，状态轨左端文字不横移", async ({page, fake}) => {
            await openStudio(page, fake, "一段。");
            /** 量稿面、状态轨与状态轨里最左边一个叶子元素；等同一态下连续两次量到的值相同（过渡收完）再返回。 */
            const geometry = async (state: string): Promise<Geometry> => {
                await expect(railOf(page)).toHaveAttribute("data-state", state);
                let last = await measureShell(page);
                await expect.poll(async () => {
                    const next = await measureShell(page);
                    const same = JSON.stringify(next) === JSON.stringify(last);
                    last = next;
                    return same;
                }, {message: `${state} 态的几何稳定`}).toBe(true);
                return last;
            };
            const saved = await geometry("saved");
            expect(saved.railHeight, "状态轨常驻定高").toBe(name === "桌面 1440" ? 44 : 52);

            let release!: () => void;
            fake.draftSaveGate = new Promise<void>((resolve) => {
                release = resolve;
            });
            await caretAtEndOf(page, "一段。");
            await page.keyboard.type("甲");
            // 未保存只停约 1.5 秒（自动保存的防抖）：打完字立刻量。
            const dirty = await geometry("dirty");
            // 自动保存发出后被假接口扣住：停在保存中。
            const saving = await geometry("saving");
            fake.draftSaveFails = true;
            release();
            const error = await geometry("error");
            // 重试时另一个标签页已先保存：409，远端已更新。
            fake.draftSaveFails = false;
            fake.draftSaveGate = null;
            fake.remoteSave("c_1", "另一个标签页先存的稿。");
            await page.locator("[data-studio-save-retry]").click();
            const conflict = await geometry("conflict");
            await page.locator("[data-studio-overwrite-remote]").click();
            const overwritten = await geometry("saved");

            for (const [label, shot] of [["未保存", dirty], ["保存中", saving], ["保存失败", error], ["远端已更新", conflict], ["覆盖之后的已保存", overwritten]] as const) {
                expect(shot.paperY, `${label}：稿面纵向位置`).toBeCloseTo(saved.paperY, 0);
                expect(shot.paperHeight, `${label}：稿面高度`).toBeCloseTo(saved.paperHeight, 0);
                expect(shot.railY, `${label}：状态轨纵向位置`).toBeCloseTo(saved.railY, 0);
                expect(shot.railHeight, `${label}：状态轨高度`).toBeCloseTo(saved.railHeight, 0);
                expect(shot.leftX, `${label}：状态轨左端文字不横移`).toBeCloseTo(saved.leftX, 0);
            }
        });
    });
}

test.describe("方言、上限与链接（桌面 1440）", () => {
    test.use({viewport: DESKTOP});

    test("26a：含 <html>、图片、脚注、数学的草稿读入后，改别处保存，这些块的字节不丢", async ({page, fake}) => {
        const blocks = [
            "<html>\n<div class=\"x\">原样 HTML <b>不要动</b></div>\n</html>",
            "![一张图](https://example.com/a.png)",
            "脚注引用在这里[^1]。\n\n[^1]: 脚注的内容，写两行\n    第二行缩进。",
            "$$\nE = mc^2 \\\\ a_1 + b_2\n$$",
        ];
        const first = "前面一段普通文字。";
        const last = "最后一段会被改。";
        const original = [first, ...blocks, last].join("\n\n");
        await openStudio(page, fake, original);

        await caretAtEndOf(page, last);
        await page.keyboard.type("改过");
        await expect.poll(() => fake.drafts.c_1.contentMd).toBe([first, ...blocks, `${last}改过`].join("\n\n"));
        // 每一次保存里这些块都在，不是最后一次才凑齐。
        for (const saved of savedBodies(fake)) for (const block of blocks) expect(saved).toContain(block);
    });

    test("26c：字数是发布时的口径（被批注的正文计入、意见不计）；批注数在状态轨", async ({page, fake}) => {
        await openStudio(page, fake, "雾港灯塔\n\n<comment body=\"这是一段相当长的批注意见不计字数\">被批注的字</comment>");
        // 4 + 5：意见里的字不算。
        await expect(page.locator("[data-studio-word-count]")).toHaveText("9");
        await expect(page.locator("[data-studio-note-count]")).toHaveText("1");
    });

    test("26c：80% 起状态轨显示“当前 / 上限”徽标，79,999 个码点时没有", async ({page, fake}) => {
        await openStudio(page, fake, draftOfLength(79_999));
        await expect(page.locator("[data-studio-word-count]")).toBeVisible();
        await expect(page.locator("[data-studio-limit-badge]")).toHaveCount(0);
        await caretAtEndOf(page, "字");
        await page.keyboard.insertText("字");
        await expect(page.locator("[data-studio-limit-badge]")).toContainText(/80,000\s*\/\s*100,000/u);
        await expect(page.locator("[data-studio-save-draft]")).toBeEnabled();
        await expect(page.locator("[data-studio-publish]")).toBeEnabled();
    });

    test("26c：超过 100,000 个码点时保存与发布禁用、不发保存请求；回到上限内恢复。码点按字数而不是 UTF-16 长度", async ({page, fake}) => {
        // 一半是增补平面的字（一个码点占两个 UTF-16 单元）：UTF-16 长度远超 10 万，码点数是 99,999，仍在上限内。
        const wide = draftOfLength(99_999, "𠀀");
        expect(codePoints(wide)).toBe(99_999);
        expect(wide.length).toBeGreaterThan(100_000);
        await openStudio(page, fake, wide);
        await expect(page.locator("[data-studio-save-draft]")).toBeEnabled();
        await expect(page.locator("[data-studio-publish]")).toBeEnabled();

        await caretAtEndOf(page, "𠀀");
        await page.keyboard.insertText("字字");
        await expect(page.locator("[data-studio-limit-badge]")).toContainText("100,001");
        await expect(page.locator("[data-studio-save-draft]")).toBeDisabled();
        await expect(page.locator("[data-studio-publish]")).toBeDisabled();

        // 退回 100,000：恢复，并且自动保存发出的稿从没超限（前面超限时没有发过请求）。
        await page.keyboard.press("Backspace");
        await expect(page.locator("[data-studio-save-draft]")).toBeEnabled();
        await expect(page.locator("[data-studio-publish]")).toBeEnabled();
        await expect.poll(() => savedBodies(fake).length).toBeGreaterThan(0);
        for (const saved of savedBodies(fake)) expect(codePoints(saved)).toBeLessThanOrEqual(100_000);
    });

    test("26b：链接只认 http、https、mailto；设 https 成功，ftp 与 javascript 被拒并有提示，草稿里没有它们", async ({page, fake}) => {
        const A = "第一段设 https。";
        const B = "第二段设 ftp。";
        const C = "第三段设 javascript。";
        const D = "第四段设 mailto。";
        const E = "第五段用来触发最后一次保存。";
        await openStudio(page, fake, [A, B, C, D, E].join("\n\n"));
        const setLink = async (text: string, href: string): Promise<void> => {
            await selectParagraph(page, text);
            await toolOf(page, "link").click();
            await page.locator("[data-link-href-input]").fill(href);
            await page.locator("[data-link-href-input]").press("Enter");
        };

        await setLink(A, "https://example.com/a");
        await expect(page.locator("[data-link-href-input]")).toHaveCount(0);
        for (const [text, href] of [[B, "ftp://example.com/x"], [C, "javascript:alert(1)"]] as const) {
            await setLink(text, href);
            await expect(page.locator("[data-link-error]"), `${href} 有提示`).toBeVisible();
            await expect(page.locator("[data-link-error]")).not.toBeEmpty();
            await page.locator("[data-link-close]").click();
            await expect(page.locator("[data-link-href-input]")).toHaveCount(0);
        }
        await setLink(D, "mailto:me@example.com");
        await expect(page.locator("[data-link-href-input]")).toHaveCount(0);

        // 最后一次保存之后再核对：拒绝的两种协议不在任何一次保存里。
        await caretAtEndOf(page, E);
        await page.keyboard.type("完");
        const expected = [`[${A}](https://example.com/a)`, B, C, `[${D}](mailto:me@example.com)`, `${E}完`].join("\n\n");
        await expect.poll(() => fake.drafts.c_1.contentMd).toBe(expected);
        for (const saved of savedBodies(fake)) expect(saved).not.toMatch(/ftp:|javascript:/u);
    });
});

test.describe("切章、发布与离开前先保存（桌面 1440）", () => {
    test.use({viewport: DESKTOP});

    const BASE = "渡口的雾。";
    const PUT_C1 = "PUT /api/novels/v1/chapters/c_1/draft";

    test("26d：刚输入就切章，先把本章存下再读新章；目录树当前章标记跟着换", async ({page, fake}) => {
        await openStudio(page, fake, BASE);
        const chapter = (id: string): Locator => page.locator(`[data-studio-chapter="${id}"]`);
        await expect(chapter("c_1")).toHaveAttribute("aria-current", "true");
        await expect(chapter("c_2")).not.toHaveAttribute("aria-current", "true");

        await caretAtEndOf(page, BASE);
        await page.keyboard.type("未存的字");
        await chapter("c_2").click();
        await expect(chapter("c_2")).toHaveAttribute("aria-current", "true");
        await expect(chapter("c_1")).not.toHaveAttribute("aria-current", "true");
        await expect(bodyOf(page)).toContainText("渡口的船夫不说话");

        expect(fake.drafts.c_1.contentMd).toBe(`${BASE}未存的字`);
        const put = requestsOf(fake, PUT_C1);
        const read = requestsOf(fake, "GET /api/novels/v1/chapters/c_2/draft");
        expect(put).toHaveLength(1);
        expect(put[0]).toBeLessThan(read[0]!);
    });

    test("26d：本章存不下时切章留在原章，状态轨给重试，重试成功后再切", async ({page, fake}) => {
        await openStudio(page, fake, BASE);
        fake.draftSaveFails = true;
        await caretAtEndOf(page, BASE);
        await page.keyboard.type("未存的字");
        await page.locator('[data-studio-chapter="c_2"]').click();
        await expect(railOf(page)).toHaveAttribute("data-state", "error");
        await expect(page.locator('[data-studio-chapter="c_1"]')).toHaveAttribute("aria-current", "true");
        await expect(bodyOf(page)).toContainText(`${BASE}未存的字`);
        expect(requestsOf(fake, "GET /api/novels/v1/chapters/c_2/draft")).toHaveLength(0);

        fake.draftSaveFails = false;
        await page.locator("[data-studio-save-retry]").click();
        await expect.poll(() => fake.drafts.c_1.contentMd).toBe(`${BASE}未存的字`);
        await expect(railOf(page)).toHaveAttribute("data-state", "saved");
        await page.locator('[data-studio-chapter="c_2"]').click();
        await expect(page.locator('[data-studio-chapter="c_2"]')).toHaveAttribute("aria-current", "true");
    });

    test("26d：刚输入就发布，先保存再发布，发布带的是保存后的草稿版本", async ({page, fake}) => {
        await openStudio(page, fake, BASE);
        await caretAtEndOf(page, BASE);
        await page.keyboard.type("发布前的字");
        await page.locator("[data-studio-publish]").click();
        await confirmPublish(page);
        await expect.poll(() => requestsOf(fake, "POST /api/novels/v1/chapters/c_1/publish").length).toBe(1);

        const put = requestsOf(fake, PUT_C1);
        expect(put).toHaveLength(1);
        expect(put[0]).toBeLessThan(requestsOf(fake, "POST /api/novels/v1/chapters/c_1/publish")[0]!);
        expect(fake.drafts.c_1.contentMd).toBe(`${BASE}发布前的字`);
        const published = fake.writes.find((write) => write.path === "/chapters/c_1/publish")!.body as {expectedDraftVersion: number};
        expect(published.expectedDraftVersion).toBe(fake.drafts.c_1.version);
    });

    test("26d：发布前保存失败则不发布：状态轨报错、没有发布请求；接口恢复后重试保存，再发布才发出请求", async ({page, fake}) => {
        const PUBLISH = "POST /api/novels/v1/chapters/c_1/publish";
        await openStudio(page, fake, BASE);
        fake.draftSaveFails = true;
        await caretAtEndOf(page, BASE);
        await page.keyboard.type("存不下的字");
        await page.locator("[data-studio-publish]").click();
        await confirmPublish(page);
        await expect(railOf(page)).toHaveAttribute("data-state", "error");
        // 发布对话框随这次失败关上（发布的决定已经做出），再看没有发布请求：到这里保存的失败已经落定，不是还没来得及发。
        await expect(page.getByRole("dialog")).toHaveCount(0);
        expect(requestsOf(fake, PUT_C1).length, "保存请求确实发出并失败").toBeGreaterThan(0);
        expect(requestsOf(fake, PUBLISH)).toHaveLength(0);
        expect(fake.drafts.c_1.contentMd).toBe(BASE);

        // 对照：接口恢复后同一条路径能发出发布请求，说明上面的零不是发布入口本身坏了。
        fake.draftSaveFails = false;
        await page.locator("[data-studio-save-retry]").click();
        await expect(railOf(page)).toHaveAttribute("data-state", "saved");
        await page.locator("[data-studio-publish]").click();
        await confirmPublish(page);
        await expect.poll(() => requestsOf(fake, PUBLISH).length).toBe(1);
        expect(fake.drafts.c_1.contentMd).toBe(`${BASE}存不下的字`);
    });

    test("26d：发布被拒回 malformed_comment_tag，状态轨有提示且不指到“第 N 行”", async ({page, fake}) => {
        fake.publishFails = "malformed_comment_tag";
        await openStudio(page, fake, BASE);
        await page.locator("[data-studio-publish]").click();
        await confirmPublish(page);
        await expect.poll(() => requestsOf(fake, "POST /api/novels/v1/chapters/c_1/publish").length).toBe(1);
        await expect(railOf(page)).toContainText("批注");
        await expect(railOf(page)).not.toContainText(/第\s*\d+\s*行/u);
        await expect(page.locator("[data-studio-rail-dismiss]")).toBeVisible();
    });

    test("26d：离开页面前先保存；存不下时弹确认，留下就留在本页；有未保存时浏览器的离开确认被挂上", async ({page, fake}) => {
        await openStudio(page, fake, BASE);
        // 浏览器的“离开此页”确认：派发一个可取消的 beforeunload，看页面有没有拦它。
        const guarded = (): Promise<boolean> => page.evaluate(() => {
            const event = new Event("beforeunload", {cancelable: true});
            window.dispatchEvent(event);
            return event.defaultPrevented || (event as BeforeUnloadEvent).returnValue === false;
        });
        expect(await guarded(), "没有未保存时不拦").toBe(false);

        fake.draftSaveFails = true;
        await caretAtEndOf(page, BASE);
        await page.keyboard.type("未存的字");
        await expect(railOf(page)).toHaveAttribute("data-state", "dirty");
        expect(await guarded(), "有未保存时拦").toBe(true);

        const asked: string[] = [];
        page.on("dialog", (dialog) => {
            asked.push(dialog.message());
            void dialog.dismiss();
        });
        await page.locator("[data-studio-back-btn]").click();
        await expect.poll(() => asked).toEqual([expect.stringContaining("未保存")]);
        await expect(page).toHaveURL("/studio/works/w_1");
        await expect(bodyOf(page)).toContainText(`${BASE}未存的字`);

        // 接口恢复后点“返回”：先存再走。
        fake.draftSaveFails = false;
        await page.locator("[data-studio-back-btn]").click();
        await expect(page).toHaveURL("/studio");
        expect(fake.drafts.c_1.contentMd).toBe(`${BASE}未存的字`);
    });
});

const rect = (locator: Locator): Promise<{x: number; y: number; width: number; height: number; right: number; bottom: number}> =>
    locator.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return {x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom};
    });

/** 浮层刚出现时还在定位（先放一处、量过再挪）：等矩形连续几帧不变再取。 */
const settledRect = (locator: Locator): Promise<{x: number; y: number; width: number; height: number; right: number; bottom: number}> =>
    locator.evaluate((element) => new Promise((resolve) => {
        const read = (): string => JSON.stringify(element.getBoundingClientRect());
        let last = read();
        let steady = 0;
        const frame = (): void => {
            const now = read();
            steady = now === last ? steady + 1 : 0;
            last = now;
            if (steady >= 10) {
                const box = element.getBoundingClientRect();
                resolve({x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom});
            } else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    }));

/** 稿面的布局宽度（不含缩放与过渡的外接框偏差）。 */
const paperWidth = (page: Page): Promise<number> => page.locator("[data-studio-paper]").evaluate((element) => (element as HTMLElement).offsetWidth);

test.describe("桌面外壳（1440）", () => {
    test.use({viewport: DESKTOP});

    test("26e：顶栏左为返回、书名与目录树开关，中为写作、目录总表（带章数）、作品设置，右为版本历史、保存草稿、发布本章与头像；顶栏、目录树、状态轨没有分隔线与实底", async ({page, fake}) => {
        await openStudio(page, fake, "一段。");
        const header = page.locator("[data-studio-header]");
        const x = async (selector: string): Promise<number> => (await rect(header.locator(selector).first())).x;
        const order = [await x("[data-studio-back-btn]"), await x("[data-studio-toggle-tree]"), await x("[data-studio-tabs]"), await x("[data-studio-history]"), await x("[data-studio-save-draft]"), await x("[data-studio-publish]"), await x("[data-nb-site-avatar-menu]")];
        expect(order, "从左到右的次序").toEqual([...order].sort((a, b) => a - b));
        // 书名在返回与目录树开关之间或紧随其后，不在中间标签的右边。
        const title = await header.locator("[data-studio-back-btn] ~ *, [data-studio-toggle-tree]").evaluateAll((elements) => elements.map((element) => element.textContent?.trim() ?? ""));
        expect(title.join("")).toContain("青灯录");

        // 中间三个标签：写作、目录总表（带章数 2）、作品设置，居中。
        const tabs = header.locator("[data-studio-tabs]");
        await expect(tabs.getByRole("tab")).toHaveText([/写作/u, /目录总表\s*2/u, /作品设置/u]);
        const headerBox = await rect(header);
        const tabsBox = await rect(tabs);
        expect(Math.abs(tabsBox.x + tabsBox.width / 2 - (headerBox.x + headerBox.width / 2)), "标签组居中").toBeLessThanOrEqual(40);
        await expect(header.locator("[data-studio-publish]")).toBeVisible();

        // 落在页面底色上：没有边线，背景透明。
        for (const selector of ["[data-studio-header]", "[data-studio-tree]", "[data-studio-status-rail]"]) {
            const style = await page.locator(selector).first().evaluate((element) => {
                const css = getComputedStyle(element);
                return {borders: [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth], background: css.backgroundColor, shadow: css.boxShadow};
            });
            expect(style, selector).toEqual({borders: ["0px", "0px", "0px", "0px"], background: "rgba(0, 0, 0, 0)", shadow: "none"});
        }
    });

    test("26b：固定工具条常驻稿面上方：在稿面纸张之上，稿面滚动后工具条不动", async ({page, fake}) => {
        await openStudio(page, fake, LONG_DRAFT);
        const toolbar = page.locator("[data-studio-toolbar]");
        const paper = page.locator("[data-studio-paper]");
        const before = {bar: await rect(toolbar), paper: await rect(paper), last: await rect(bodyOf(page).locator("p").last())};
        expect(before.bar.bottom, "工具条在稿面纸张之上").toBeLessThanOrEqual(before.paper.y + 1);
        expect(before.bar.width).toBeGreaterThan(0);

        await scrollToEnd(page);
        // 对照：稿面确实滚动了（最后一段上移），工具条没动。
        await expect.poll(async () => (await rect(bodyOf(page).locator("p").last())).y).toBeLessThan(before.last.y - 200);
        const after = await rect(toolbar);
        expect(after.y).toBeCloseTo(before.bar.y, 0);
        expect(after.bottom).toBeCloseTo(before.bar.bottom, 0);
        expect(after.x).toBeCloseTo(before.bar.x, 0);
        await expect(toolbar).toBeInViewport({ratio: 1});
    });

    test("26e：目录树按卷折叠展开，当前章 aria-current，目录总表与作品设置在顶栏标签里切换", async ({page, fake}) => {
        await openStudio(page, fake, "一段。");
        const volume = page.locator('[data-studio-volume="v_1"]');
        const chapters = page.locator("[data-studio-chapter]");
        await expect(volume).toHaveAttribute("aria-expanded", "true");
        await expect(chapters).toHaveCount(2);
        await expect(page.locator('[data-studio-chapter="c_1"]')).toHaveAttribute("aria-current", "true");

        await volume.click();
        await expect(volume).toHaveAttribute("aria-expanded", "false");
        await expect(chapters.first()).toBeHidden();
        await volume.click();
        await expect(volume).toHaveAttribute("aria-expanded", "true");
        await expect(chapters.first()).toBeVisible();

        const tabs = page.locator("[data-studio-tabs]");
        await tabs.getByRole("tab", {name: /目录总表/u}).click();
        await expect(tabs.getByRole("tab", {name: /目录总表/u})).toHaveAttribute("aria-selected", "true");
        await expect(bodyOf(page)).toHaveCount(0);
        await tabs.getByRole("tab", {name: /作品设置/u}).click();
        await expect(bodyOf(page)).toHaveCount(0);
        await tabs.getByRole("tab", {name: /写作/u}).click();
        await expect(bodyOf(page)).toBeVisible();
    });

    test("26e：目录树折叠进入专注态，稿面由 720 加宽到 760（有过渡），再展开回 720", async ({page, fake}) => {
        await openStudio(page, fake, "一段。");
        const toggle = page.locator("[data-studio-toggle-tree]");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect.poll(() => paperWidth(page)).toBe(720);

        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        // 折叠后目录树收成零宽，且不可聚焦、不进读屏（盒子仍在，Playwright 的可见性判不出）。
        await expect.poll(() => page.locator("[data-studio-tree]").evaluate((tree) => tree.closest("[inert][aria-hidden=true]") !== null)).toBe(true);
        await expect.poll(() => paperWidth(page)).toBe(760);
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect.poll(() => paperWidth(page)).toBe(720);

        // 开回动效再折叠一次：加宽是平滑的，中间量得到介于两者之间的宽度。
        await page.emulateMedia({reducedMotion: "no-preference"});
        const samples = await page.evaluate(() => new Promise<number[]>((resolve) => {
            const paper = document.querySelector<HTMLElement>("[data-studio-paper]")!;
            const seen: number[] = [];
            document.querySelector<HTMLElement>("[data-studio-toggle-tree]")!.click();
            const sample = (): void => {
                seen.push(paper.getBoundingClientRect().width);
                if (seen.length > 3 && seen.slice(-3).every((width) => width === seen.at(-1)) && seen.at(-1)! > 750) resolve(seen);
                else requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
        }));
        expect(Math.round(samples.at(-1)!)).toBe(760);
        expect(samples.some((width) => width > 721 && width < 759), `过渡中的宽度 ${JSON.stringify(samples)}`).toBe(true);
    });

    test("26b：Ctrl/⌘+\\ 折叠目录树、Ctrl/⌘+S 立即保存，焦点在编辑器里与在页面别处都只触发一次", async ({page, fake}) => {
        await openStudio(page, fake, "一段。");
        const toggle = page.locator("[data-studio-toggle-tree]");
        // 触发两次就等于没动：翻一次状态变一次。
        await caretAtEndOf(page, "一段。");
        await page.keyboard.press("ControlOrMeta+\\");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await page.keyboard.press("ControlOrMeta+\\");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await page.locator("[data-studio-chapter-title]").focus();
        await page.keyboard.press("ControlOrMeta+\\");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await page.keyboard.press("ControlOrMeta+\\");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");

        // Ctrl+S：输入后立即保存（不等 1.5 秒防抖），每次恰好一个保存请求。
        await caretAtEndOf(page, "一段。");
        await page.keyboard.type("甲");
        await page.keyboard.press("ControlOrMeta+s");
        await expect.poll(() => savedBodies(fake)).toEqual(["一段。甲"]);
        await expect(railOf(page)).toHaveAttribute("data-state", "saved");
        await page.locator("[data-studio-chapter-title]").focus();
        await page.keyboard.press("End");
        await page.keyboard.type("乙");
        await page.keyboard.press("ControlOrMeta+s");
        await expect.poll(() => fake.drafts.c_1.title).toBe("第一章 雾起乙");
        await expect(railOf(page)).toHaveAttribute("data-state", "saved");
        // 屏障：再一次输入与保存之后，请求总数仍是三次，没有重复的。
        await caretAtEndOf(page, "一段。");
        await page.keyboard.type("丙");
        await page.keyboard.press("ControlOrMeta+s");
        await expect.poll(() => savedBodies(fake)).toHaveLength(3);
        await expect(railOf(page)).toHaveAttribute("data-state", "saved");
        expect(savedBodies(fake)).toEqual(["一段。甲", "一段。甲", "一段。甲丙"]);
    });
});

const LONG_DRAFT = Array.from({length: 40}, (_, index) => `第${String(index + 1)}段，写得长一些，窄屏上好折行，也好让页面放不下一屏。`).join("\n\n");

/** 把稿面外所有可滚动的祖先与页面都滚到底。 */
const scrollToEnd = (page: Page): Promise<void> => page.evaluate(() => {
    for (let element: HTMLElement | null = document.querySelector<HTMLElement>("[data-studio-paper]"); element !== null; element = element.parentElement) {
        if (element.scrollHeight > element.clientHeight && ["auto", "scroll"].includes(getComputedStyle(element).overflowY)) element.scrollTop = element.scrollHeight;
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
});

/**
 * 模拟软键盘弹出：真机的覆盖式键盘让 visualViewport 变矮而布局视口不变。这里在页面里把 `visualViewport.height` 与 `offsetTop`
 * 换成假值再派发 `resize`，页面按它上抬底条（headless Chrome 没有真键盘；真机与输入法组合输入留待人工）。
 */
const raiseKeyboard = (page: Page, lift: number): Promise<void> => page.evaluate((lifted) => {
    const viewport = window.visualViewport!;
    const height = window.innerHeight - lifted;
    Object.defineProperty(viewport, "height", {configurable: true, get: () => height});
    Object.defineProperty(viewport, "offsetTop", {configurable: true, get: () => 0});
    viewport.dispatchEvent(new Event("resize"));
}, lift);

/** 元素中心左右各偏 `dx`、上下各偏 `dy` 像素的四个点是否都落在它自己身上（伪元素补出来的点按区也算）。 */
const hitsAround = (target: Locator, dx: number, dy: number): Promise<boolean> => target.evaluate((element, [x, y]) => {
    const box = element.getBoundingClientRect();
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
    return [[cx - x!, cy], [cx + x!, cy], [cx, cy - y!], [cx, cy + y!]].every(([px, py]) => element.contains(document.elementFromPoint(px!, py!)));
}, [dx, dy]);

/** 从输入框往上爬，直到整块卡片（含这几个控件）都包在里面：不依赖卡片根上有没有约定属性。 */
const cardAround = (page: Page, inner: readonly string[]): Locator => page.locator(inner[0]!).locator(`xpath=ancestor::*[${inner.slice(1).map((selector) => `.//*[@${selector.slice(1, -1)}]`).join(" and ")}][1]`);

test.describe("手机外壳（390）", () => {
    test.use({viewport: MOBILE});

    test("26f：顶栏单行 52 像素，左为目录抽屉按钮与书名下拉，右为保存、发布与更多；整个写作视图不横向滚动", async ({page, fake}) => {
        await openStudio(page, fake, LONG_DRAFT);
        const header = page.locator("[data-studio-header]");
        expect((await rect(header)).height).toBe(52);
        const left = [await rect(page.locator("[data-studio-toggle-tree]")), await rect(page.locator("[data-studio-view-menu]"))];
        const right = [await rect(page.locator("[data-studio-save-draft]")), await rect(page.locator("[data-studio-publish]")), await rect(page.locator("[data-studio-more-btn]"))];
        const lefts = left.map((box) => box.x);
        const rights = right.map((box) => box.x);
        expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
        expect(rights).toEqual([...rights].sort((a, b) => a - b));
        expect(left[1]!.right, "左组在右组之前").toBeLessThanOrEqual(right[0]!.x);
        for (const box of [...left, ...right]) {
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(MOBILE.width);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.bottom).toBeLessThanOrEqual(52);
        }
        // 桌面顶栏里的标签组与版本历史按钮在手机上收进菜单。
        await expect(page.locator("[data-studio-tabs]")).toBeHidden();
        await expect(page.locator("[data-studio-history]")).toBeHidden();
        expect(await overflows(page)).toBe(false);

        // 更多里有版本历史、预览、账号。
        await page.locator("[data-studio-more-btn]").click();
        await expect(page.getByRole("menuitem", {name: /历史版本/u})).toBeVisible();
        await expect(page.getByRole("menuitem", {name: /预览/u})).toBeVisible();
        await expect(page.getByRole("menuitem", {name: /用户中心/u})).toBeVisible();
        expect(await overflows(page)).toBe(false);
    });

    test("26f：书名下拉里切到目录总表与作品设置，再回写作；返回创作中心在同一个菜单里", async ({page, fake}) => {
        await openStudio(page, fake, "一段。");
        const menu = page.locator("[data-studio-view-menu]");
        await menu.click();
        await expect(page.getByRole("menuitemradio", {name: /写作/u})).toHaveAttribute("aria-checked", "true");
        await expect(page.getByRole("menuitem", {name: /返回创作中心/u})).toBeVisible();
        await page.getByRole("menuitemradio", {name: /目录总表/u}).click();
        await expect(bodyOf(page)).toHaveCount(0);
        expect(await overflows(page)).toBe(false);
        await menu.click();
        await expect(page.getByRole("menuitemradio", {name: /目录总表/u})).toHaveAttribute("aria-checked", "true");
        await page.getByRole("menuitemradio", {name: /作品设置/u}).click();
        await expect(bodyOf(page)).toHaveCount(0);
        expect(await overflows(page)).toBe(false);
        await menu.click();
        await expect(page.getByRole("menuitemradio", {name: /作品设置/u})).toHaveAttribute("aria-checked", "true");
        await page.getByRole("menuitemradio", {name: /写作/u}).click();
        await expect(bodyOf(page)).toBeVisible();
    });

    test("26f：目录在左抽屉里，卷与章行高 44 像素；点章切换并自动收起抽屉", async ({page, fake}) => {
        await openStudio(page, fake, "一段。");
        const toggle = page.locator("[data-studio-toggle-tree]");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(page.locator("[data-studio-chapter]")).toHaveCount(0);
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        const drawer = page.getByRole("dialog");
        await expect(drawer).toBeVisible();
        const rows = [page.locator("[data-studio-volume]").first(), page.locator('[data-studio-chapter="c_1"]'), page.locator('[data-studio-chapter="c_2"]')];
        for (const row of rows) await expect.poll(async () => (await rect(row)).height).toBe(44);
        await expect(page.locator('[data-studio-chapter="c_1"]')).toHaveAttribute("aria-current", "true");
        expect(await overflows(page)).toBe(false);

        await page.locator('[data-studio-chapter="c_2"]').click();
        await expect(drawer).toHaveCount(0);
        await expect(bodyOf(page)).toContainText("渡口的船夫不说话");
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(requestsOf(fake, "GET /api/novels/v1/chapters/c_2/draft")).toHaveLength(1);
    });

    test("26f：格式工具条贴在稿面底部、可横向滑动；软键盘弹出时贴在键盘上沿，稿面底部留出同样高度；缩矮视口也贴底", async ({page, fake}) => {
        await openStudio(page, fake, LONG_DRAFT);
        const toolbar = page.locator("[data-studio-toolbar]");
        const edge = async (): Promise<{bottom: number; width: number; scrolls: boolean}> => {
            const box = await rect(toolbar);
            return {bottom: box.bottom, width: box.width, scrolls: await toolbar.evaluate((element) => element.scrollWidth > element.clientWidth && ["auto", "scroll"].includes(getComputedStyle(element).overflowX))};
        };
        const closed = await edge();
        expect(closed.bottom).toBeCloseTo(MOBILE.height, 0);
        expect(closed.width).toBeLessThanOrEqual(MOBILE.width);
        expect(closed.scrolls, "十五个按钮横向滑动").toBe(true);
        expect(await overflows(page)).toBe(false);

        // 缩矮视口（没有真键盘时的一种测法）：底条贴着新的底边，回来再贴回去。
        await page.setViewportSize({width: MOBILE.width, height: 500});
        await expect.poll(async () => (await edge()).bottom).toBeCloseTo(500, 0);
        expect(await overflows(page)).toBe(false);
        await page.setViewportSize(MOBILE);
        await expect.poll(async () => (await edge()).bottom).toBeCloseTo(MOBILE.height, 0);

        // 软键盘（上抬 300 像素）：底条贴在键盘上沿；滚到底后最后一段在底条之上。
        await raiseKeyboard(page, 300);
        await expect.poll(async () => (await edge()).bottom).toBeCloseTo(MOBILE.height - 300, 0);
        await scrollToEnd(page);
        const lastParagraph = bodyOf(page).locator("p").last();
        await expect.poll(async () => (await rect(lastParagraph)).bottom).toBeLessThanOrEqual((await rect(toolbar)).y + 1);
        expect(await overflows(page)).toBe(false);
    });

    test("26f：色板与方言编辑条（提示块、对齐）完整落在视口内且不压在底条下：软键盘收起与弹出（上抬 300 像素）各量一遍", async ({page, fake}) => {
        await openStudio(page, fake, LONG_DRAFT);
        const toolbar = page.locator("[data-studio-toolbar]");
        const fits = async (box: Locator, label: string): Promise<void> => {
            await expect(box, label).toBeVisible();
            const shown = await settledRect(box);
            const bar = await rect(toolbar);
            expect(shown.x, `${label} 左缘`).toBeGreaterThanOrEqual(-0.5);
            expect(shown.right, `${label} 右缘`).toBeLessThanOrEqual(MOBILE.width + 0.5);
            expect(shown.y, `${label} 上缘`).toBeGreaterThanOrEqual(-0.5);
            expect(shown.bottom, `${label} 在底条之上`).toBeLessThanOrEqual(bar.y + 0.5);
        };
        for (const lift of [0, 300]) {
            if (lift > 0) await raiseKeyboard(page, lift);
            await scrollToEnd(page);
            await expect.poll(async () => (await rect(toolbar)).bottom).toBeCloseTo(MOBILE.height - lift, 0);

            // 色板：点工具条上的颜色按钮。
            await selectParagraph(page, "第40段，写得长一些");
            await toolOf(page, "color").click();
            await fits(page.getByRole("dialog"), `色板（上抬 ${String(lift)}）`);
            // 触控档：色块画得小于 44 像素，离中心 20 像素处（上下左右）仍点在它身上。
            expect(await hitsAround(page.getByRole("dialog").locator("[data-color-swatch]").nth(1), 20, 20), "色块的点按区").toBe(true);
            await toolOf(page, "color").click();
            await expect(page.getByRole("dialog")).toHaveCount(0);

            // 提示块的微条：把一段变成提示块，光标落在里面。
            await caretAtEndOf(page, "第39段，写得长一些");
            await toolOf(page, "callout").click();
            await fits(page.locator("[data-studio-dialect-bar]"), `提示块微条（上抬 ${String(lift)}）`);
            const kind = await rect(page.locator("[data-studio-dialect-bar]").getByRole("combobox"));
            expect([kind.width, kind.height], "类型下拉：定宽 92 像素、触控高").toEqual([92, 44]);
            expect((await rect(page.locator("[data-studio-dialect-bar] input").first())).height, "标题输入框").toBe(44);
            await toolOf(page, "callout").click();
            await expect(page.locator("[data-studio-dialect-bar]")).toHaveCount(0);

            // 对齐块的微条。
            await selectParagraph(page, "第38段，写得长一些");
            await toolOf(page, "align").click();
            await page.getByRole("menuitemradio", {name: "居中对齐"}).click();
            // 微条只在光标（不是选区）落进方言块时出现。
            await caretAtEndOf(page, "第38段，写得长一些");
            await fits(page.locator("[data-studio-dialect-bar]"), `对齐微条（上抬 ${String(lift)}）`);
            const align = page.locator("[data-dialect-align-control]");
            expect((await rect(align)).height, "对齐分段控件").toBe(44);
            expect(await hitsAround(align.getByRole("radio").first(), 0, 21), "每段上下点按区补到 44 像素").toBe(true);
            await page.keyboard.press("ControlOrMeta+z");
            await expect(page.locator("[data-studio-dialect-bar]")).toHaveCount(0);
        }
        expect(await overflows(page)).toBe(false);
    });

    test("26f：软键盘弹出时，批注卡、链接卡、斜杠菜单完整落在视口内且不压在底条下", async ({page, fake}) => {
        await openStudio(page, fake, LONG_DRAFT);
        await raiseKeyboard(page, 300);
        await scrollToEnd(page);
        const toolbar = page.locator("[data-studio-toolbar]");
        await expect.poll(async () => (await rect(toolbar)).bottom).toBeCloseTo(MOBILE.height - 300, 0);
        const fits = async (box: Locator, label: string): Promise<void> => {
            await expect(box, label).toBeVisible();
            const shown = await settledRect(box);
            const bar = await rect(toolbar);
            expect(shown.x, `${label} 左缘`).toBeGreaterThanOrEqual(-0.5);
            expect(shown.right, `${label} 右缘`).toBeLessThanOrEqual(MOBILE.width + 0.5);
            expect(shown.y, `${label} 上缘`).toBeGreaterThanOrEqual(-0.5);
            // 不压在底条下：整块在底条之上，或在底条之下的另一侧都不行（底条下就是键盘），所以只认之上。
            expect(shown.bottom, `${label} 在底条之上`).toBeLessThanOrEqual(bar.y + 0.5);
        };

        const last = "第40段，写得长一些";
        await selectParagraph(page, last);
        await toolOf(page, "comment").click();
        const comment = cardAround(page, ["[data-comment-input]", "[data-comment-close]", "[data-comment-save]"]);
        await fits(comment, "批注卡");
        expect((await rect(page.locator("[data-comment-input]"))).height, "批注输入框").toBeGreaterThanOrEqual(44);
        await page.locator("[data-comment-input]").fill("意见");
        await page.locator("[data-comment-save]").click();
        await expect(page.locator("[data-comment-input]")).toHaveCount(0);

        await selectParagraph(page, "第39段，写得长一些");
        await toolOf(page, "link").click();
        const link = cardAround(page, ["[data-link-href-input]", "[data-link-close]", "[data-link-save]"]);
        await fits(link, "链接卡");
        expect((await rect(page.locator("input[data-link-href-input], [data-link-href-input] input").first())).height, "链接地址输入框").toBe(44);
        await page.locator("[data-link-close]").click();

        await caretAtEndOf(page, "第38段，写得长一些");
        await page.keyboard.press("Enter");
        await page.keyboard.type("/");
        await fits(page.locator("[data-studio-slash]"), "斜杠菜单");
        await page.keyboard.press("Escape");
        expect(await overflows(page)).toBe(false);
    });
});
