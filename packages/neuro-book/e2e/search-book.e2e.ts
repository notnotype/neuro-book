/**
 * 全书智能查找与安全替换 Phase 2 端到端真机验收（docs/specs/search/search.md）：
 * 在真实生产构建与真实 Chrome 中，针对含多卷章节、连续断档、无文件空章、设定实体与别名、剧情伏笔及正文讲述的真实作品：
 * 1. 验证 `Ctrl+Shift+F` 打开居中双栏光学大浮窗、三域快查（正文卷章 / 设定与别名 / 剧情伏笔）与平铺引号分段过滤（全部 / 仅引号内 / 仅引号外）；
 * 2. 验证全书按阅读序热力分布条、右上角连续断档提醒与点击热力柱直跳目标章；
 * 3. 验证设定实体卡与带勾选和计数的别名联动芯片；
 * 4. 验证安全替换态的三级豁免（单章豁免）、行内红绿 Diff、设定名温和提醒（绝不自动改写世界日志）、`nb-canon` 讲述影响预检、落盘写入与一键按组撤回；
 * 5. 验证一键「在侧边展开对照页」在 `nb-layout` 侧边编辑组打开独立检索页并共享同一会话，以及关闭重开浮窗时的会话原位记忆。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {expect, test} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {BINDER_DIR, BINDER_MANIFEST} from "../src/plugins/canon/backend/binder";
import {createWorldHost} from "../src/plugins/canon/backend/world-host";
import {BUILTIN_COMPONENTS} from "../src/plugins/canon/shared/components";
import {drafts} from "../src/plugins/plot/testing/world";
import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let projectDir = "";
let server: ProductServer;

async function createSearchAcceptanceBook(root: string): Promise<string> {
    const projectId = randomUUID();
    await mkdir(join(root, ".nbook"), {recursive: true});
    await writeFile(join(root, ".nbook", "project.json"), JSON.stringify({schema: 1, id: projectId}));

    // 三卷 14 章（第 2 章命中台词+叙述+别名，第 3–6 章连续 4 章断档未提且第 5 章为无文件空章，第 7 章与第 12 章再登场）
    const binderXml = [
        "<binder>",
        '  <group title="卷一 · 寒渊拾烬">',
        '    <chapter id="1" />',
        '    <chapter id="2" />',
        '    <chapter id="3" />',
        '    <chapter id="4" />',
        "  </group>",
        '  <group title="卷二 · 北境星陨">',
        '    <chapter id="5" />',
        '    <chapter id="6" />',
        '    <chapter id="7" />',
        '    <chapter id="8" />',
        "  </group>",
        '  <group title="卷三 · 天阙补天">',
        '    <chapter id="9" />',
        '    <chapter id="10" />',
        '    <chapter id="11" />',
        '    <chapter id="12" />',
        "  </group>",
        "</binder>",
        "",
    ].join("\n");

    const chapterFiles: Record<string, string> = {
        [`${BINDER_DIR}/${BINDER_MANIFEST}`]: binderXml,
        [`${BINDER_DIR}/00001-寒渊初雪.md`]:
            "霜降那夜，寒渊镇的灯火比往年熄得更早。\n\n沈砚独坐茶棚檐下，听见远山传来一声清越剑鸣。\n",
        [`${BINDER_DIR}/00002-寒渊旧约.md`]:
            "“你既叫苏阿七，家里排行第七？”沈砚捧着热茶随口问道。\n\n" +
            "那时的沈砚并不知道，眼前替他挡风的青衣女子便是日后名动北境的太虚剑宗首徒苏清寒；袖中那截霜色剑穗将在三年后系住两人生死。\n\n" +
            "“苏清寒这个名字，等出了寒渊镇再提吧。”女子轻叩粗陶碗沿，望向苍茫雪道。\n\n" +
            "春雪渐歇时，她背起木匣没入长林。\n",
        [`${BINDER_DIR}/00003-孤城暮角.md`]: "北境边城风沙漫卷，戌楼上的铁钟敲过三更。\n\n斥候快马回报，关外铁骑已在十里坡扎营。\n",
        [`${BINDER_DIR}/00004-长河断冰.md`]: "大河冰面裂开细纹，渡口只剩两艘旧乌篷船。\n\n船夫拢袖烤火，不愿再渡夜客。\n",
        // 第 5 章刻意不写文件，检验无文件空章占槽与浅斜纹
        [`${BINDER_DIR}/00006-风雪夜归.md`]: "雪落无声，山寺铜铃在廊下轻轻摇晃。\n\n老僧闭目拨动念珠，只言天时未至。\n",
        [`${BINDER_DIR}/00007-玄冰惊鸿.md`]:
            "雪城古祭坛四周早已被各方宗门围得水泄不通。\n\n" +
            "城楼下忽然有人惊呼：“快看云端，那是太虚峰的玄冰仙子苏清寒！”\n\n" +
            "苏清寒踏雪而落，素白剑袍纤尘不染，横剑挡在星盘北侧。\n",
        [`${BINDER_DIR}/00008-星盘同契.md`]: "星盘光纹渐暗，沈砚收起残玉退至石阶旁。\n",
        [`${BINDER_DIR}/00009-霜刃微澜.md`]: "天阙山门前云海翻涌，钟声撞碎薄雾。\n",
        [`${BINDER_DIR}/00010-碎玉补天.md`]: "长老捧出古卷，逐字核对三百年前的旧历。\n",
        [`${BINDER_DIR}/00011-旧名新雪.md`]: "夜风卷起檐前积雪，阶下石灯忽明忽暗。\n",
        [`${BINDER_DIR}/00012-天阙重逢.md`]:
            "山门古松之下，一道熟悉的身影负手而立。\n\n" +
            "“清寒师姐，久违了。”沈砚停在三步之外，取出重铸合一的星瑕残玉。\n\n" +
            "苏清寒凝视着少年眉宇间褪尽青涩的锋芒，终究浅浅一笑。\n",
    };

    for (const [rel, content] of Object.entries(chapterFiles)) {
        const full = join(root, rel);
        await mkdir(dirname(full), {recursive: true});
        await writeFile(full, content, "utf8");
    }

    // 初始化真实 nb-canon 世界日志：登记人物「苏清寒」（带上下文标注别名）与一条绑定到第 2 章原句的讲述
    const host = createWorldHost(root, () => {}, projectId);
    host.setComponents([...BUILTIN_COMPONENTS]);

    const service = await host.ready();
    if ("code" in service) throw new Error(`World host init failed: ${service.code}`);
    const suEntry = drafts.person("tmp:su", "苏清寒", {
        appears: {kind: "initial"},
        init: {
            name: "苏清寒",
            aliases: ["清寒师姐（天枢同门）", "苏阿七（卷一微服化名）"],
            summary: "太虚剑宗首徒，微服寒渊镇时化名苏阿七",
            text: [],
            data: {},
        },
    });
    const oldOath = drafts.change("tmp:old_oath", {kind: "chapter", chapter: "2", key: 1}, {
        text: "苏清寒在寒渊镇与沈砚立下旧约",
        nature: "event",
        booked: true,
        told: [{
            source: "chapter",
            chapter: "2",
            quote: "便是日后名动北境的太虚剑宗首徒苏清寒",
            nth: 1,
        }],
    });
    const published = await service.publish({
        requestId: "seed-search-e2e",
        by: {kind: "author"},
        what: "edit",
        title: "初始化全书查找验收设定与讲述",
        baseVersion: service.status().version,
        puts: [
            {ref: {kind: "entry", id: "tmp:su"}, after: suEntry},
            {ref: {kind: "change", id: "tmp:old_oath"}, after: oldOath},
        ],
    });
    if (!published.ok) throw new Error(`World publish failed: ${published.failure.code}`);
    await host.stop();
    return projectId;
}

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "search-book-phase2");
    projectDir = join(tmp, "XingxiaSearchBook");
    const stateRoot = join(tmp, "state");
    const projectId = await createSearchAcceptanceBook(projectDir);
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(
        join(stateRoot, "projects.json"),
        JSON.stringify({schema: 1, projects: [{id: projectId, name: "xingxia-search", path: projectDir}]}),
    );
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

let errors: string[] = [];
test.beforeEach(({page}) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

test("Ctrl+Shift+F 双栏快查、平铺引号过滤、断档热力直跳、别名联动、安全替换与讲述预检、按组撤回及一键侧边分屏", async ({page}) => {
    await page.goto(new URL("/?project=xingxia-search", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-titlebar]")).toBeVisible();

    // 1. Ctrl+Shift+F 唤起居中双栏光学大浮窗
    await page.keyboard.press("Control+Shift+F");
    const dialog = page.locator("[data-search-dialog]");
    await expect(dialog).toBeVisible();

    const queryInput = dialog.locator("[data-search-query-input]");
    await expect(queryInput).toBeFocused();
    await queryInput.fill("苏清寒");
    await queryInput.press("Enter");

    // 2. 验证三域命中 + 设定实体智能卡 + 带语境标注和计数的别名芯片 + 热力连续断档提醒
    await expect(dialog.locator("[data-search-entity-card]")).toBeVisible({timeout: 10_000});
    await expect(dialog.locator("[data-search-entity-card]")).toContainText("卷一微服化名");
    await expect(dialog.locator('[data-search-alias-count="苏清寒"]')).toHaveText("5");
    await expect(dialog.locator('[data-search-alias-count="苏阿七"]')).toHaveText("1");
    await expect(dialog.locator('[data-search-alias-count="清寒师姐"]')).toHaveText("1");

    // 连续断档提醒（第 3–6 章连续 4 章未提）
    await expect(dialog.locator("[data-search-heatmap-gap]")).toContainText("4");

    // 验证右栏三段书页语境与桌面命中计数渲染（F5：点击左栏命中后右上 X / N 计数不消失）
    await expect(dialog.locator("[data-search-context-focus]")).toBeVisible();
    await dialog.locator("[data-search-hit]").nth(1).click();
    await expect(dialog.locator("[data-search-hit-counter]")).toBeVisible();
    await expect(dialog.locator("[data-search-hit-counter]")).toContainText("2 /");

    // 3. 点击热力条第 12 章直跳目标章
    await dialog.locator('[data-search-heatmap-chapter="12"]').click();
    await expect(dialog.locator("[data-search-preview-chapter]")).toContainText("天阙重逢");

    // 4. 平铺式引号切换（仅引号内台词）
    await dialog.locator('[data-testid="search-quote-inside"]').click();
    await expect(dialog.locator("[data-search-hit]").first()).toBeVisible();
    await expect(dialog.locator("[data-search-hit]").first()).toContainText("台词");
    await dialog.locator('[data-testid="search-quote-all"]').click();

    // 5. 展开安全替换：验证设定名提醒 + 讲述影响预检 + 豁免第 12 章 + 行内 Diff + 执行 + 按组撤回
    await dialog.locator("[data-search-replace-toggle]").click();
    const replaceInput = dialog.locator("[data-search-replace-input]");
    await expect(replaceInput).toBeVisible();
    await replaceInput.fill("苏清歌");

    await expect(dialog.locator("[data-search-replace-entity-hint]")).toBeVisible({timeout: 10_000});
    await expect(dialog.locator("[data-search-replace-entity-hint]")).toContainText("不自动改写世界日志");
    await expect(dialog.locator("[data-search-telling-impact-line]")).toBeVisible();
    await expect(dialog.locator("[data-search-telling-impact-line]")).toContainText("1 失联");

    // 行内红绿 Diff 预览
    await expect(dialog.locator("[data-search-context-focus] del")).toContainText("苏清寒");
    await expect(dialog.locator("[data-search-context-focus] ins")).toContainText("苏清歌");

    // 豁免第 12 章（只替换第 2 章与第 7 章）
    await dialog.locator('[data-search-chapter-check="12"]').click();
    await expect(dialog.locator("[data-search-plan-summary]")).toContainText("2 章");
    await expect(dialog.locator("[data-search-plan-summary]")).toContainText("4 处");

    await dialog.locator("[data-search-execute-replace]").click();
    await expect(dialog.locator("[data-search-batch-banner]")).toBeVisible({timeout: 15_000});

    // 核对真实磁盘文件：第 2、7 章已改，第 12 章与别名「苏阿七」纹丝不动！
    const ch2After = await readFile(join(projectDir, BINDER_DIR, "00002-寒渊旧约.md"), "utf8");
    const ch7After = await readFile(join(projectDir, BINDER_DIR, "00007-玄冰惊鸿.md"), "utf8");
    const ch12After = await readFile(join(projectDir, BINDER_DIR, "00012-天阙重逢.md"), "utf8");
    expect(ch2After).toContain("苏清歌");
    expect(ch2After).toContain("苏阿七");
    expect(ch7After).toContain("苏清歌");
    expect(ch12After).toContain("苏清寒");
    expect(ch12After).not.toContain("苏清歌");

    // 一键按组撤回并核对磁盘完整还原
    await dialog.locator("[data-search-undo-batch]").click();
    await expect(dialog.locator("[data-search-undo-done]")).toBeVisible({timeout: 15_000});
    const ch2Reverted = await readFile(join(projectDir, BINDER_DIR, "00002-寒渊旧约.md"), "utf8");
    expect(ch2Reverted).toContain("苏清寒");
    expect(ch2Reverted).not.toContain("苏清歌");

    // 6. 会话原位记忆：Escape 关闭后重按 Ctrl+Shift+F 保留查询词与替换模式
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.keyboard.press("Control+Shift+F");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-search-query-input]")).toHaveValue("苏清寒");

    // 7. 一键「在侧边展开对照页」切入 nb-layout 独立检索页，共享同一查询状态
    await dialog.locator("[data-search-expand-side]").click();
    await expect(dialog).toBeHidden();
    const splitPage = page.locator("[data-search-page]");
    await expect(splitPage).toBeVisible({timeout: 10_000});
    await expect(splitPage.locator("[data-search-query-input]")).toHaveValue("苏清寒");
    await expect(splitPage.locator("[data-search-hit]").first()).toBeVisible();
});
