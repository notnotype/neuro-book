/**
 * `nbook.files` 三端入口（docs/specs/workspace/resources.md 验收 1、7 的列出部分，folder-kinds.md，files.md 的“读取与
 * 保存”）：服务端、项目实例与浏览器窗口都是真实的内核实例，经进程内链路连到服务端路由，帧走 JSON 编解码；文件是真实
 * 临时目录里的文件（场景见 `testing/scene.ts`）。
 *
 * 权限用例要求以普通用户运行（root 不受文件权限约束）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, readdir, readFile, realpath, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";


import {BATCH_DELAY_MS} from "./backend/changes";
import {encodedTextBytes, projectFilesContract, TEXT_BUDGET_BYTES, userFilesContract} from "./shared/contracts";
import type {Listing, WatchMessage} from "./shared/contracts";
import {extraWindow, files, filesScene, hash, mountedSchemePlugin, remote} from "./testing/scene";
import type {Layout, Scene} from "./testing/scene";

let tmp = "";
let counter = 0;
const scenes: Scene[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-files", "files-plugin");
});

afterEach(async () => {
    const results = [];
    for (const created of scenes.splice(0)) {
        results.push(...(await created.world.close()));
        await rm(created.root, {recursive: true, force: true});
    }
    for (const result of results) expect(result).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function scene(layout: {readonly project?: Layout; readonly user?: Layout} = {}): Promise<Scene> {
    counter += 1;
    const created = await filesScene(join(tmp, `world-${String(counter)}`), layout);
    scenes.push(created);
    return created;
}

function names(listing: {readonly ok: boolean; readonly value?: Listing}): string[] {
    expect(listing).toMatchObject({ok: true});
    return (listing.value as Listing).entries.map((entry) => entry.name);
}

describe("找文件（workspace/resources.md 的“找文件”）", () => {
    it("按名字找，开头命中排前，路径也算；不进隐藏目录；没有命中时为空；超过 limit 标不完整", async () => {
        const {window} = await scene({project: {".nbook/第三章内部.md": "x", "大纲.md": "x", "正文/第三章.md": "x", "人物/写第三章的人.md": "x"}});
        const client = remote(window).use(projectFilesContract);
        const found = await client.find({query: "第三章"});
        if (!found.ok) throw new Error(found.code);
        // 开头命中的排在只是包含的前面；隐藏目录不进。
        expect(found.value.items.map((item) => item.path)).toEqual(["正文/第三章.md", "人物/写第三章的人.md"]);
        const byPath = await client.find({query: "人物/"});
        expect(byPath).toMatchObject({ok: true, value: {items: [{path: "人物/写第三章的人.md"}]}});
        expect(await client.find({query: "没有这个"})).toMatchObject({ok: true, value: {items: [], truncated: false}});
        const cut = await client.find({query: "", limit: 2});
        expect(cut).toMatchObject({ok: true, value: {truncated: true}});
        expect(cut.ok && cut.value.items).toHaveLength(2);
    });

    it("extensions：只找这些扩展名的文件（不分大小写），先过滤再截断：章节文件再多也不会把图片挤出 limit；不传时照旧", async () => {
        const chapters = Object.fromEntries(Array.from({length: 30}, (_, index) => [`正文/林雪的第${String(index)}章.md`, "x"]));
        const {window} = await scene({project: {...chapters, "资料/林雪.png": "x", "资料/林雪.JPG": "x", "资料/林雪.txt": "x", "资料/无扩展名": "x", "资料/png": "x"}});
        const client = remote(window).use(projectFilesContract);
        const images = await client.find({query: "林", limit: 5, extensions: ["png", "jpg"]});
        if (!images.ok) throw new Error(images.code);
        expect(images.value.items.map((item) => item.path).sort()).toEqual(["资料/林雪.JPG", "资料/林雪.png"]);
        expect(images.value.truncated).toBe(false);
        const plain = await client.find({query: "林", limit: 5});
        // 不过滤时同档按路径排，30 个章节在图片前面，图片被挤出前 5 个。
        expect(plain).toMatchObject({ok: true, value: {truncated: true}});
        expect(plain.ok && plain.value.items.some((item) => item.path.endsWith(".png"))).toBe(false);
        expect(await client.find({query: "林", extensions: ["svg"]})).toMatchObject({ok: true, value: {items: []}});
        // 没有点的名字没有扩展名：名叫 `png` 的文件不是 png 图片。
        const bare = await client.find({query: "png", extensions: ["png"]});
        expect(bare.ok && bare.value.items.map((item) => item.path)).toEqual(["资料/林雪.png"]);
        // 不合规的扩展名（带点、大写、空）在合同里被拒。
        for (const bad of [[".png"], ["PNG"], [""], Array.from({length: 17}, () => "png")]) expect(await client.find({query: "林", extensions: bad})).toMatchObject({ok: false});
    });

    it("内容文件夹里的章节带标题，按标题也找得到", async () => {
        const {window} = await scene({project: {
            "正文.content/content.xml": '<content><item name="a.md" title="雨夜"/></content>',
            "正文.content/a.md": "x",
        }});
        const found = await remote(window).use(projectFilesContract).find({query: "雨夜"});
        if (!found.ok) throw new Error(found.code);
        expect(found.value.items.map((item) => [item.path, item.title])).toEqual([["正文.content/a.md", "雨夜"]]);
    });
});

describe("Spec workspace.resources 读与列出：三种调用方经同一份合同", () => {
    it("窗口经 filesKey 列出、读取并按基线保存两个根；过期基线为冲突、带当前基线，磁盘不被覆盖", async () => {
        const {project, user, window} = await scene({project: {"chapter.md": "第一章", ".nbook/project.json": "{}"}, user: {"notes.md": "笔记"}});
        const client = files(window);

        expect(names(await client.list("project://"))).toEqual(["chapter.md"]);
        const read = await client.read("project://chapter.md");
        expect(read).toEqual({ok: true, value: {text: "第一章", baseline: {hash: hash("第一章")}, modifiedAt: expect.any(Number)}});
        const baseline = read.ok ? read.value.baseline : {hash: ""};
        expect(await client.write("project://chapter.md", "第一章（改）", baseline)).toEqual({ok: true, value: {baseline: {hash: hash("第一章（改）")}, identity: {before: expect.any(String), after: expect.any(String)}}});
        expect(await readFile(join(project, "chapter.md"), "utf8")).toBe("第一章（改）");
        expect(await client.write("project://chapter.md", "旧基线", baseline)).toEqual({ok: false, code: "conflict", detail: expect.any(String), current: {hash: hash("第一章（改）")}});
        expect(await readFile(join(project, "chapter.md"), "utf8")).toBe("第一章（改）");

        const notes = await client.read("user://notes.md");
        expect(notes).toMatchObject({ok: true, value: {text: "笔记"}});
        expect(await client.write("user://notes.md", "笔记二", {hash: hash("笔记")})).toMatchObject({ok: true});
        expect(await readFile(join(user, "notes.md"), "utf8")).toBe("笔记二");
    });

    it("项目实例与服务端里的插件直接用合同读写（调用方种类 project、server 都被接受）", async () => {
        const {project, user, inProject, hub} = await scene({project: {"a.md": "A"}, user: {"u.md": "U"}});
        expect(await remote(inProject).use(projectFilesContract).write({path: "a.md", text: "A2", baseline: {hash: hash("A")}})).toMatchObject({ok: true});
        expect(await readFile(join(project, "a.md"), "utf8")).toBe("A2");
        expect(await remote(inProject).use(userFilesContract).read({path: "u.md"})).toMatchObject({ok: true, value: {text: "U"}});
        expect(await remote(hub).use(userFilesContract).write({path: "u.md", text: "U2", baseline: {hash: hash("U")}})).toMatchObject({ok: true});
        expect(await readFile(join(user, "u.md"), "utf8")).toBe("U2");
    });

    it("失败可区分：地址不合法、没有这个方案、不存在、控制目录、读目录、列文件；只保存已有文件", async () => {
        const {project, window} = await scene({project: {"a.md": "A", ".nbook/project.json": "{}"}});
        const client = files(window);
        expect(await client.read("project://../x.md")).toMatchObject({ok: false, code: "invalid-address"});
        expect(await client.read("docs://guide.md")).toMatchObject({ok: false, code: "unknown-scheme"});
        expect(await client.read("project://missing.md")).toMatchObject({ok: false, code: "not-found"});
        expect(await client.read("project://.nbook/project.json")).toMatchObject({ok: false, code: "protected-path"});
        expect(await client.read("project://")).toMatchObject({ok: false, code: "not-a-file"});
        expect(await client.list("project://a.md")).toMatchObject({ok: false, code: "not-a-directory"});
        expect(await client.write("project://new.md", "N", {hash: hash("")})).toMatchObject({ok: false, code: "not-found"});
        expect(await readFile(join(project, "a.md"), "utf8")).toBe("A");
    });

    it("realPath 给服务端机器上的绝对路径：两个根与根本身；最后一段是链接时不跟随；控制目录与不存在的可区分", async () => {
        const {project, user, window} = await scene({project: {"正文/第一章.md": "", ".nbook/project.json": "{}"}, user: {"notes.md": ""}});
        await symlink(join(project, "正文"), join(project, "link"));
        const client = files(window);
        const real = await realpath(project);
        expect(await client.realPath("project://正文/第一章.md")).toEqual({ok: true, value: join(real, "正文", "第一章.md")});
        expect(await client.realPath("project://")).toEqual({ok: true, value: real});
        expect(await client.realPath("project://link")).toEqual({ok: true, value: join(real, "link")});
        expect(await client.realPath("user://notes.md")).toEqual({ok: true, value: join(await realpath(user), "notes.md")});
        expect(await client.realPath("project://.nbook/project.json")).toMatchObject({ok: false, code: "protected-path"});
        expect(await client.realPath("project://none.md")).toMatchObject({ok: false, code: "not-found"});
    });

    it("未绑定项目的窗口访问 project:// 得到路由层的失败，不是空目录；订阅建立失败以一次 ended 结束", async () => {
        const created = await scene();
        const free = await extraWindow(created, "free", {bound: false});
        const listed = await files(free).list("project://");
        expect(listed.ok).toBe(false);
        expect(await files(free).list("user://")).toMatchObject({ok: true});

        const messages: WatchMessage[] = [];
        files(free).watch({kind: "local", scheme: "project"}, (message) => messages.push(message));
        await waitUntil("订阅建立失败的 ended", () => messages.length > 0);
        expect(messages).toEqual([{kind: "ended", reason: expect.any(String)}]);
        // 之后用户资产根的订阅照常可用：失败的那条不影响别的方案。
        const user: WatchMessage[] = [];
        files(free).watch({kind: "local", scheme: "user"}, (message) => user.push(message));
        await waitUntil("user:// 的订阅就绪", () => user.some((message) => message.kind === "ready"));
        expect(messages).toHaveLength(1);
    });

    it("写请求发出后链路断开：结果未知，带上路由层的原因", async () => {
        const created = await scene({project: {"a.md": "A"}});
        const pending = files(created.window).write("project://a.md", "A2", {hash: hash("A")});
        created.windowLink.disconnect();
        // 没有原文时 detail 是空串，码与原因不拼进去。
        expect(await pending).toEqual({ok: false, code: "unknown-outcome", detail: "", cause: "disconnected"});
    });
});

describe("Spec workspace.folder-kinds 列出：三类文件夹", () => {
    const manifest = `<?xml version="1.0"?>
<content>
  <item name="lin-feng" title="林峰"/>
  <item name="chen-yao" title="陈瑶" icon="user">
    <item name="portrait.png" title="立绘"/>
  </item>
  <item name="ghost" title="已删除"/>
</content>`;

    it("普通文件夹：目录在前，中文自然排序（“第 N 章”里的中文数字按数值），相等按码元；只看后缀分类", async () => {
        const {window} = await scene({project: {
            "chapter-10.md": "", "chapter-2.md": "", "a.md": "", "A.md": "", "第10章.md": "", "第2章.md": "", "第三章.md": "", "第十二章.md": "", "第12章.md": "",
            "第二卷/x.md": "", "第一卷/x.md": "", "zz/x.md": "", "lorebook.content/x.md": "", "manuscripts.binder/00001-a.md": "",
        }});
        const listed = await files(window).list("project://");
        // zh-CN 的排序把汉字排在拉丁字母前；“第12章”与“第十二章”比较键相同，按码元 1 在十之前。
        expect(names(listed)).toEqual([
            "第一卷", "第二卷", "lorebook.content", "manuscripts.binder", "zz",
            "第2章.md", "第三章.md", "第10章.md", "第12章.md", "第十二章.md", "A.md", "a.md", "chapter-2.md", "chapter-10.md",
        ]);
        expect(listed.ok && listed.value.folder).toBe("plain");
        expect(listed.ok && listed.value.entries.slice(1, 4).map((entry) => entry.folder)).toEqual(["plain", "content", "binder"]);
    });

    it("内容文件夹：清单顺序与展示名，未列入项排在末尾，缺失条目标出；子目录带有无正文与是不是叶子；清单文件标出", async () => {
        const {window} = await scene({project: {
            "lorebook.content/content.xml": manifest,
            "lorebook.content/chen-yao/index.md": "陈瑶正文",
            "lorebook.content/chen-yao/portrait.png": "png",
            "lorebook.content/chen-yao/notes.md": "",
            "lorebook.content/lin-feng/portrait.png": "png",
            "lorebook.content/zeta/index.md": "",
            "lorebook.content/a.md": "",
        }});
        const listed = await files(window).list("project://lorebook.content");
        expect(listed).toMatchObject({ok: true, value: {folder: "content", contentRoot: "lorebook.content", manifest: {status: "ok"}}});
        expect(listed.ok && listed.value.entries).toEqual([
            {name: "lin-feng", kind: "directory", folder: "plain", body: false, title: "林峰", listed: true},
            {name: "chen-yao", kind: "directory", folder: "plain", body: true, title: "陈瑶", icon: "user", listed: true},
            {name: "ghost", kind: "missing", title: "已删除", listed: true},
            {name: "zeta", kind: "directory", folder: "plain", body: true, leaf: true, listed: false},
            {name: "a.md", kind: "file", listed: false},
            {name: "content.xml", kind: "file", role: "manifest", listed: false},
        ]);

        const node = await files(window).list("project://lorebook.content/chen-yao");
        expect(node).toMatchObject({ok: true, value: {folder: "plain", contentRoot: "lorebook.content"}});
        expect(node.ok && node.value.entries).toEqual([
            {name: "portrait.png", kind: "file", title: "立绘", listed: true},
            {name: "index.md", kind: "file", role: "body", listed: false},
            {name: "notes.md", kind: "file", listed: false},
        ]);
        // 清单里没有的深层目录：整层都是未列入项。
        expect(await files(window).list("project://lorebook.content/zeta")).toMatchObject({ok: true, value: {entries: [{name: "index.md", role: "body", listed: false}]}});
    });

    it("清单不合法、缺失或读不出：按普通文件夹排序并报告状态，列出本身成功", async () => {
        const cases: ReadonlyArray<readonly [string, string | null, string]> = [
            ["broken.content", "<content><item name=\"b\"></content>", "invalid"],
            ["dup.content", "<content><item name=\"b\"/><item name=\"b\"/></content>", "invalid"],
            ["nested.content", "<content><item name=\"a/b\"/></content>", "invalid"],
            ["other.content", "<content><group/></content>", "invalid"],
            // 解析器自己抛错（实体展开超过上限）：同样按不合法报告。
            ["entity.content", `<!DOCTYPE content [<!ENTITY a "${"x".repeat(20_000)}">]><content><item name="&a;"/></content>`, "invalid"],
            ["empty.content", null, "absent"],
        ];
        const layout: Record<string, string> = {};
        for (const [folder, text] of cases) {
            layout[`${folder}/b.md`] = "";
            layout[`${folder}/a.md`] = "";
            if (text !== null) layout[`${folder}/content.xml`] = text;
        }
        const {project, window} = await scene({project: {...layout, "dir.content/a.md": "", "dir.content/b.md": "", "dir.content/content.xml/x": "", "closed.content/a.md": "", "closed.content/b.md": "", "closed.content/content.xml": "<content/>"}});
        await chmod(join(project, "closed.content", "content.xml"), 0o000);
        const all: ReadonlyArray<readonly [string, string | null, string]> = [...cases, ["dir.content", null, "unreadable"], ["closed.content", null, "unreadable"]];
        for (const [folder, , status] of all) {
            const listed = await files(window).list(`project://${folder}`);
            expect(`${folder}：${listed.ok ? String(listed.value.manifest?.status) : listed.code}`).toBe(`${folder}：${status}`);
            expect(names(listed).filter((name) => name !== "content.xml")).toEqual(["a.md", "b.md"]);
        }
    });

    it("不可读的正文不妨碍列出；读它为 permission-denied", async () => {
        const {project, window} = await scene({project: {"open.md": "O", "closed.md": "C"}});
        await chmod(join(project, "closed.md"), 0o000);
        try {
            expect(names(await files(window).list("project://"))).toEqual(["closed.md", "open.md"]);
            expect(await files(window).read("project://closed.md")).toMatchObject({ok: false, code: "permission-denied"});
        } finally {
            await chmod(join(project, "closed.md"), 0o644);
        }
    });
});

describe("Spec workspace.files 读取与保存：文本与上限", () => {
    it("保存回执带替换前后的目录项身份：前者等于保存前 identify 的令牌、后者等于保存后的；冻结旧令牌的移动被拒、换成新令牌后成功；最后一段是链接时没有这一对，经祖先目录的链接保存照样有", async () => {
        const {project, window} = await scene({project: {"a.md": "A", "dir/.keep": ""}});
        const client = files(window);
        const token = async (address: string): Promise<string> => {
            const identified = await client.identify([address]);
            if (!identified.ok) throw new Error(identified.detail);
            return (identified.value.items[0] as {token: string}).token;
        };
        const frozen = await token("project://a.md");
        const saved = await client.write("project://a.md", "A2", {hash: hash("A")});
        if (!saved.ok) throw new Error(saved.detail);
        expect(saved.value.identity).toEqual({before: frozen, after: await token("project://a.md")});
        expect(saved.value.identity?.after).not.toBe(frozen);

        const stale = await client.move([{source: "project://a.md", target: "project://dir/a.md", expected: frozen}]).result;
        expect(stale).toMatchObject({ok: true, value: {items: [{status: "failed", code: "source-changed"}]}});
        const moved = await client.move([{source: "project://a.md", target: "project://dir/a.md", expected: saved.value.identity?.after as string}]).result;
        expect(moved).toMatchObject({ok: true, value: {items: [{status: "done"}]}});
        expect(await readFile(join(project, "dir", "a.md"), "utf8")).toBe("A2");

        await symlink(join(project, "dir", "a.md"), join(project, "link.md"));
        const viaLink = await client.write("project://link.md", "A3", {hash: hash("A2")});
        expect(viaLink).toEqual({ok: true, value: {baseline: {hash: hash("A3")}}});

        // 祖先目录是链接：目录项仍是那个普通文件，保存替换了它，身份照样推进。
        await symlink(join(project, "dir"), join(project, "alias"));
        const beforeAlias = await token("project://alias/a.md");
        const viaAncestor = await client.write("project://alias/a.md", "A4", {hash: hash("A3")});
        if (!viaAncestor.ok) throw new Error(viaAncestor.detail);
        expect(viaAncestor.value.identity).toEqual({before: beforeAlias, after: await token("project://alias/a.md")});
    });

    it("BOM 与 CRLF 原样往返：读到的文本带 BOM，原样保存后字节不变", async () => {
        const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a]);
        const {project, window} = await scene({project: {"bom.md": bytes}});
        const read = await files(window).read("project://bom.md");
        expect(read).toEqual({ok: true, value: {text: "﻿a\r\n", baseline: {hash: hash(bytes)}, modifiedAt: expect.any(Number)}});
        expect(await files(window).write("project://bom.md", "﻿a\r\n", {hash: hash(bytes)})).toMatchObject({ok: true, value: {baseline: {hash: hash(bytes)}}});
        expect(new Uint8Array(await readFile(join(project, "bom.md")))).toEqual(bytes);
    });

    it("含 NUL 或非法 UTF-8 为 not-text", async () => {
        const {window} = await scene({project: {"nul.md": new Uint8Array([0x61, 0x00, 0x62]), "latin.md": new Uint8Array([0x61, 0xe9, 0x62])}});
        expect(await files(window).read("project://nul.md")).toMatchObject({ok: false, code: "not-text"});
        expect(await files(window).read("project://latin.md")).toMatchObject({ok: false, code: "not-text"});
    });

    it("正文上限按 JSON 编码后的字节：恰在上限内可读可存；换行多的文件不到上限字节也会超；超出时客户端与提供者都拒绝", async () => {
        // JSON 编码多出两个引号。
        const fits = "x".repeat(TEXT_BUDGET_BYTES - 2);
        const escaped = "\n".repeat(Math.ceil(TEXT_BUDGET_BYTES / 2));
        expect([encodedTextBytes(fits), encodedTextBytes(escaped) > TEXT_BUDGET_BYTES]).toEqual([TEXT_BUDGET_BYTES, true]);
        const {project, window, inProject} = await scene({project: {"fits.md": fits, "escaped.md": escaped, "small.md": "s"}});
        const read = await files(window).read("project://fits.md");
        expect(read).toMatchObject({ok: true});
        expect(await files(window).write("project://fits.md", `${fits.slice(1)}y`, {hash: hash(fits)})).toMatchObject({ok: true});
        expect(await files(window).read("project://escaped.md")).toMatchObject({ok: false, code: "too-large"});

        expect(await files(window).write("project://small.md", `${fits}x`, {hash: hash("s")})).toMatchObject({ok: false, code: "too-large"});
        expect(await remote(inProject).use(projectFilesContract).write({path: "small.md", text: `${fits}x`, baseline: {hash: hash("s")}})).toMatchObject({ok: false, code: "too-large"});
        expect(await readFile(join(project, "small.md"), "utf8")).toBe("s");
    });
});

describe("浏览器门面访问挂载方案（workspace/resources.md 的“浏览器访问已注册的方案”）", () => {
    async function mountedScene(): Promise<{readonly scene: Scene; readonly container: string}> {
        counter += 1;
        const root = join(tmp, `world-${String(counter)}`);
        const container = join(root, "sessions");
        await mkdir(join(container, "s1", "home"), {recursive: true});
        await mkdir(join(container, "s2", "home"), {recursive: true});
        await writeFile(join(container, "s1", "home", "a.md"), "甲");
        const created = await filesScene(root, {user: {"s1/home/a.md": "用户资产里的同名文件"}}, {serverPlugins: [mountedSchemePlugin("nbook.test-sessions", "sessions", container)]});
        scenes.push(created);
        return {scene: created, container};
    }

    it("读写、列出、新建、改名、移动、复制、删除都落在挂载方案的目录里，不碰同名的 user:// 路径；一批跨方案的被拒", async () => {
        const {scene: {window, user}, container} = await mountedScene();
        const f = files(window);
        const schemes = await f.schemes();
        expect(schemes.ok && schemes.value.map((scheme) => scheme.name)).toContain("sessions");
        expect(await f.listRoot("sessions")).toMatchObject({ok: true, value: {kind: "virtual"}});
        expect(await f.list("sessions://")).toMatchObject({ok: false, code: "unsupported"});
        expect(names(await f.list("sessions://s1/home") as {ok: boolean; value?: Listing})).toEqual(["a.md"]);
        const read = await f.read("sessions://s1/home/a.md");
        if (!read.ok) throw new Error(read.code);
        expect(read.value.text).toBe("甲");
        expect(await f.write("sessions://s1/home/a.md", "乙", read.value.baseline)).toMatchObject({ok: true});
        expect(await readFile(join(container, "s1", "home", "a.md"), "utf8")).toBe("乙");
        expect(await readFile(join(user, "s1", "home", "a.md"), "utf8")).toBe("用户资产里的同名文件");

        expect(await f.create("sessions://s1/home/b.md", "file")).toMatchObject({ok: true});
        expect(await f.rename("sessions://s1/home/b.md", "c.md")).toMatchObject({ok: true});
        expect((await f.move([{source: "sessions://s1/home/c.md", target: "sessions://s1/home/d.md"}]).result)).toMatchObject({ok: true});
        expect((await f.copy([{source: "sessions://s1/home/d.md", target: "sessions://s1/home/e.md"}]).result)).toMatchObject({ok: true});
        expect((await f.delete([{address: "sessions://s1/home/d.md"}]).result)).toMatchObject({ok: true});
        expect((await readdir(join(container, "s1", "home"))).sort()).toEqual(["a.md", "e.md"]);
        expect((await readdir(join(user, "s1", "home"))).sort()).toEqual(["a.md"]);
        const real = await f.realPath("sessions://s1/home/e.md");
        expect(real).toEqual({ok: true, value: join(await realpath(container), "s1", "home", "e.md")});

        expect((await f.move([{source: "sessions://s1/home/e.md", target: "user://e.md"}]).result)).toMatchObject({ok: false, code: "invalid-address"});
        expect((await f.move([{source: "sessions://s1/home/e.md", target: "sessions://s2/home/e.md"}]).result)).toMatchObject({ok: false, code: "outside-root"});
    });

    it("按名字找：挂载方案从挂载点里的目录找、本地方案从根找，结果带完整地址；本地方案的子目录与挂载方案的虚拟根不能当起点", async () => {
        const {scene: {window}} = await mountedScene();
        const f = files(window);
        expect(await f.find("sessions://s1/home", "a")).toEqual({ok: true, value: {truncated: false, items: [{address: "sessions://s1/home/a.md", name: "a.md"}]}});
        expect(await f.find("user://", "a")).toMatchObject({ok: true, value: {items: [{address: "user://s1/home/a.md", name: "a.md"}]}});
        expect(await f.find("user://s1", "a")).toMatchObject({ok: false, code: "unsupported"});
        expect(await f.find("sessions://", "a")).toMatchObject({ok: false, code: "unsupported"});
    });

    it("订阅按挂载点：一个挂载点里的外部改动只推给它的订阅方", async () => {
        const {scene: {window, world}, container} = await mountedScene();
        const f = files(window);
        const s1: WatchMessage[] = [];
        const s2: WatchMessage[] = [];
        const stop1 = f.watch({kind: "mounted", scheme: "sessions", mount: "s1"}, (message) => s1.push(message));
        const stop2 = f.watch({kind: "mounted", scheme: "sessions", mount: "s2"}, (message) => s2.push(message));
        await waitUntil("两个订阅就绪", () => s1.some((m) => m.kind === "ready") && s2.some((m) => m.kind === "ready"));
        const paths = (messages: readonly WatchMessage[]): string[] => messages.flatMap((message) => (message.kind === "batch" ? message.events.map((event) => event.path) : []));
        await writeFile(join(container, "s1", "home", "x.md"), "x");
        // 变化按合并窗口成批推，场地的时钟是手动的：等的同时推时钟。
        const settled = (description: string, check: () => boolean) => waitUntil(description, () => {
            world.clock.advance(BATCH_DELAY_MS);
            return check();
        }, {timeoutMs: 10_000});
        await settled("s1 收到改动", () => paths(s1).includes("s1/home/x.md"));
        // 屏障：再在 s2 里写一个，等它到；此时 s2 不该有 s1 的事件。
        await writeFile(join(container, "s2", "home", "y.md"), "y");
        await settled("s2 收到改动", () => paths(s2).includes("s2/home/y.md"));
        expect(paths(s2)).not.toContain("s1/home/x.md");
        expect(paths(s1)).not.toContain("s2/home/y.md");
        stop1();
        stop2();
    });
});
