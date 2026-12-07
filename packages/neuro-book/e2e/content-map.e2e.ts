/** 内容导图在隔离 Chrome 与源码开发服务上的真实导航、刷新、窄屏和两书隔离；只使用系统 Temp 中的合成作品。 */
import {execFile} from "node:child_process";
import {mkdir, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, startDevSession} from "./fixtures";
import type {DevSession} from "./fixtures";

test.use({viewport: {width: 1440, height: 900}, contextOptions: {reducedMotion: "no-preference"}});
let root = "";
let dev: DevSession | undefined;
const snapshots = new Map<string, string>();

test.beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-e2e", "content-map");
    const projects: Array<{id: string; name: string; path: string}> = [];
    for (const name of ["map-a", "map-b", "map-large"]) {
        const path = join(root, name);
        const {stdout} = await promisify(execFile)("bun", ["scripts/canon-sample.ts", "--plot", "--modules", path], {cwd: PACKAGE_ROOT});
        projects.push({id: (JSON.parse(stdout) as {projectId: string}).projectId, name, path});
        const binder = join(path, "manuscripts.binder", "binder.xml");
        const source = await readFile(binder, "utf8");
        const chapters: string[] = source.match(/<chapter[^>]*\/>/gu) ?? [];
        if (name === "map-large") chapters.push(...Array.from({length:1500},(_,i) => `<chapter id="${100+i}" title="合成章节 ${i+1}"/>`));
        await writeFile(binder, `<binder nextId="${name === "map-large" ? 1600 : 99}"><group title="${name} 第一卷">${chapters[0]}<group title="卷中卷">${chapters.slice(1).join("")}</group></group></binder>`);
        await writeFile(join(path, "manuscripts.binder", "00098-未编排验收.md"), `${name} 的合成验收正文。\n`);
        for (const file of await readdir(join(path, "manuscripts.binder"))) snapshots.set(join(path, "manuscripts.binder", file), await readFile(join(path, "manuscripts.binder", file), "utf8"));
    }
    await mkdir(join(root, "state", "user"), {recursive: true});
    await writeFile(join(root, "state", "projects.json"), JSON.stringify({schema: 1, projects}));
    dev = await startDevSession(join(root, "state"));
});

test.afterAll(async () => {
    if (dev !== undefined) {
        dev.child.kill("SIGTERM");
        expect(await dev.exit).toBe(0);
    }
    for (const [path, text] of snapshots) expect(await readFile(path, "utf8")).toBe(text);
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function openMap(page: Page, project: string): Promise<void> {
    await page.goto(new URL(`/?project=${project}`, dev!.pageUrl).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    const entry = page.locator('[data-tool-view="nbook.plot.sidebar"]');
    await expect(async () => {
        if (await entry.getAttribute("aria-pressed") !== "true") await entry.click({timeout: 2000});
        await page.locator("[data-plot-sidebar]").getByRole("button", {name: "内容导图", exact: true}).click({timeout: 2000});
    }).toPass({timeout: 15_000});
    await expect(page.locator('[data-plot-page="map"]')).toBeVisible();
}

test("作品关系树可沿人物原地展开，补充构思，沿剧情线返回章节", async ({page}, info) => {
    await openMap(page, "map-a");
    const openTree = () => page.getByRole("radio", {name: "关系树", exact: true}).click();
    await openTree();
    const tree = page.locator("[data-relation-map]");
    const choose = async (name: string, field = "从人物或剧情线开始") => {
        const picker = tree.getByRole("combobox", {name: field});
        await picker.click();
        await picker.fill(name);
        await expect(picker).toHaveValue(name);
        await page.getByRole("option").filter({hasText: name}).first().click();
    };
    await choose("星瑕");
    const newRoot = tree.getByRole("button", {name: "新增起点"});
    await newRoot.press("Enter");
    await tree.getByRole("textbox", {name: "名称", exact: true}).press("Escape");
    await expect(newRoot).toBeFocused();
    const rootWidth = () => tree.locator(".root").evaluate(el => el.getBoundingClientRect().width);
    const originalWidth = await rootWidth();
    await tree.getByRole("button", {name: "全屏", exact: true}).click();
    await expect.poll(() => tree.evaluate(el => document.fullscreenElement === el)).toBe(true);
    const sameRow = await tree.getByRole("button", {name: "退出全屏"}).boundingBox();
    const pickerBox = await tree.getByRole("combobox", {name: "从人物或剧情线开始"}).boundingBox();
    expect(Math.abs(sameRow!.y - pickerBox!.y)).toBeLessThan(8);
    await choose("星瑕");
    await tree.getByRole("button", {name: "退出全屏"}).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    await tree.getByRole("button", {name: "放大比例"}).click();
    await expect.poll(rootWidth).toBeGreaterThan(originalWidth * 1.2);
    await tree.getByRole("button", {name: "缩小比例"}).click();
    const sister = tree.locator("li").filter({has: page.getByText("→ 妹妹", {exact:true})}).first();
    await sister.getByRole("button", {name:"星瑾", exact:true}).click();
    await expect(sister).toContainText("← 妹妹");
    await expect(sister).toContainText("已在此路径");
    await expect(tree.locator(".root")).toContainText("星瑕");
    await tree.getByRole("button", {name: "在「星瑕」旁添加", exact:true}).first().click();
    await choose("星瑾", "选择关联对象");
    await tree.getByRole("textbox", {name:"关系名称"}).fill("共同保管钥匙");
    await tree.getByRole("button", {name:"保存",exact:true}).click();
    await expect(tree).toContainText("共同保管钥匙");
    await tree.getByRole("button", {name:"新增起点"}).click();
    await tree.getByRole("textbox", {name:"名称",exact:true}).fill("构思中的访客");
    await tree.getByRole("button", {name:"保存",exact:true}).click();
    await tree.getByRole("button", {name:"在「构思中的访客」旁添加"}).click();
    await tree.getByRole("button", {name:"挂灵感"}).click();
    await tree.getByRole("textbox", {name:"灵感"}).fill("他为什么回来？");
    await tree.getByRole("button", {name:"保存",exact:true}).click();
    await expect(tree).toContainText("他为什么回来？");
    await expect(tree.getByText("正在保存…")).toHaveCount(0);
    await openMap(page, "map-a");
    await openTree();
    await choose("构思中的访客");
    await expect(tree).toContainText("他为什么回来？");
    await tree.getByRole("button", {name:"编辑起点"}).click();
    await tree.getByRole("textbox", {name:"名称",exact:true}).fill("旧友");
    await tree.getByRole("button", {name:"保存",exact:true}).click();
    await expect(tree.locator(".root")).toContainText("旧友");
    await expect(tree).toContainText("他为什么回来？");
    await tree.getByRole("button", {name:"编辑起点"}).click();
    await tree.getByRole("button", {name:"删除这条构思"}).click();
    await tree.getByRole("button", {name:"删除起点、关联和灵感"}).click();
    await expect(tree).not.toContainText("他为什么回来？");
    await choose("星瑾");
    await expect(tree).toContainText("← 共同保管钥匙");
    await choose("做个好哥哥");
    await tree.getByRole("button", {name:"在阳台读《如何做个好哥哥》", exact:true}).click();
    await expect(tree.getByRole("button", {name:/^第 1 章/u}).first()).toBeVisible();
    await page.screenshot({path: info.outputPath("relation-tree.png")});
    await tree.getByRole("button", {name:/^第 \d+ 章/u}).first().click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toBeVisible();
    await openMap(page, "map-b");
    await openTree();
    await choose("星瑾");
    await expect(tree).toContainText("← 妹妹");
    await expect(tree).not.toContainText("共同保管钥匙");
    await page.setViewportSize({width:390, height:844});
    await expect(tree.locator(".root")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const project of ["map-b","map-large"]) test(`首次打开全书点图可交互并完成布局 · ${project}`, async ({page}, info) => {
    await page.addInitScript(() => {
        window.Worker = class extends Worker {
            constructor(url:string | URL, options?:WorkerOptions) {
                super(url,options);
                if (String(url).includes("relation-layout.worker")) performance.mark("network-layout-start");
            }
        };
    });
    await openMap(page, project);
    await page.getByRole("radio", {name:"关系树",exact:true}).click();
    await expect(page.locator(".tree .root").first()).toBeVisible();
    const timing = await page.getByRole("radio",{name:"点图",exact:true}).evaluate(async button => {
        const start = performance.now();
        (button as HTMLElement).click();
        let first = 0, openingAngle = 0;
        for (;;) {
            await new Promise(requestAnimationFrame);
            const network = document.querySelector("[data-relation-network]");
            const dots = network?.querySelectorAll("[data-dot]");
            if (dots?.length && !first) {
                first = performance.now() - start;
                const transform = getComputedStyle(network!.querySelector(".arriving")!).transform;
                if (transform !== "none") {
                    const matrix = new DOMMatrix(transform);
                    openingAngle = Math.atan2(matrix.b,matrix.a)*180/Math.PI;
                }
            }
            if (first && !network?.querySelector('[role="status"]')) {
                const [worker] = performance.getEntriesByName("network-layout-start");
                return {nodes:dots!.length, first:Math.round(first), stable:Math.round(performance.now()-start), dataAndPrep:Math.round(worker.startTime-start),openingAngle};
            }
            if (performance.now()-start > 15000) throw new Error("等待点图超时");
        }
    });
    if (project === "map-large") {
        expect(timing.nodes).toBeGreaterThan(1500);
        expect(timing.first).toBeLessThan(timing.stable);
    }
    await info.attach("network-timing",{body:JSON.stringify(timing),contentType:"application/json"});
    console.log("network-timing", timing);
    const network = page.locator("[data-relation-network]");
    const field = network.locator(".arriving");
    expect(timing.openingAngle).toBeLessThan(0);
    expect(timing.openingAngle).toBeGreaterThanOrEqual(-4.01);
    await field.evaluate(async el => { await Promise.all(el.getAnimations().map(anim => anim.finished)); });
    await expect(field).toHaveCSS("transform","none");
    // 放大中心区，使大作品里的人物也能被鼠标准确抓住。
    await network.getByRole("button",{name:"放大比例"}).click();
    const actor = network.locator('[data-dot][aria-label="星瑾"]');
    const neighbour = network.locator('[data-dot][aria-label="星瑕"]');
    const chapter = network.locator('[data-dot="chapter:1"]');
    const position = (el:typeof actor) => el.evaluate(node => {
        const r = node.querySelector(".dot")!.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2};
    });
    const start = await position(actor), other = await position(neighbour), distant = await position(chapter);
    await page.mouse.move(start.x,start.y);
    await page.mouse.down();
    await page.mouse.move(start.x+50,start.y+12,{steps:8});
    await expect.poll(async () => Math.abs((await position(actor)).x-start.x-50)).toBeLessThan(2);
    await expect.poll(async () => (await position(neighbour)).x-other.x).toBeGreaterThan(4);
    // 人物通过事件连到章节；章节也会被带动，位移弱于人物的直接邻居。
    await expect.poll(async () => (await position(chapter)).x-distant.x).toBeGreaterThan(2);
    expect((await position(chapter)).x-distant.x).toBeLessThan((await position(neighbour)).x-other.x);
    await page.mouse.up();
    await expect.poll(async () => (await position(actor)).x-start.x).toBeLessThan(49);
    await expect.poll(async () => (await position(actor)).x-start.x).toBeGreaterThan(35);
    await actor.locator(".dot").click();
    await expect(actor).toHaveAttribute("aria-pressed","true");
});

test("多起点共享焦点、点图合并节点，命名连线可回树查看", async ({page}, info) => {
    await page.emulateMedia({reducedMotion:"reduce"});
    await openMap(page, "map-a");
    await page.getByRole("radio", {name:"关系树",exact:true}).click();
    const map = page.locator("[data-relation-map]");
    const choose = async (name: string, field: string) => {
        const box = map.getByRole("combobox",{name:field});
        await box.click();
        await box.fill(name);
        await page.getByRole("option").filter({hasText:name}).first().click();
    };
    await choose("星瑕", "从人物或剧情线开始");
    await map.getByRole("button",{name:"添加对照"}).click();
    await choose("星瑾", "添加对照");
    const tree = map.locator("[data-joined-tree]");
    const card = (name:string) => tree.locator("[data-tree-id]").and(tree.getByRole("button",{name,exact:true}));
    await expect(card("星瑾")).toHaveCount(1);
    const original = await card("星瑾").boundingBox();
    await map.getByRole("button", {name: "放大比例"}).click();
    expect((await card("星瑾").boundingBox())!.width).toBeCloseTo(original!.width * 1.25, 0);
    await map.getByRole("button", {name: "缩小比例"}).click();
    await tree.locator(".viewport").dispatchEvent("wheel", {ctrlKey: true, deltaY: -100});
    expect((await card("星瑾").boundingBox())!.width).toBeCloseTo(original!.width * 1.15, 0);
    await map.getByRole("button", {name: "115%", exact: true}).click();
    await card("星瑾").click();
    await expect(tree.locator(".inspector")).toContainText("← 妹妹");
    const compactCount = await tree.locator("[data-tree-id]").count();
    await tree.getByRole("button",{name:"展开关联"}).click();
    await expect.poll(() => tree.locator("[data-tree-id]").count()).toBeGreaterThan(compactCount);
    await tree.getByRole("button",{name:"收起关联"}).click();
    await expect(tree.locator("[data-tree-id]")).toHaveCount(compactCount);
    const firstId = await card("星瑕").getAttribute("data-tree-id");
    const sisterId = await card("星瑾").getAttribute("data-tree-id");
    await expect(tree.locator(`[data-from="${firstId}"][data-to="${sisterId}"]`).first()).toBeAttached();
    await map.getByRole("radio",{name:"点图",exact:true}).click();
    const network = map.locator("[data-relation-network]");
    const dot = (name: string) => network.locator("[data-dot]").and(network.getByRole("button",{name,exact:true}));
    await expect(dot("星瑾")).toHaveCount(1);
    await expect(network.locator(".arriving")).toHaveCSS("animation-name","none");
    await expect(dot("星瑾")).toHaveAttribute("aria-pressed","true");
    await expect(network.locator(".details")).toContainText("← 妹妹");
    const search = network.getByRole("textbox", {name: "定位节点…"});
    for (const name of ["星瑕", "星瑾"]) {
        await search.fill(name);
        await expect(network.locator(".find-item").first()).toContainText(name);
        await search.press("Enter");
        await expect(dot(name)).toHaveAttribute("aria-pressed", "true");
    }
    await network.getByRole("button", {name: "查看全图"}).click();
    const personColor = await dot("星瑾").locator(".dot").evaluate(el => getComputedStyle(el).fill);
    expect(await network.locator('[data-kind="event"] .dot').first().evaluate(el => getComputedStyle(el).fill)).not.toBe(personColor);
    const before = await dot("星瑾").locator(".dot").boundingBox();
    await network.getByRole("button",{name:/向右旋转/}).click();
    const after = await dot("星瑾").locator(".dot").boundingBox();
    expect(Math.abs(after!.x+after!.width/2-before!.x-before!.width/2)).toBeLessThan(2);
    await expect(dot("星瑾").locator("text")).toHaveAttribute("transform",/rotate\(-15\)/);
    await network.getByRole("button",{name:"回正"}).click();
    await network.getByRole("button",{name:"放大比例"}).click();
    await expect(network.locator('[data-kind="event"] text').first()).toBeAttached();
    await network.getByRole("button",{name:"查看全图"}).click();
    await dot("做个好哥哥").press("Enter");
    await network.getByRole("button",{name:"加入对照"}).click();
    await network.getByRole("radio",{name:"所选起点"}).click();
    await expect(dot("做个好哥哥")).toHaveCount(1);
    const bounds = (await network.locator("svg.surface").boundingBox())!;
    await page.keyboard.down("Shift");
    await page.mouse.move(bounds.x+5,bounds.y+5);
    await page.mouse.down();
    await page.mouse.move(bounds.x+35,bounds.y+5,{steps:4});
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await expect(network.getByRole("button",{name:"回正"})).toBeVisible();
    await network.getByRole("button",{name:"连线",exact:true}).click();
    await dot("星瑕").locator(".dot").click();
    await page.mouse.move(bounds.x + 50, bounds.y + 60);
    await expect(network.locator("line.lit")).toBeVisible();
    await dot("做个好哥哥").locator(".dot").click();
    await map.getByRole("textbox",{name:"关系名称"}).fill("牵动结局");
    await map.getByRole("button",{name:"保存",exact:true}).click();
    await dot("做个好哥哥").press("Enter");
    await expect(network.locator(".details")).toContainText("← 牵动结局");
    await expect(network.locator("path.lit").first()).toHaveAttribute("d", /Q/u);
    await page.screenshot({path:info.outputPath("relation-network.png")});
    await map.getByRole("radio",{name:"树形",exact:true}).click();
    await expect(card("做个好哥哥")).toHaveCount(1);
    const lineId = await card("做个好哥哥").getAttribute("data-tree-id");
    await expect(tree.locator(`[data-from="${firstId}"][data-to="${lineId}"]`).first()).toBeAttached();
    await expect(tree.locator(`[data-from="${sisterId}"][data-to="${lineId}"]`).first()).toBeAttached();
    await expect(tree.locator(".inspector")).toContainText("← 牵动结局");
    await card("星瑕").click();
    await expect(tree.locator(".inspector")).toContainText("→ 牵动结局");
    await page.screenshot({path:info.outputPath("joined-tree.png")});
    await page.setViewportSize({width:900,height:750});
    await map.getByRole("radio", {name:"点图",exact:true}).click();
    await expect(network.locator("svg.surface")).toBeVisible();
    const surfaceBox = (await network.locator("svg.surface").boundingBox())!;
    const detailsBox = (await network.locator(".details").boundingBox())!;
    expect(detailsBox.y).toBeGreaterThanOrEqual(surfaceBox.y + surfaceBox.height - 1);
    await map.getByRole("radio", {name:"树形",exact:true}).click();
    await page.setViewportSize({width:390,height:844});
    await expect.poll(() => tree.locator(".viewport").evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const enlarge = map.getByRole("button", {name: "放大比例", exact: true});
    await expect(enlarge).toBeVisible();
    const mobileCard = await card("星瑕").boundingBox();
    await enlarge.click();
    expect((await card("星瑕").boundingBox())!.width).toBeCloseTo(mobileCard!.width * 1.25, 0);
    await map.getByRole("radio", {name: "点图", exact: true}).click();
    await expect(enlarge).toBeVisible();
    const mobileDot = dot("星瑕").locator(".dot");
    const dotWidth = (await mobileDot.boundingBox())!.width;
    await enlarge.click();
    await expect.poll(async () => (await mobileDot.boundingBox())!.width).toBeCloseTo(dotWidth * 1.3, 0);
    await network.getByRole("button", {name:"缩小比例", exact:true}).click();
    await expect.poll(async () => (await mobileDot.boundingBox())!.width).toBeCloseTo(dotWidth, 0);
    const full = map.getByRole("button", {name: "全屏", exact: true});
    await expect(full).toBeInViewport();
    await full.click();
    await expect.poll(() => map.evaluate(el => document.fullscreenElement === el)).toBe(true);
    await expect.poll(() => network.locator("svg.surface").evaluate(el => el.getBoundingClientRect().height / innerHeight)).toBeGreaterThan(0.55);
    await map.getByRole("button", {name: "退出全屏"}).press("Escape");
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await map.getByRole("radio", {name: "树形", exact: true}).click();
    await map.getByRole("button",{name:"移除对照「做个好哥哥」"}).click();
    await expect(map.getByRole("button",{name:/移除对照/})).toHaveCount(2);
    await page.setViewportSize({width:1440,height:900});
    await openMap(page, "map-b");
    await page.getByRole("radio",{name:"关系树",exact:true}).click();
    await map.getByRole("radio",{name:"点图",exact:true}).click();
    await dot("做个好哥哥").press("Enter");
    await expect(network.locator(".details")).not.toContainText("牵动结局");
});

test("卷章与剧情线可展开并回到正文／变更，文件变化刷新，坏清单失败，窄屏与两本书互不串用", async ({page}, info) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openMap(page, "map-a");
    const map = page.locator('[data-plot-page="map"]');
    const filter = map.getByRole("textbox", {name: "筛选章节或分组…"});
    await filter.fill("未编排");
    await expect(map.locator('[data-map-node="file:00098-未编排验收.md"]')).toBeVisible();
    await filter.fill("第 2 章");
    await expect(map.locator('[data-map-node="2"]')).toBeVisible();
    await map.getByRole("button", {name: "全部收起"}).click();
    await expect(map.locator('[data-map-node="2"]')).toHaveCount(0);
    await map.getByRole("button", {name: "全部展开"}).click();
    await expect(map.locator('[data-map-node="2"]')).toBeVisible();
    await filter.fill("");
    await map.getByRole("button", {name: "map-a 第一卷", exact: true}).click();
    await map.getByRole("button", {name: "卷中卷", exact: true}).click();
    await expect(map.locator('[data-map-node="2"]')).toBeVisible();
    await page.screenshot({path: info.outputPath("map-desktop.png")});
    await map.locator('[data-map-node="1"]').getByRole("button", {name: /^第 1 章/u}).click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toContainText("哥哥真难当");
    await page.locator("[data-plot-sidebar]").getByRole("button", {name: "内容导图", exact: true}).click();
    await map.getByRole("button", {name: "未编排", exact: true}).click();
    await map.getByRole("button", {name: "第 98 章 未编排验收", exact: true}).click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toContainText("map-a 的合成验收正文");
    await page.locator("[data-plot-sidebar]").getByRole("button", {name: "内容导图", exact: true}).click();
    await map.getByRole("radio", {name: "剧情线", exact: true}).click();
    await map.getByRole("button", {name: "做个好哥哥", exact: true}).click();
    const line = map.locator("[data-map-line]", {has: page.getByRole("button", {name: "做个好哥哥", exact: true})});
    await expect(line.locator("[data-map-node]").first()).toBeVisible();
    await line.getByRole("button", {name: /^展开第/u}).first().click();
    const event = line.locator('[data-map-kind="written"], [data-map-kind="plan"]').first().getByRole("button");
    const eventText = await event.innerText();
    await page.screenshot({path: info.outputPath("map-plot-lines.png")});
    await event.click();
    await expect(page.locator("[data-change-page] h1")).toHaveText(eventText);
    await page.locator("[data-plot-sidebar]").getByRole("button", {name: "内容导图", exact: true}).click();
    await map.getByRole("radio", {name: "卷章", exact: true}).click();
    const binder = join(root, "map-a", "manuscripts.binder", "binder.xml");
    const original = snapshots.get(binder)!;
    try {
        await writeFile(binder, '<broken/>');
        await expect(map.getByRole("alert")).toContainText("卷章目录读不出来");
        await expect(map.locator("[data-map-canvas]")).toHaveCount(0);
    } finally {
        await writeFile(binder, original);
    }
    await expect(map.getByRole("button", {name: "map-a 第一卷", exact: true})).toBeVisible();
    await page.setViewportSize({width: 390, height: 844});
    await expect(map.getByRole("radio", {name: "剧情线", exact: true})).toBeVisible();
    await map.getByRole("button", {name: "map-a 第一卷", exact: true}).focus();
    await page.keyboard.press("Enter");
    await map.getByRole("button", {name: "卷中卷", exact: true}).click();
    await expect(map.locator('[data-map-node="2"]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path: info.outputPath("map-phone.png")});
    await map.locator('[data-map-node="1"]').getByRole("button", {name: /^第 1 章/u}).click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toContainText("哥哥真难当");
    await page.setViewportSize({width: 1440, height: 900});
    await openMap(page, "map-b");
    await expect(map.getByRole("button", {name: "map-b 第一卷", exact: true})).toBeVisible();
    await expect(map).not.toContainText("map-a 第一卷");
    await map.getByRole("button", {name: "未编排", exact: true}).click();
    await map.getByRole("button", {name: "第 98 章 未编排验收", exact: true}).click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toContainText("map-b 的合成验收正文");
    expect(errors).toEqual([]);
});
