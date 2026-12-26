/**
 * 设置里“Bot”页的验收（docs/specs/bots/bots.md 验收 3、4 与输出 18，docs/specs/bots/view.md 验收 5）：生产构建的后端与前端，状态根是全新的
 * （首次启动建出星璃，bot id 是 `lyra`），模型是 Bun 子进程里的本机端点。图片在用例里造（PNG 编码在下面，不进仓库）。
 * 等页面上可观察的变化，不按时长等待。
 *
 * 用例共用一个服务端与状态根，改动留在里面：第一条从“星璃”起、第二条从预设头像起，后面的用例不靠前一条留下的名字；“重启后”一条放在最后。
 * “人设与记忆”一组在作品窗口里点两个按钮看编辑器与资源管理器（同 files-explorer.md 验收 38 最后一句），验收 4 断言书房里它不在。
 */

import {spawn} from "node:child_process";
import {createHash, randomUUID} from "node:crypto";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {deflateSync} from "node:zlib";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {sectionTitle} from "./support/explorer";
import {openSettingsAt, settingsSection, settingsWindow} from "./support/settings";

// 作者界面：窄于 1280 时编辑区落到窄版。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let stateRoot = "";
let server: ProductServer;
let endpoint: ProcessHandle & {child: ReturnType<typeof spawn>};

/** 1200×800 的渐变图：红色分量随横坐标从 0 到 255，绿色分量随纵坐标，蓝色定值。输出的头像里读回红、绿，就知道取了原图的哪一块。 */
const SOURCE_WIDTH = 1200;
const SOURCE_HEIGHT = 800;
let sourcePng = "";
let bigFile = "";

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "bot-settings");
    const projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    sourcePng = join(tmp, "source-1200x800.png");
    await writeFile(sourcePng, gradientPng(SOURCE_WIDTH, SOURCE_HEIGHT));
    // 30 MiB 的文件：只看大小与扩展名给出的类型，选中时在浏览器里就被拒，不会解码，内容不必是图。
    bigFile = join(tmp, "big-30MiB.png");
    await writeFile(bigFile, Buffer.alloc(30 * 1024 * 1024));
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(baseUrl!)));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

// ---- 造图与读图 ----

const CRC_TABLE = Array.from({length: 256}, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Buffer): number {
    let c = 0xffffffff;
    for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
}

/** 8 位 RGB、不隔行的 PNG。 */
function gradientPng(width: number, height: number): Buffer {
    const rows = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
        const row = y * (width * 3 + 1);
        for (let x = 0; x < width; x++) {
            rows[row + 1 + x * 3] = Math.round((x / width) * 255);
            rows[row + 2 + x * 3] = Math.round((y / height) * 255);
            rows[row + 3 + x * 3] = 128;
        }
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 2;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(rows)), pngChunk("IEND", Buffer.alloc(0))]);
}

/** WebP 文件头里的宽高（有损 `VP8 `、无损 `VP8L`、扩展 `VP8X` 三种）。 */
function webpSize(bytes: Buffer): {width: number; height: number} {
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString("latin1")).toBe("WEBP");
    const kind = bytes.subarray(12, 16).toString("latin1");
    if (kind === "VP8 ") return {width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff};
    if (kind === "VP8L") {
        const bits = bytes.readUInt32LE(21);
        return {width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1};
    }
    if (kind === "VP8X") return {width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1};
    throw new Error(`不认识的 WebP 块 ${kind}`);
}

const botDir = (): string => join(stateRoot, "bots", "lyra");
const userAvatarFiles = async (): Promise<string[]> => (await readdir(botDir())).filter((name) => name.startsWith("avatar-user."));
const presetAvatarFile = async (): Promise<string> => {
    const [name] = (await readdir(botDir())).filter((entry) => /^avatar\.(png|webp|jpe?g)$/u.test(entry));
    expect(name, "bot 目录里的预设头像").toBeDefined();
    return join(botDir(), name!);
};
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** 在页面里取一个头像地址的图：内容的摘要、尺寸与几个点的像素（RGBA）。 */
async function readAvatar(page: Page, src: string, points: readonly (readonly [number, number])[] = []): Promise<{hash: string; width: number; height: number; pixels: number[][]}> {
    return page.evaluate(async ({src: url, points: at}) => {
        const response = await fetch(url);
        const blob = await response.blob();
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        return {hash, width: bitmap.width, height: bitmap.height, pixels: at.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data))};
    }, {src, points: points.map((point) => [...point])});
}

// ---- 页面 ----

/** 右栏的消息视图：收着时是 bot 头像列，对话的头在面板头上（同 bots-chat.e2e.ts）。 */
const MESSAGES = "nbook.agent.conversation";
const contact = (page: Page) => page.locator("[data-rail=\"auxiliarybar\"] [data-strip-contact='nbook.bots/lyra']");
const contactImage = (page: Page) => contact(page).locator("img");
const chat = (page: Page) => page.locator("[data-messages-chat]");
const handle = (page: Page) => page.locator(`[data-panel-tab="view:${MESSAGES}"]`);
const headerTitle = (page: Page) => handle(page).locator("[data-header-title]");
const headerAvatar = (page: Page) => handle(page).locator("[data-header-avatar]");

/**
 * 打开作品，在消息视图里点她。`name` 给了就核对面板头的名字；不给只等到名字出来：用例共用一个状态根，前面的用例失败时 Playwright 会换一个
 * 新 worker 重起状态根，后面的用例再从“星璃”开始，所以除了第一条，用例不靠前一条留下的名字。
 */
async function openBot(page: Page, name?: string | RegExp): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await contact(page).click();
    await expect(headerTitle(page)).toHaveText(name ?? /^(?!正在加载)\S+/u);
    await expect(chat(page).getByRole("textbox", {name: "消息输入框"})).toBeVisible();
}

const botPage = (page: Page) => page.locator("[data-bot-settings]");
/** 顶上那一排 Bot 里的一位；不给 id 就是全部。 */
const botItem = (page: Page, id?: string) => botPage(page).locator("[data-bot-strip]").locator(id === undefined ? "[role=radio]" : `[data-value="${id}"]`);
const nameBox = (page: Page) => botPage(page).locator("[data-bot-name]");
const avatarButton = (page: Page) => botPage(page).locator("[data-bot-avatar]");
const errorLine = (page: Page) => botPage(page).locator("[data-bot-identity-error]");
const cropDialog = (page: Page) => page.getByRole("dialog", {name: "调整头像"});

/** 打开设置，走到“Bot”页，等这一页读到 Bot。 */
async function openBotSettings(page: Page): Promise<void> {
    await openSettingsAt(page, "bots");
    await expect(botPage(page)).toHaveAttribute("data-state", "ready");
}

/** 书房（没有绑定作品的窗口）里的“Bot”页。 */
async function openShelfBotSettings(page: Page): Promise<void> {
    await page.goto(new URL("/", server.url).href);
    await expect(page.locator("[data-shelf-desk]")).toBeVisible();
    await openBotSettings(page);
}

async function renameTo(page: Page, name: string): Promise<void> {
    const box = nameBox(page);
    await box.fill(name);
    await box.press("Enter");
}

/** 本页发给后端的 `rename` 请求（经 RPC 的 WebSocket）：断言“没发请求”要先有一次发出去的做对照。 */
function recordRenames(page: Page): string[] {
    const renames: string[] = [];
    page.on("websocket", (socket) => socket.on("framesent", (frame) => {
        if (typeof frame.payload !== "string" || !frame.payload.includes("\"type\":\"request\"")) return;
        const parsed = JSON.parse(frame.payload) as {type?: string; contract?: string; method?: string; input?: {name?: string}};
        if (parsed.type === "request" && parsed.contract === "nbook.bots/bots" && parsed.method === "rename") renames.push(parsed.input?.name ?? "");
    }));
    return renames;
}

/** 点头像出菜单、点“上传图片…”，拿到系统的选文件框并交给它这个文件。 */
async function uploadViaMenu(page: Page, file: string): Promise<void> {
    await avatarButton(page).click();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), menuItem(page, "upload").click()]);
    expect(chooser.isMultiple()).toBe(false);
    await chooser.setFiles(file);
}

/** 头像菜单的项：data 属性挂在文字上（`DropdownMenu` 的项槽），可点的是外面的 menuitem。 */
const menuItem = (page: Page, which: "upload" | "reset"): Locator => page.locator(`[role=menuitem]:has([data-bot-avatar-${which}])`);

/** 取景区里图片的位置：`transform` 的平移量（屏幕像素）。 */
const cropImageOffset = (page: Page) => page.locator("[data-avatar-crop-image]").evaluate((image) => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(image).transform);
    return [matrix.e, matrix.f];
});

const approvalTrigger = (page: Page) => botPage(page).locator("[data-bot-approval] [data-approval-mode-trigger]");
const composerApproval = (page: Page) => chat(page).locator("[data-composer-action=\"approval\"]");

test("验收 3：设置里“Bot”页改名并回车，消息视图的头像列与面板头随即写新名字；Esc 放弃编辑不关设置窗口", async ({page}) => {
    await openBot(page, "星璃");
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
    await openBotSettings(page);
    await expect(nameBox(page)).toHaveValue("星璃");
    await expect(botItem(page, "lyra")).toHaveAttribute("aria-checked", "true");

    await renameTo(page, "小璃");
    await expect(contact(page)).toHaveAttribute("aria-label", "小璃");
    await expect(headerTitle(page)).toHaveText("小璃");
    await expect(botItem(page, "lyra")).toContainText("小璃");
    await expect(nameBox(page)).toHaveValue("小璃");
    await expect(errorLine(page)).toHaveText("");

    // Esc：框里回到存着的名字，设置窗口还在。前提：框真被改过。
    await nameBox(page).fill("临时的字");
    await expect(nameBox(page)).toHaveValue("临时的字");
    await nameBox(page).press("Escape");
    await expect(nameBox(page)).toHaveValue("小璃");
    await expect(settingsWindow(page)).toBeVisible();
    await expect(contact(page)).toHaveAttribute("aria-label", "小璃");
});

test("验收 3：上传 1200×800 的 PNG，在“调整头像”里拖到右边、放大到 2 倍后“使用”：bot 目录里是 256×256 的 avatar-user.webp，消息视图的头像换成新图；“恢复预设头像”后用户头像不在、头像回到预设", async ({page}) => {
    await openBot(page);
    const presetSrc = (await contactImage(page).getAttribute("src"))!;
    expect(presetSrc).toMatch(/\?v=/u);
    await openBotSettings(page);

    // 起点：用的是预设头像，“恢复预设头像”停用；菜单里 Esc 只收菜单。
    await expect(avatarButton(page)).toHaveAttribute("data-bot-avatar-state", "preset");
    expect(await userAvatarFiles()).toEqual([]);
    await avatarButton(page).click();
    await expect(menuItem(page, "reset")).toHaveAttribute("aria-disabled", "true");
    await expect(menuItem(page, "upload")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menuItem(page, "upload")).toHaveCount(0);
    await expect(settingsWindow(page)).toBeVisible();

    // 上传：选文件框只收三种图；打开“调整头像”，图片居中、1 倍。
    await uploadViaMenu(page, sourcePng);
    const dialog = cropDialog(page);
    await expect(dialog).toBeVisible();
    const slider = dialog.getByRole("slider");
    await expect(slider).toHaveAttribute("aria-valuenow", "1");
    // 1 倍：显示 360×240，取景区 280，居中时左上角在 (-40, 20) 的一半：((280-360)/2, (280-240)/2) = (-40, 20)。
    await expect.poll(() => cropImageOffset(page)).toEqual([-40, 20]);

    // 拖到右边：夹在边上（图片中心偏出取景框中心 60px，左上角 (20, 20)）。拖得比能动的多，夹紧后停在边上。
    const stage = (await page.locator("[data-avatar-crop-stage]").boundingBox())!;
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width / 2 + 200, stage.y + stage.height / 2, {steps: 8});
    await page.mouse.up();
    await expect.poll(() => cropImageOffset(page)).toEqual([20, 20]);
    // 放大到 2 倍：滑块每次 0.05。显示 720×480，偏移跟着加倍（120），左上角 (-100, -100)。
    await slider.focus();
    for (let step = 0; step < 20; step++) await page.keyboard.press("ArrowRight");
    await expect.poll(async () => Number(await slider.getAttribute("aria-valuenow"))).toBeCloseTo(2, 5);
    await expect.poll(() => cropImageOffset(page)).toEqual([-100, -100]);
    await dialog.getByRole("button", {name: "使用"}).click();

    // 关了对话框、头像按钮拿回焦点，写完后是用户头像。
    await expect(dialog).toHaveCount(0);
    await expect(avatarButton(page)).toHaveAttribute("data-bot-avatar-state", "custom");
    await expect(avatarButton(page)).toBeFocused();
    await expect(errorLine(page)).toHaveText("");
    const files = await userAvatarFiles();
    expect(files).toEqual(["avatar-user.webp"]);
    expect(webpSize(await readFile(join(botDir(), files[0]!)))).toEqual({width: 256, height: 256});

    // 消息视图里换成新图：地址带新的版本，面板头同一张。
    await expect.poll(() => contactImage(page).getAttribute("src")).not.toBe(presetSrc);
    const customSrc = (await contactImage(page).getAttribute("src"))!;
    expect(customSrc).toMatch(/\?v=/u);
    await expect(headerAvatar(page)).toHaveAttribute("src", customSrc);
    await expect(avatarButton(page).locator("img")).toHaveAttribute("src", customSrc);
    // 取景框对着原图 x 200 到 600、y 200 到 600：红色分量（横坐标）与绿色分量（纵坐标）按位置读回来。像素按 256×256 的输出取，WebP 有损，留 12 的余量。
    const points = [[8, 128], [248, 128], [128, 8], [128, 248]] as const;
    const avatar = await readAvatar(page, customSrc, points);
    expect([avatar.width, avatar.height]).toEqual([256, 256]);
    const expectedRed = (px: number) => ((200 + (px + 0.5) * 400 / 256) / SOURCE_WIDTH) * 255;
    const expectedGreen = (px: number) => ((200 + (px + 0.5) * 400 / 256) / SOURCE_HEIGHT) * 255;
    expect(Math.abs(avatar.pixels[0]![0]! - expectedRed(8))).toBeLessThan(12);
    expect(Math.abs(avatar.pixels[1]![0]! - expectedRed(248))).toBeLessThan(12);
    expect(Math.abs(avatar.pixels[2]![1]! - expectedGreen(8))).toBeLessThan(12);
    expect(Math.abs(avatar.pixels[3]![1]! - expectedGreen(248))).toBeLessThan(12);

    // 恢复预设头像：不先确认，用户头像文件不在，头像回到预设的那张。
    await avatarButton(page).click();
    await expect(menuItem(page, "reset")).not.toHaveAttribute("aria-disabled", "true");
    await menuItem(page, "reset").click();
    await expect(avatarButton(page)).toHaveAttribute("data-bot-avatar-state", "preset");
    expect(await userAvatarFiles()).toEqual([]);
    await expect.poll(() => contactImage(page).getAttribute("src")).not.toBe(customSrc);
    const restoredSrc = (await contactImage(page).getAttribute("src"))!;
    await expect(headerAvatar(page)).toHaveAttribute("src", restoredSrc);
    expect((await readAvatar(page, restoredSrc)).hash).toBe(sha256(await readFile(await presetAvatarFile())));
    await expect(errorLine(page)).toHaveText("");
});

test("验收 3：审批模式在页面与对话两边互相跟随（两个窗口，不用重开）；点“岗位”一行的按钮，同一页下面的岗位里“星璃”那一行展开", async ({browser}) => {
    const context = await browser.newContext({reducedMotion: "reduce"});
    const chatPage = await context.newPage();
    const settingsPage = await context.newPage();
    await openBot(chatPage);
    await settingsPage.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(settingsPage);
    await expect(settingsPage.locator("[data-explorer-row]").first()).toBeVisible();
    await openBotSettings(settingsPage);

    // 起点：两边都是“都放手”（新会话的缺省）。
    await expect(botPage(settingsPage).locator("[data-bot-main]")).toHaveAttribute("data-bot-main-state", "ready");
    await expect(approvalTrigger(settingsPage)).toHaveAttribute("aria-label", "审批模式：都放手");
    await expect(composerApproval(chatPage)).toHaveAttribute("aria-label", /^审批模式：都放手/u);

    // 页面上改成“执行前先问”，对话里的控件随即跟着变。
    await approvalTrigger(settingsPage).click();
    await settingsPage.getByRole("menuitemradio", {name: /执行前先问/u}).click();
    await expect(approvalTrigger(settingsPage)).toHaveAttribute("aria-label", "审批模式：执行前先问");
    await expect(composerApproval(chatPage)).toHaveAttribute("aria-label", /^审批模式：执行前先问/u);

    // 对话里改回“都放手”，开着的页面随即跟着变。
    await composerApproval(chatPage).click();
    await chatPage.getByRole("menuitemradio", {name: /都放手/u}).click();
    await expect(composerApproval(chatPage)).toHaveAttribute("aria-label", /^审批模式：都放手/u);
    await expect(approvalTrigger(settingsPage)).toHaveAttribute("aria-label", "审批模式：都放手");
    await expect(botPage(settingsPage).locator("[data-bot-main]")).toHaveAttribute("data-bot-main-state", "ready");

    // “岗位”一行：下拉写岗位的名字；按钮展开同一页下面那个岗位的一行并滚进视野，设置窗口不关。
    const profile = botPage(settingsPage).locator("[data-bot-profile]");
    await expect(profile).toContainText("星璃");
    const profileRow = settingsSection(settingsPage, "nbook.agent.profiles").locator("[data-profile-item='nbook.bots.companion']");
    await expect(profileRow).toHaveAttribute("aria-expanded", "false");
    await botPage(settingsPage).locator("[data-bot-profile-open]").click();
    await expect(profileRow).toHaveAttribute("aria-expanded", "true");
    await expect(profileRow).toContainText("星璃");
    await expect(profileRow).toBeInViewport();
    await expect(settingsWindow(settingsPage)).toBeVisible();
    await context.close();
});

test("bots.md 输出 18：作品窗口里“人设与记忆”一组：“打开”以正式标签打开 persona.md、设置窗口关上；“在资源管理器中显示”展开“Bot”根、选中并展开 bot 那一行，下面有 persona.md 与 memory/", async ({page}) => {
    await openBot(page);
    // 起点：Bot 根所在的“Agent 设定”分节收着、编辑区没有 persona.md 的标签（下面的展开与打开都是按钮做的）。
    const row = (address: string) => page.locator(`[data-explorer-row="${address}"]`);
    await expect(sectionTitle(page, "agent")).toHaveAttribute("aria-expanded", "false");
    const personaTab = page.locator("[data-editor-tab][title='bots://lyra/persona.md']");
    await expect(personaTab).toHaveCount(0);
    await openBotSettings(page);
    const group = botPage(page).locator("[data-bot-memory-group]");
    await expect(group).toContainText("人设与记忆");

    await group.locator("[data-bot-open-persona]").click();
    await expect(personaTab).toHaveCount(1);
    await expect(personaTab).toHaveAttribute("aria-selected", "true");
    await expect(personaTab).not.toHaveAttribute("data-editor-tab-preview");
    await expect(settingsWindow(page)).toBeHidden();

    await openBotSettings(page);
    await group.locator("[data-bot-reveal-memory]").click();
    await expect(sectionTitle(page, "agent")).toHaveAttribute("aria-expanded", "true");
    await expect(row("bots://")).toHaveAttribute("aria-expanded", "true");
    await expect(row("bots://lyra")).toHaveAttribute("aria-selected", "true");
    await expect(row("bots://lyra")).toHaveAttribute("aria-expanded", "true");
    await expect(row("bots://lyra/persona.md")).toBeAttached();
    await expect(row("bots://lyra/memory")).toBeAttached();
    await expect(settingsWindow(page)).toBeHidden();
    // 没有失败通知。
    await expect(page.getByText("人设没有打开")).toHaveCount(0);
    await expect(page.getByText("记忆没有在资源管理器中显示")).toHaveCount(0);
});

test("bots.md 输出 33：给 Bot 换成刚用中文名建的岗位，对话照常打开；刷新后还是它，再换回来", async ({page}) => {
    await openBot(page);
    await openBotSettings(page);
    await page.locator("[data-profile-create]").click();
    await page.locator("[data-profile-new] input").fill("严格的校对员");
    await page.getByRole("button", {name: "新建", exact: true}).click();
    await expect(page.locator("[data-profile-detail='user.yan-ge-de-jiao-dui-yuan']")).toBeVisible();

    const pick = botPage(page).locator("[data-bot-profile-select]");
    const choose = async (name: string): Promise<void> => {
        await pick.click();
        await page.getByRole("option", {name, exact: true}).click();
        await expect(pick).toContainText(name);
        await expect(botPage(page).locator("[data-bot-main]")).toHaveAttribute("data-bot-main-state", "ready");
        await expect(botPage(page)).not.toContainText("岗位没有换");
    };
    await choose("严格的校对员");
    await openBot(page);
    await openBotSettings(page);
    await expect(pick).toContainText("严格的校对员");
    await choose("星璃");
});

test("bots.md 输出 16：同一个文件选完再选一次也开“调整头像”；取消后头像不变、焦点回到头像按钮", async ({page}) => {
    await openBot(page);
    await openBotSettings(page);
    const before = (await avatarButton(page).locator("img").getAttribute("src"))!;
    const input = botPage(page).locator("[data-bot-avatar-file]");
    // 经路径选：浏览器只在选中的文件与上一次不同时发 change，所以选完不清掉输入框的话，第二次不会再开对话框。
    await input.setInputFiles(sourcePng);
    await expect(cropDialog(page)).toBeVisible();
    await cropDialog(page).getByRole("button", {name: "取消"}).click();
    await expect(cropDialog(page)).toHaveCount(0);
    await expect(avatarButton(page)).toBeFocused();
    await input.setInputFiles(sourcePng);
    await expect(cropDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(cropDialog(page)).toHaveCount(0);
    await expect(settingsWindow(page)).toBeVisible();
    await expect(avatarButton(page).locator("img")).toHaveAttribute("src", before);
    expect(await userAvatarFiles()).toEqual([]);
});

test("bots.md 输出 14：“Bot”页上 Bot 在前、岗位在后；窗口缩窄后那一排 Bot 与下面的几行都不横向溢出", async ({page}) => {
    await openBot(page);
    await openBotSettings(page);
    const bots = (await settingsSection(page, "nbook.bots").boundingBox())!;
    const profiles = (await settingsSection(page, "nbook.agent.profiles").boundingBox())!;
    expect(bots.y).toBeLessThan(profiles.y);

    // 没调过大小的窗口跟视口走：视口缩到 700，页面（减去左栏）不到 600。
    await page.setViewportSize({width: 700, height: 900});
    await expect.poll(async () => (await botPage(page).boundingBox())!.width).toBeLessThan(600);
    await expect(botItem(page, "lyra")).toBeVisible();
    expect(await settingsWindow(page).locator(".settings-window__scroll").evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
});

test("bots.md 输出 16：聚焦头像按钮后按回车、按空格各打开菜单；Esc 收起", async ({page}) => {
    await openBot(page);
    await openBotSettings(page);
    const upload = menuItem(page, "upload");
    for (const pressed of ["Enter", "Space"]) {
        await avatarButton(page).focus();
        await expect(avatarButton(page)).toBeFocused();
        await expect(upload).toHaveCount(0);
        await page.keyboard.press(pressed);
        await expect(upload).toBeVisible();
        await expect(menuItem(page, "reset")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(upload).toHaveCount(0);
        await expect(settingsWindow(page)).toBeVisible();
    }
});

test("验收 4：书房里“Bot”页可用，有身份与主对话两组、没有“人设与记忆”；名字改空后失去焦点，框里回到原名、没有请求；30 MiB 的文件不开“调整头像”，失败原因一行写明太大", async ({page}) => {
    const renames = recordRenames(page);
    await openShelfBotSettings(page);
    const original = await nameBox(page).inputValue();
    expect(original).not.toBe("");
    await expect(avatarButton(page)).toBeVisible();
    await expect(botPage(page).locator("[data-bot-main]")).toHaveAttribute("data-bot-main-state", "ready");
    await expect(botPage(page).locator("[data-bot-profile-open]")).toBeVisible();
    await expect(approvalTrigger(page)).toBeVisible();
    // 书房里没有编辑器与资源管理器：这一组不在（前提是页面已经画全了，上面的主对话那一组已就绪）。
    await expect(botPage(page).locator("[data-bot-memory-group], [data-bot-open-persona], [data-bot-reveal-memory]")).toHaveCount(0);
    await expect(botPage(page)).not.toContainText("人设与记忆");

    // 空名：先做一次真的改名，证明记录器看得到请求；再清空名字失去焦点；最后再改一次，两次之间没有多出请求（改名走同一条队列，后一次到了就说明空名那次没发）。
    await renameTo(page, "书房里改的");
    await expect(nameBox(page)).toHaveValue("书房里改的");
    await expect.poll(() => renames).toEqual(["书房里改的"]);
    await nameBox(page).fill("");
    await expect(nameBox(page)).toHaveValue("");
    await avatarButton(page).focus();
    await expect(nameBox(page)).toHaveValue("书房里改的");
    await expect(errorLine(page)).toHaveText("");
    await nameBox(page).fill("  ");
    await avatarButton(page).focus();
    await expect(nameBox(page)).toHaveValue("书房里改的");
    await renameTo(page, original);
    await expect.poll(() => renames).toEqual(["书房里改的", original]);
    await expect(nameBox(page)).toHaveValue(original);

    // 30 MiB：不开对话框。前提：同一个入口选一张正常的图会开（先开再取消）。
    const input = botPage(page).locator("[data-bot-avatar-file]");
    await input.setInputFiles(sourcePng);
    await expect(cropDialog(page)).toBeVisible();
    await cropDialog(page).getByRole("button", {name: "取消"}).click();
    await expect(cropDialog(page)).toHaveCount(0);
    await input.setInputFiles(bigFile);
    await expect(errorLine(page)).toHaveText("头像没有换上：图片超过 20 MiB");
    await expect(cropDialog(page)).toHaveCount(0);
    await expect(botPage(page).locator("[data-avatar-crop]")).toHaveCount(0);
    expect(await userAvatarFiles()).toEqual([]);
});

test("view.md 验收 5：两个窗口，一个停在她的主对话，另一个在“Bot”页改名并换头像：联系人行、面板头随即是新名字与新头像，主对话不重开", async ({browser}) => {
    const context = await browser.newContext({reducedMotion: "reduce"});
    const viewPage = await context.newPage();
    const settingsPage = await context.newPage();
    await openBot(viewPage);
    await settingsPage.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(settingsPage);
    await expect(settingsPage.locator("[data-explorer-row]").first()).toBeVisible();
    await openBotSettings(settingsPage);

    // 记号：主对话那一块的元素与输入框里没发出去的字。重开主对话会重建这些，记号随之消失。
    const input = chat(viewPage).getByRole("textbox", {name: "消息输入框"});
    await input.click();
    await viewPage.keyboard.type("没发出去的草稿");
    await chat(viewPage).evaluate((node) => node.setAttribute("data-e2e-kept", "1"));
    const beforeSrc = (await contactImage(viewPage).getAttribute("src"))!;

    await renameTo(settingsPage, "璃二号");
    await expect(contact(viewPage)).toHaveAttribute("aria-label", "璃二号");
    await expect(headerTitle(viewPage)).toHaveText("璃二号");
    await uploadViaMenu(settingsPage, sourcePng);
    await expect(cropDialog(settingsPage)).toBeVisible();
    await cropDialog(settingsPage).getByRole("button", {name: "使用"}).click();
    await expect(avatarButton(settingsPage)).toHaveAttribute("data-bot-avatar-state", "custom");
    await expect.poll(() => contactImage(viewPage).getAttribute("src")).not.toBe(beforeSrc);
    const newSrc = (await contactImage(viewPage).getAttribute("src"))!;
    expect(newSrc).toMatch(/\?v=/u);
    await expect(headerAvatar(viewPage)).toHaveAttribute("src", newSrc);
    expect((await readAvatar(viewPage, newSrc)).width).toBe(256);

    await expect(chat(viewPage)).toHaveAttribute("data-e2e-kept", "1");
    await expect(input).toContainText("没发出去的草稿");
    await expect(headerTitle(viewPage)).toHaveText("璃二号");
    await context.close();
});

/** 等两帧：点击之后界面该有的变化（对话框打开）已经做完，再断言“没有变化”才不是在变化之前看。 */
const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test("bots.md 验收 6：“新建 bot”的名字框预填预设名，改成“小星”后新建，那一排末尾出现并选中；删掉她，确认框写着会先停下，确认后那一排没有她、选中第一个、联系人也不在；只剩一个 bot 时删除按钮点了不开确认框", async ({page}) => {
    await openBot(page);
    await openBotSettings(page);
    const items = botItem(page);
    const removeButton = botPage(page).locator("[data-bot-remove]");
    const createDialog = page.locator("[data-new-bot-dialog]");
    // 确认框是 AlertDialog，按角色找（BotSettingsPage.md；同一时刻只会有一个）。
    const removeDialog = page.getByRole("alertdialog");
    // 起点：只有第一次启动建出的那一个。前面的用例留下别的 bot 时这条的前提不成立，先在这里失败。
    await expect(items).toHaveCount(1);
    const firstId = (await items.first().getAttribute("data-value"))!;

    // 只剩一个：按钮仍可聚焦但标 aria-disabled，点了不开确认框（对照在后面：有两个时同一个按钮点了开）。
    await expect(removeButton).toHaveAttribute("aria-disabled", "true");
    // aria-disabled 的按钮 Playwright 当作“不可用”不点；用户照样点得到，所以强制点。
    await removeButton.click({force: true});
    await settle(page);
    await expect(removeDialog).toHaveCount(0);
    await expect(items).toHaveCount(1);

    // 新建：名字框是预设名“星璃”（第一个 bot 已被前面的用例改过名，所以不是她的名字）；改成“小星”后新建。
    await botPage(page).locator("[data-bot-create='strip']").click();
    await expect(createDialog).toBeVisible();
    await expect(createDialog.locator("[data-new-bot-name]")).toHaveValue("星璃");
    // 应用自带两个预设：单选组里星璃在前并选中，助手其次（bots.md 输出 2、20、26）；名字没改过时换预设会换名字预填。
    const presets = createDialog.locator("[data-new-bot-presets]");
    // 单选项的字写在外面的标签上，按可访问名称核对次序。
    await expect(presets.getByRole("radio")).toHaveCount(2);
    await expect(presets.getByRole("radio").nth(0)).toHaveAccessibleName("星璃");
    await expect(presets.getByRole("radio").nth(1)).toHaveAccessibleName("助手");
    await expect(presets.getByRole("radio", {name: "星璃"})).toHaveAttribute("aria-checked", "true");
    await presets.getByRole("radio", {name: "助手"}).click();
    await expect(presets.getByRole("radio", {name: "助手"})).toHaveAttribute("aria-checked", "true");
    await expect(createDialog.locator("[data-new-bot-name]")).toHaveValue("助手");
    await presets.getByRole("radio", {name: "星璃"}).click();
    await expect(createDialog.locator("[data-new-bot-name]")).toHaveValue("星璃");
    await createDialog.locator("[data-new-bot-name]").fill("小星");
    await createDialog.locator("[data-new-bot-confirm]").click();
    await expect(createDialog).toHaveCount(0);
    await expect(items).toHaveCount(2);
    const created = items.last();
    await expect(created).toContainText("小星");
    await expect(created).toHaveAttribute("aria-checked", "true");
    const createdId = (await created.getAttribute("data-value"))!;
    expect(createdId).not.toBe(firstId);
    await expect(nameBox(page)).toHaveValue("小星");
    // 消息视图的联系人里也有她，bot 目录里有她的目录。
    const createdContact = page.locator(`[data-rail="auxiliarybar"] [data-strip-contact='nbook.bots/${createdId}']`);
    await expect(createdContact).toHaveAttribute("aria-label", "小星");
    expect((await readdir(join(stateRoot, "bots"))).includes(createdId)).toBe(true);

    // 删除：确认框写着会先停下；确认后那一排只剩第一个并选中，联系人与目录都不在。
    await expect(removeButton).not.toHaveAttribute("aria-disabled", "true");
    await removeButton.click();
    await expect(removeDialog).toBeVisible();
    await expect(removeDialog).toContainText("小星");
    await expect(removeDialog).toContainText("会先停下");
    await removeDialog.getByRole("button", {name: "删除"}).click();
    await expect(removeDialog).toHaveCount(0);
    await expect(items).toHaveCount(1);
    await expect(items.first()).toHaveAttribute("data-value", firstId);
    await expect(items.first()).toHaveAttribute("aria-checked", "true");
    await expect(createdContact).toHaveCount(0);
    // 目录改名藏起：原来的名字不在了（墓碑的写法不属于这条验收）。
    expect((await readdir(join(stateRoot, "bots"))).includes(createdId)).toBe(false);
    // 又只剩一个：删除按钮回到点了不开确认框。
    await expect(removeButton).toHaveAttribute("aria-disabled", "true");
});

test("验收 3：重启服务端后名字与头像照旧", async ({page}) => {
    await openBot(page);
    await openBotSettings(page);
    await renameTo(page, "重启后的璃");
    await expect(contact(page)).toHaveAttribute("aria-label", "重启后的璃");
    // 用户头像：自己换一张（前面的用例留下的不算数，前面失败时状态根是新的），再记下图的摘要。
    await uploadViaMenu(page, sourcePng);
    await cropDialog(page).getByRole("button", {name: "使用"}).click();
    await expect(avatarButton(page)).toHaveAttribute("data-bot-avatar-state", "custom");
    const files = await userAvatarFiles();
    expect(files).toEqual(["avatar-user.webp"]);
    const before = await readAvatar(page, (await contactImage(page).getAttribute("src"))!);
    expect(before.hash).toBe(sha256(await readFile(join(botDir(), files[0]!))));

    await page.close();
    expect(await server.stop()).toBe(0);
    server = await startProductServer(stateRoot);

    const reopened = await page.context().newPage();
    await openBot(reopened, "重启后的璃");
    await openBotSettings(reopened);
    await expect(nameBox(reopened)).toHaveValue("重启后的璃");
    await expect(avatarButton(reopened)).toHaveAttribute("data-bot-avatar-state", "custom");
    const after = await readAvatar(reopened, (await contactImage(reopened).getAttribute("src"))!);
    expect(after.hash).toBe(before.hash);
    expect(await userAvatarFiles()).toEqual(files);
});
