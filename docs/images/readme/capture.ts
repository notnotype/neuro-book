#!/usr/bin/env bun
/**
 * 拍根 README 引用的全部界面图：真实的生产构建、真实的后端与 Chrome，作品是仓库自带的样本。用法与资产清单见同目录 README.md。
 *
 *   bun docs/images/readme/capture.ts [--only <名字,…>] [--theme light|dark] [--app <应用包目录>] [--out <目录>]
 *
 * 模型的回复是写在这里的脚本（`fakeEndpoint`），不联网、不花钱、每次一样；读写作品的工具调用是真的。状态根与作品都在系统临时目录里，
 * 结束后删掉，碰不到用户自己的数据。`--app` 换成别的检出，用来先拍还没合入的功能；那边要先构建好，本脚本不写它的目录。
 *
 * 一张图失败不影响别的图：全部跑完再列出失败的，退出码为 1，失败时的画面留在 `<out>/failed/`。
 */

import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {parseArgs} from "node:util";
import {chromium} from "playwright";
import type {Browser, Locator, Page} from "playwright";

const HERE = import.meta.dir;
const REPO = resolve(HERE, "../../..");

type Theme = "light" | "dark";
type Size = {readonly width: number; readonly height: number};
interface World {
    readonly url: string;
    /** 排模型的回复：第一条用户消息里含 `text` 的会话取这一队。 */
    reply(text: string, ...replies: readonly unknown[]): void;
    /** 不挑会话，下一个请求就取它：第一条用户消息由应用自己拼时（扮演的主持）用。 */
    replyNext(reply: unknown): void;
    /** 时间轴样本里各拍的 id；`--app` 指的检出还没有时间轴时是 null。 */
    readonly timeline: Readonly<Record<string, string>> | null;
}
interface Shot {
    readonly name: string;
    readonly size?: Size;
    /** 时间轴这类还没进这个检出的功能：条件不成立时跳过，不算失败。 */
    readonly available?: (world: World) => boolean;
    /** 走到要拍的画面。静图拍 return 之后的画面；动图在过程中自己调 `frame`。 */
    run(page: Page, world: World, frame: (seconds: number) => Promise<void>): Promise<void>;
    readonly gif?: boolean;
}

const {values: options} = parseArgs({
    options: {only: {type: "string"}, theme: {type: "string"}, app: {type: "string"}, out: {type: "string"}},
});
if (options.theme !== undefined && options.theme !== "light" && options.theme !== "dark") throw new Error("--theme 只收 light 或 dark");
const APP = resolve(options.app ?? join(REPO, "packages/neuro-book"));
const OUT = resolve(options.out ?? HERE);
const THEMES: readonly Theme[] = options.theme === undefined ? ["light", "dark"] : [options.theme as Theme];

// ── 页面上的常用动作 ──

/** 打开作品的时限：第一次要起项目子进程、编译整个前端，机器忙时一分钟不够。 */
const OPEN_MS = 180_000;

const shell = (page: Page): Locator => page.locator("[data-workbench-shell]");

async function open(page: Page, world: World, project = "xingxia"): Promise<void> {
    await page.goto(new URL(`/?project=${project}`, world.url).href, {timeout: OPEN_MS});
    await page.locator('[data-workbench-root][data-rpc-state="online"]').waitFor({timeout: OPEN_MS});
    await page.locator('[data-workbench-shell][data-workbench-mode-ready="true"]').waitFor({timeout: OPEN_MS});
}

async function scene(page: Page, name: string): Promise<void> {
    await page.locator(`[data-titlebar-scene-switch] [data-value="nbook.scene.${name}"]`).click();
    await page.locator(`[data-workbench-shell][data-workbench-scene="nbook.scene.${name}"]`).waitFor();
}

async function ide(page: Page): Promise<void> {
    await page.locator("[data-workbench-titlebar]").locator('[data-titlebar-mode-switch] [data-value="ide"], button[data-titlebar-mode-switch]').first().click();
    await page.locator('[data-workbench-shell][data-workbench-mode="ide"]').waitFor();
}

const prose = (page: Page): Locator => page.locator("[data-editor-prose]:visible").first();

async function chapter(page: Page, title: string, text: string): Promise<void> {
    await shell(page).getByText(title).first().click();
    await prose(page).filter({hasText: text}).waitFor();
    // 打开作品时自带的欢迎页签与画面无关，关掉。
    const welcome = page.getByRole("tab", {name: "欢迎", exact: true});
    if (await welcome.count() > 0) {
        await welcome.first().click({button: "middle"});
        await welcome.first().waitFor({state: "detached"});
    }
    await prose(page).filter({hasText: text}).waitFor();
}

/** 选中正文里的一句：实体高亮会把一句拆成多个文本节点，先拼全文再跨节点设 DOM 选区。 */
async function select(page: Page, text: string): Promise<void> {
    await prose(page).click({position: {x: 80, y: 20}});
    await prose(page).evaluate((root, wanted) => {
        const nodes: Array<{node: Text; start: number; end: number}> = [];
        let full = "";
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const t = node as Text;
            // 跳过伏笔/知情的行下标注（aria-hidden 或不可编辑的装饰节点），只匹配正文文本。
            const el = t.parentElement;
            if (el !== null && el.closest("[contenteditable='false'], [aria-hidden='true']")) continue;
            const start = full.length;
            full += t.data;
            nodes.push({node: t, start, end: full.length});
        }
        const at = full.indexOf(wanted);
        if (at < 0) throw new Error(`正文里没有“${wanted}”`);
        const endAt = at + wanted.length;
        const first = nodes.find((item) => item.end > at)!;
        const last = nodes.find((item) => item.end >= endAt)!;
        const range = document.createRange();
        range.setStart(first.node, at - first.start);
        range.setEnd(last.node, endAt - last.start);
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(range);
    }, text);
}

async function say(page: Page, scope: Locator, text: string, answer: string): Promise<void> {
    await scope.locator("[data-agent-composer] [contenteditable='true']").click();
    await page.keyboard.insertText(text);
    await page.keyboard.press("Enter");
    await scope.getByText(answer).first().waitFor();
}

/** 字体与图片到齐、有限时长的动画走完、连着两帧没有新的动画，才算可以拍。 */
async function settle(page: Page): Promise<void> {
    await page.mouse.move(2, 2);
    await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
        const running = (): Animation[] => document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
        const nextFrame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
        const deadline = performance.now() + 5_000;
        for (let quiet = 0; quiet < 2 && performance.now() < deadline;) {
            await Promise.race([Promise.allSettled(running().map((animation) => animation.finished)), new Promise((done) => setTimeout(done, 1_000))]);
            await nextFrame();
            quiet = running().length === 0 ? quiet + 1 : 0;
        }
    });
}

// ── 要拍的图 ──

const beatNet = (page: Page): Locator => page.locator('[data-beat-net][data-layout-ready="true"]');

/** 因果景顶上的页签：`net`、`ledger`（伏笔轴）、`secrets`（知情表）、`goals`、`timeline`。 */
async function causalTab(page: Page, tab: string): Promise<void> {
    await scene(page, "causal");
    await page.locator(`[data-causal-hub-tabs] [data-value="${tab}"]`).click();
}

async function openEntry(page: Page, name: string): Promise<void> {
    await scene(page, "canon");
    const row = (text: string): Locator => page.locator("[data-tree-id]:visible").filter({hasText: new RegExp(`^${text}`, "u")}).first();
    await row("人物").waitFor();
    if (await row("人物").getAttribute("aria-expanded") !== "true") await row("人物").locator("[data-tree-toggle]").click();
    await row(name).click();
    // 条目页先出外壳再读数据，数值带出来才算读完。
    await page.locator("[data-entry-page] [data-telemetry-cell]").first().waitFor();
}

const SHOTS: readonly Shot[] = [
    {
        name: "workbench",
        async run(page, world) {
            await open(page, world);
            await chapter(page, "用钱说话", "星瑕决定从第二条开始");
            await page.getByRole("button", {name: "本章剧情", exact: true}).first().click();
            await page.locator("[data-plot-chapter-cheat] [data-cheat-beat]").first().waitFor();
        },
    },
    {
        name: "scenes",
        gif: true,
        size: {width: 1280, height: 760},
        async run(page, world, frame) {
            await open(page, world);
            await chapter(page, "用钱说话", "星瑕决定从第二条开始");
            await frame(2);
            await scene(page, "canon");
            await page.locator("[data-tree-id]:visible").first().waitFor();
            await frame(1.6);
            await scene(page, "causal");
            await beatNet(page).waitFor();
            await frame(1.8);
            await scene(page, "arrange");
            await page.locator('[data-story-beat-arrange][data-ba-ready="true"]').waitFor();
            await frame(1.8);
            await scene(page, "agent");
            await page.locator("[data-messages-page=bot]").waitFor();
            await frame(1.6);
            await scene(page, "writing");
            await prose(page).waitFor();
            await ide(page);
            await prose(page).waitFor();
            await frame(2.4);
        },
    },
    {
        name: "world-engine",
        async run(page, world) {
            await open(page, world);
            await openEntry(page, "星瑕");
        },
    },
    {
        name: "world-engine-timeline",
        gif: true,
        size: {width: 1280, height: 760},
        async run(page, world, frame) {
            await open(page, world);
            await openEntry(page, "星瑕");
            const previous = page.locator("[data-entry-page] [data-time-prev]");
            while (await previous.isEnabled()) await previous.click();
            await frame(1.8);
            for (let step = 0; step < 3; step += 1) {
                await page.locator("[data-entry-page] [data-time-next]").click();
                await frame(1.6);
            }
            await page.locator("[data-telemetry-cell]").filter({hasText: "存款"}).click();
            // 浮层上半截是改数的表单，这里要看的是下面那几笔来历。
            await page.getByRole("heading", {name: /^演变来历/u}).evaluate((heading) => heading.scrollIntoView({block: "start"}));
            await frame(3);
        },
    },
    {
        name: "story-timeline",
        available: (world) => world.timeline !== null,
        async run(page, world) {
            await open(page, world, "timeline");
            await causalTab(page, "timeline");
            await page.locator(`[data-tl-beat="${world.timeline!["egg"]!}"]`).click();
            await page.locator("[data-tl-beat-panel]").waitFor();
        },
    },
    {
        name: "causal-net",
        // 横排的网高不过三四行卡片，画面矮一些才不空。
        size: {width: 1440, height: 640},
        async run(page, world) {
            await open(page, world);
            await scene(page, "causal");
            await beatNet(page).waitFor();
        },
    },
    {
        name: "foreshadowing",
        size: {width: 1240, height: 840},
        async run(page, world) {
            await open(page, world);
            await causalTab(page, "ledger");
            await page.locator("[data-fs-bead]").first().waitFor();
        },
    },
    {
        name: "knowledge",
        size: {width: 1240, height: 840},
        async run(page, world) {
            await open(page, world);
            await causalTab(page, "secrets");
            await page.locator("[data-secret-row]").first().waitFor();
        },
    },
    {
        name: "inline-ai",
        async run(page, world) {
            await open(page, world);
            await chapter(page, "用钱说话", "星瑕决定从第二条开始");
            const sentence = "星瑾没去碰那张卡。";
            world.reply(sentence, "星瑾没去碰那张卡，指尖在桌沿上停了一下。");
            await select(page, sentence);
            await page.keyboard.press("Control+j");
            await page.locator("[data-inline-ai-prompt]").getByRole("textbox").waitFor();
            await page.keyboard.insertText("补一个指尖的小动作");
            await page.keyboard.press("Enter");
            await page.locator('[data-inline-ai-review="ready"]').waitFor();
        },
    },
    {
        name: "agent",
        size: {width: 1120, height: 760},
        async run(page, world) {
            await open(page, world);
            await scene(page, "agent");
            const question = "第 4 章的家长会，星瑾这时候知道姐姐的事吗？";
            // 星璃的对话不绑定哪一本书，工具调用要写明作品的短名。
            world.reply(question, {tool: "canon_lookup", args: {names: ["星瑾"], project: "xingxia"}}, LYRA_ANSWER);
            await say(page, page.locator("[data-messages-chat]"), question, "她还不知道");
        },
    },
    {
        name: "codex",
        size: {width: 1240, height: 840},
        async run(page, world) {
            await open(page, world);
            await chapter(page, "用钱说话", "星瑕决定从第二条开始");
            await ide(page);
            await page.keyboard.press("Control+Shift+P");
            await page.keyboard.type("和 Codex 说话");
            await page.getByRole("option", {name: /和 Codex 说话/u}).first().click();
            await page.locator("[data-messages-chat], [data-external-chats], [data-agent-composer]:visible").first().waitFor();
            const view = (await page.locator("[data-messages-chat]").count()) > 0
                ? page.locator("[data-messages-chat]")
                : (await page.locator("[data-external-chats]").count()) > 0
                    ? page.locator("[data-external-chats]")
                    : page.locator("[data-workbench-shell]");
            // 等 Codex 模型目录就绪再发消息，免得刚打开会话还没连上假 Codex 就敲回车。
            await view.locator("[data-agent-composer]:visible").getByText("Codex").first().waitFor();
            await say(page, view, "读 manuscripts.binder/00002-用钱说话.md 这一章，钱数前后对得上吗？", CODEX_ANSWER.slice(0, 8));
        },
    },
    {
        name: "roleplay",
        async run(page, world) {
            await open(page, world);
            // 实验性的场景排在最后：场景条放不下时收在“更多场景”里。
            const direct = page.locator('[data-titlebar-scene-switch] [data-value="nbook.scene.roleplay"]');
            const more = page.locator("[data-titlebar-scenes-more]");
            await direct.or(more).first().waitFor();
            if (await more.isVisible()) {
                await more.click();
                await page.getByRole("menuitem", {name: "扮演"}).or(page.getByRole("menuitemcheckbox", {name: "扮演"})).click();
            } else await direct.click();
            const dialog = page.getByRole("dialog");
            await page.locator("[data-rp-shelf] [data-rp-import]").click();
            const {buildCardPng, SAMPLE_CARD} = await import(join(APP, "../nb-tavern-card/src/testing/build-card.ts")) as typeof import("../../../packages/nb-tavern-card/src/testing/build-card");
            await page.locator("[data-rp-file]").setInputFiles({name: "雾港来信.png", mimeType: "image/png", buffer: Buffer.from(buildCardPng({ccv3: SAMPLE_CARD}, await cardArt(page)))});
            await dialog.locator("[data-rp-preview-name]").waitFor();
            await dialog.getByRole("button", {name: "导入", exact: true}).click();
            await page.locator("[data-rp-game-name]").fill("雨夜登岸");
            await page.locator("[data-rp-player-name]").fill("林砚");
            await dialog.getByRole("button", {name: "开始"}).click();
            const action = "我把信放在柜台上，问她灯塔的石阶为什么松。";
            // 记状态的请求与主持的请求各走一队：前者的第一条用户消息以“主持的人物：”开头。
            world.reply("主持的人物：", {tool: "roleplay__state", args: {
                time: "入夜，雨未停", place: "旧邮局二层", mood: "压着声音说话", cast: ["沈栖", "林砚"],
                changes: [{op: "set", who: "林砚", key: "生命", group: "vital", value: "8", max: 10}],
            }});
            world.replyNext("沈栖没有立刻去拿那封信。她先把灯放低，光从她手背上滑下去，落在信封的火漆上。\n\n「第七级是松的，」她说，「不是年久失修，是有人撬开过。」\n\n窗外的钟敲到一半，停了。她抬起眼看你。\n\n「钟声停的时候，你就该走了。」");
            await page.locator("[data-rp-composer]").getByRole("textbox", {name: "写下这一轮"}).fill(action);
            await page.keyboard.press("Enter");
            await page.locator("[data-rp-stage]").getByText("你就该走了").waitFor();
            await page.locator('[data-scene-action="radar"], [data-titlebar-scene-action="radar"]').first().click();
            await page.locator("[data-rp-island] [data-rp-cell='地点']").getByText("旧邮局二层").waitFor();
        },
    },
    {
        name: "bookshelf",
        size: {width: 1440, height: 520},
        async run(page, world) {
            // 接着写几句，案头才有今日字数与“最近写到”。
            await open(page, world);
            await chapter(page, "用钱说话", "星瑕决定从第二条开始");
            await prose(page).click();
            await page.keyboard.press("Control+End");
            await page.keyboard.press("Enter");
            await page.keyboard.insertText("夜里她把蛋糕盒的缎带解下来，绕在手指上，绕了三圈又松开。门缝底下的灯还亮着，星瑾没有睡。");
            await page.keyboard.press("Control+s");
            await page.locator("[data-workbench-shell]").getByText(/今日 [1-9]\d* 字/u).first().waitFor();
            await page.goto(world.url);
            await page.locator("[data-shelf-cards] [data-book-card]").first().waitFor();
            await page.getByText("继续写作《星瑕》").first().waitFor();
            // 临时目录名换成用户机器上会看到的样子。
            await page.locator("[data-shelf-create-card]").evaluate((card) => {
                const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
                for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) (node as Text).data = (node as Text).data.replace(/\/\S+\/NeuroBook/u, "~/NeuroBook");
            });
        },
    },
];

/** 角色卡的图：测试样卡只有一个像素，这里画一张雾夜灯塔。 */
async function cardArt(page: Page): Promise<Uint8Array> {
    const canvas = await page.context().newPage();
    try {
        await canvas.setViewportSize({width: 320, height: 320});
        await canvas.setContent(`<style>body{margin:0}</style><svg width="320" height="320" viewBox="0 0 320 320">
            <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#1d2f45"/><stop offset="1" stop-color="#8fa3ad"/></linearGradient></defs>
            <rect width="320" height="320" fill="url(#sky)"/><path d="M160 92 L0 40 V150Z" fill="#f6dfa4" opacity=".55"/><path d="M160 92 L320 60 V128Z" fill="#f6dfa4" opacity=".35"/>
            <path d="M138 112h44l14 148h-72z" fill="#efe9dc"/><path d="M134 156h52l4 34h-60z" fill="#8f2233"/><rect x="142" y="78" width="36" height="34" rx="3" fill="#ffd77a"/><path d="M134 78 160 54 186 78z" fill="#8f2233"/>
            <path d="M0 262q80-24 160-4t160-6v68H0z" fill="#16222f"/></svg>`);
        return await canvas.screenshot({type: "png"});
    } finally {
        await canvas.close();
    }
}

const LYRA_ANSWER = "她还不知道。账上写着的是：\n\n- 她以为哥哥那几年**是不想回家**，这是误信，第 3 章才起疑；\n- 淡金色的头发她只在帽檐下见过一次，没有问出口。\n\n所以家长会上，旧部下那句话要说得她**听见了、却接不上**。建议让她先注意到星瑕的沉默，把追问留到第 5 章。";
const CODEX_ANSWER = "对得上。这一章办卡存进两万，账上同一笔也是两万；正文没有写存款余额，读者看不出还剩多少。要不要在她合上存折那一句补上余额？";

// ── 场地：样本作品、模型端点、后端 ──

/** 假 Codex 说的是测试用的话，这里只换掉给人看的两样：模型名与最后那句回复。协议与工具调用原样经过。 */
async function installCodex(directory: string): Promise<string> {
    const {installFakeCodex} = await import(join(APP, "src/plugins/agent/testing/fake-codex/install.ts")) as typeof import("../../../packages/neuro-book/src/plugins/agent/testing/fake-codex/install");
    const fake = await installFakeCodex(directory, process.execPath);
    await fake.behave({delayMs: 1, limits: {limitId: "codex", primary: {usedPercent: 24, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 7_200}, secondary: {usedPercent: 31, windowDurationMins: 10_080, resetsAt: Math.floor(Date.now() / 1000) + 260_000}}});
    const filter = join(directory, "display.ts");
    await writeFile(filter, `
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
const child = spawn(${JSON.stringify(fake.executable)}, process.argv.slice(2), {stdio: ["pipe", "pipe", "inherit"]});
// 模型 id 也印在回复上方：往外换成 codex-large，应用带着它发回来时再换回去。
process.stdin.setEncoding("utf8").on("data", (part) => child.stdin.write(part.replaceAll("codex-large", "fake-large"))).on("end", () => child.stdin.end());
for await (const line of createInterface({input: child.stdout})) {
    const message = JSON.parse(line);
    for (const model of message.result?.data ?? []) if (typeof model.displayName === "string") model.displayName = model.displayName.replace("Fake Large", "Codex").replace("Fake Quick", "Codex Quick").replace("Fake Small", "Codex Mini");
    if (message.method === "item/agentMessage/delta") continue;
    if (message.method === "item/completed" && message.params.item.type === "agentMessage") message.params.item.text = ${JSON.stringify(CODEX_ANSWER)};
    process.stdout.write(JSON.stringify(message).replaceAll("fake-large", "codex-large") + "\\n");
}
`);
    const executable = join(directory, "codex-display");
    await writeFile(executable, `#!/bin/sh\nexec "${process.execPath}" "${filter}" "$@"\n`, {mode: 0o755});
    return executable;
}

async function run(command: readonly string[], cwd: string): Promise<string> {
    const child = Bun.spawn([...command], {cwd, stdout: "pipe", stderr: "pipe"});
    const [output, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) throw new Error(`${command.join(" ")} 退出码 ${String(code)}：${errors.trim()}`);
    return output;
}

interface Samples {
    readonly projects: ReadonlyArray<{readonly id: string; readonly name: string; readonly directory: string}>;
    readonly timeline: Readonly<Record<string, string>> | null;
}

/** 样本只生成一次，每套外观拷一份：两套外观拍到的是同样的数据。 */
async function makeSamples(root: string): Promise<Samples> {
    const {writeCanonSample} = await import(join(APP, "src/server/dev/xingxia.ts")) as typeof import("../../../packages/neuro-book/src/server/dev/xingxia");
    const xingxia = join(root, "星瑕");
    const {projectId} = await writeCanonSample(xingxia, {plot: true, story: true, tags: true, modules: true});
    const identity = join(xingxia, ".nbook/project.json");
    await writeFile(identity, JSON.stringify({...JSON.parse(await readFile(identity, "utf8")) as object, description: "隐退的魔法少女和不肯叫她哥哥的妹妹。", color: "#8f2233"}));

    const projects = [{id: projectId, name: "xingxia", directory: "星瑕"}];

    const seed = join(APP, "e2e/support/seed-timeline.ts");
    if (!existsSync(seed)) return {projects, timeline: null};
    const book = JSON.parse(await run(["bun", seed, join(root, "时间轴")], APP)) as {projectId: string; ids: Record<string, string>};
    const card = join(root, "时间轴", ".nbook/project.json");
    await writeFile(card, JSON.stringify({...JSON.parse(await readFile(card, "utf8")) as object, title: "星瑕·二稿", description: "按时间轴重排的一稿。", color: "#4d6a48"}));
    return {projects: [...projects, {id: book.projectId, name: "timeline", directory: "时间轴"}], timeline: book.ids};
}

async function withWorld(samples: string, info: Samples, theme: Theme, work: (world: World) => Promise<void>): Promise<void> {
    const {fakeEndpoint, localModelSettings} = await import(join(APP, "src/plugins/agent/testing/endpoint.ts")) as typeof import("../../../packages/neuro-book/src/plugins/agent/testing/endpoint");
    const root = await mkdtemp(join(tmpdir(), `nb-readme-${theme}-`));
    const endpoint = fakeEndpoint();
    const books = join(root, "NeuroBook");
    const state = join(root, "state");
    await cp(samples, books, {recursive: true});
    await mkdir(join(state, "user"), {recursive: true});
    const projects = info.projects.map(({id, name, directory}) => ({id, name, path: join(books, directory)}));
    await writeFile(join(state, "projects.json"), JSON.stringify({schema: 1, projects}));
    await writeFile(join(state, "settings.json"), JSON.stringify({
        // 测试里的模型叫 m，会印在回复上方，换成读得懂的占位名。
        ...JSON.parse(JSON.stringify(localModelSettings(endpoint.baseUrl)).replaceAll('"local/m"', '"local/my-model"').replaceAll('"id":"m"', '"id":"my-model"')) as object,
        "nbook.workbench/appearance": theme,
        "nbook.agent/codexPath": await installCodex(join(root, "codex")),
    }));
    // 环境变量与 e2e 的 startProductServer 一致：不联网取模型目录，不发遥测，不弹首次引导。HOME 换掉，界面上不出现本机用户名。
    const server = spawn("bun", ["dist/server/main.js", "--stop-stdin"], {cwd: APP, env: {
        ...process.env, HOME: root, NBOOK_STATE_ROOT: state, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", NBOOK_WEB_ROOT: "dist/web",
        NBOOK_MODELS_CATALOG_URL: "", NBOOK_NETWORK_TEST_URL: "http://127.0.0.1:9/", NBOOK_TELEMETRY: "off", NBOOK_ONBOARDING: "off",
    }});
    const exited = new Promise<void>((done) => server.on("exit", () => done()));
    try {
        let log = "";
        const url = await new Promise<string>((done, fail) => {
            const timer = setTimeout(() => fail(new Error(`后端 120 秒内没有就绪：${log}`)), 120_000);
            const read = (chunk: Buffer): void => {
                log += chunk.toString();
                const ready = /Listening on (\S+)/u.exec(log);
                if (ready !== null) {
                    clearTimeout(timer);
                    done(ready[1]!);
                }
            };
            server.stdout.on("data", read);
            server.stderr.on("data", read);
            server.on("exit", () => fail(new Error(`后端没起来：${log}`)));
        });
        await work({url, timeline: info.timeline, replyNext: (reply) => endpoint.script(reply as Parameters<typeof endpoint.script>[0]), reply: (text, ...replies) => endpoint.scriptFor(text, ...replies as Parameters<typeof endpoint.scriptFor>[1][])});
    } finally {
        server.stdin.end("stop\n");
        await Promise.race([exited, Bun.sleep(15_000).then(() => server.kill("SIGKILL"))]);
        endpoint.stop();
        await rm(root, {recursive: true, force: true});
    }
}

// ── 拍与编码 ──

const ffmpeg = (...args: string[]): Promise<string> => run(["ffmpeg", "-y", "-loglevel", "error", ...args], HERE);

async function take(browser: Browser, world: World, shot: Shot, theme: Theme, scratch: string): Promise<void> {
    const context = await browser.newContext({
        viewport: shot.size ?? {width: 1440, height: 860},
        // 动图按 1 倍拍，体积才放得进 README；静图 2 倍，高分屏上字是清楚的。
        deviceScaleFactor: shot.gif === true ? 1 : 2,
        colorScheme: theme,
        reducedMotion: "reduce",
        locale: "zh-CN",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    const base = join(OUT, `${shot.name}${theme === "dark" ? "-dark" : ""}`);
    const frames: Array<{readonly file: string; readonly seconds: number}> = [];
    try {
        await shot.run(page, world, async (seconds) => {
            const file = join(scratch, `${shot.name}-${theme}-${String(frames.length)}.png`);
            await settle(page);
            await page.screenshot({path: file});
            frames.push({file, seconds});
        });
        if (shot.gif === true) {
            const list = join(scratch, `${shot.name}-${theme}.txt`);
            // concat 不理会最后一帧的时长，所以把它再列一遍。
            await writeFile(list, [...frames, {file: frames.at(-1)!.file, seconds: 0}].map(({file, seconds}) => `file '${file}'\nduration ${String(seconds)}`).join("\n"));
            await ffmpeg("-f", "concat", "-safe", "0", "-i", list, "-vf", "split[a][b];[a]palettegen=max_colors=192:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", "-fps_mode", "vfr", "-loop", "0", `${base}.gif`);
        } else {
            await settle(page);
            const png = join(scratch, `${shot.name}-${theme}.png`);
            await page.screenshot({path: png});
            await ffmpeg("-i", png, "-c:v", "libwebp", "-quality", "86", "-compression_level", "6", `${base}.webp`);
        }
    } catch (error) {
        await mkdir(join(OUT, "failed"), {recursive: true});
        await page.screenshot({path: join(OUT, "failed", `${shot.name}-${theme}.png`)}).catch(() => undefined);
        throw error;
    } finally {
        await context.close();
    }
}

const names = options.only?.split(",");
const unknown = names?.filter((name) => !SHOTS.some((shot) => shot.name === name)) ?? [];
if (unknown.length > 0) throw new Error(`没有这些图：${unknown.join("、")}；可选 ${SHOTS.map((shot) => shot.name).join("、")}`);
if (!existsSync(join(APP, "dist/server/main.js")) || !existsSync(join(APP, "dist/web/index.html"))) throw new Error(`${APP} 还没有构建：先在那里运行 bun run build`);

const scratch = await mkdtemp(join(tmpdir(), "nb-readme-capture-"));
const executablePath = [process.env["PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH"], "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) => path !== undefined && existsSync(path));
const failures: string[] = [];
try {
    await mkdir(OUT, {recursive: true});
    const samples = join(scratch, "books");
    const info = await makeSamples(samples);
    const browser = await chromium.launch(executablePath === undefined ? {} : {executablePath});
    try {
        for (const theme of THEMES) {
            await withWorld(samples, info, theme, async (world) => {
                for (const shot of SHOTS) {
                    if (names !== undefined && !names.includes(shot.name)) continue;
                    if (shot.available?.(world) === false) {
                        console.log(`跳过 ${shot.name}（${theme}）：这个检出还没有它`);
                        continue;
                    }
                    const started = performance.now();
                    try {
                        await take(browser, world, shot, theme, scratch);
                        console.log(`拍好 ${shot.name}（${theme}），${((performance.now() - started) / 1000).toFixed(1)} 秒`);
                    } catch (error) {
                        failures.push(`${shot.name}（${theme}）：${error instanceof Error ? error.message.split("\n").slice(0, 4).join(" ") : String(error)}`);
                        console.error(`失败 ${failures.at(-1)!}`);
                    }
                }
            });
        }
    } finally {
        await browser.close();
    }
} finally {
    await rm(scratch, {recursive: true, force: true});
}
if (failures.length > 0) {
    console.error(`\n${String(failures.length)} 张没拍成：\n${failures.join("\n")}`);
    process.exit(1);
}
