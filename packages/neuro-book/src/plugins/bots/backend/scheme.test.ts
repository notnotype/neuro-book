/**
 * 挂载方案 `bots://` 的声明接上真实的 `nbook.files`（docs/specs/bots/memory.md 输出 1、2，验收 1 与 4 里方案的部分）：测试插件按真实声明注册
 * `bots`，bot 记录是测试给的表；按三类调用方调用：代表会话的（取文件服务的插件 id 是 `nbook.agent`，才能注明会话）、不代表会话的服务端
 * 插件、浏览器（经远程合同）。文件与链接都在真实临时目录里。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {lstat, mkdir, readdir, readFile, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {ROOT_BATCH_MS} from "nbook/plugins/files/backend/mounted";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {schemesFilesContract, SCHEMES_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {RootsMessage, WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {probe, probePlugin, remote} from "nbook/plugins/files/testing/scene";
import {filesBrowserPlugin} from "nbook/plugins/files/web/plugin";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {SettingsWorld} from "nbook/plugins/settings/testing/world";

import {botsScheme} from "./scheme";

let tmp = "";
let counter = 0;
const worlds: SettingsWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-bots", "scheme");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Bot {
    readonly id: string;
    readonly name: string;
}

interface Scene {
    readonly world: SettingsWorld;
    readonly container: string;
    /** 取文件服务的插件 id 是 `nbook.agent`：带 `asSession` 是代表会话，不带是不代表会话的服务端插件。 */
    readonly server: WorkspaceFiles;
    readonly browser: ReturnType<typeof useSchemes>;
    /** 此刻的 bot 记录；改了之后调 `changed()`，同 `BotService` 的 `onRecordsChanged`。 */
    readonly records: Bot[];
    changed(): void;
}

const useSchemes = (link: ReturnType<typeof remote>) => link.use(schemesFilesContract);

/** 一个 bot 目录：人设、头像、创建凭据与 `memory/INDEX.md`。 */
async function botDirectory(container: string, id: string): Promise<string> {
    const directory = join(container, id);
    await mkdir(join(directory, "memory"), {recursive: true});
    await writeFile(join(directory, "persona.md"), `${id} 的人设`);
    await writeFile(join(directory, "avatar.webp"), "图");
    await writeFile(join(directory, ".created.json"), "{}");
    await writeFile(join(directory, "memory", "INDEX.md"), "索引");
    return directory;
}

async function scene(): Promise<Scene> {
    counter += 1;
    const root = join(tmp, `w${String(counter)}`);
    const container = join(root, "bots");
    await mkdir(container, {recursive: true});
    await botDirectory(container, "lyra");
    await botDirectory(container, "mira");
    // 目录在、记录里没有：不是挂载点。
    await botDirectory(container, "ghost");
    const records: Bot[] = [{id: "lyra", name: "星璃"}, {id: "mira", name: "米拉"}];
    const listeners = new Set<() => void>();
    const holder = {files: null as WorkspaceFiles | null};
    const window = probe();
    const world = await settingsWorld(root, [
        definitionAt("server", filesDescriptor, filesBackendPlugin),
        {id: "nbook.test-bots", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            contributions: [{capability: SCHEMES_POINT, id: "bots", declaration: {}}],
            activate: () => ({contributions: {[SCHEMES_POINT]: {bots: botsScheme({
                container,
                bots: () => records,
                has: (id) => records.some((bot) => bot.id === id),
                // 聊天记录里只有 lyra 的 c1 在用。
                sideChat: (id, session) => id === "lyra" && session === "bot-lyra.c1",
                onRecordsChanged: (listener) => {
                    listeners.add(listener);
                    return () => listeners.delete(listener);
                },
            })}}}),
        })]},
        {id: "nbook.agent", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: workspaceFilesKey}], activate: (context) => {
            holder.files = context.services.require(workspaceFilesKey);
            return {};
        }})]} satisfies PluginDefinition,
    ]);
    worlds.push(world);
    await world.window("w1", [definitionAt("browser", filesDescriptor, filesBrowserPlugin), probePlugin("x.page", "browser", window)], {bound: false});
    if (holder.files === null) throw new Error("测试插件没有激活");
    return {world, container, server: holder.files, browser: useSchemes(remote(window)), records, changed: () => {
        for (const listener of listeners) listener();
    }};
}

/** 名字与能写的两项相近、但不是那两项：按名字照字面比时都是 `permission-denied`（前缀比对会放行它们）。 */
const NEAR_MISSES = ["memory.md", "memory-old/a.md", "memoryx/a.md", "persona.md.bak", "persona.mdx"];

const asSession = (session: string) => ({as: {agent: {session, profile: "nbook.bots.companion"}}});
const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false);
const text = async (files: WorkspaceFiles, address: string, session?: string): Promise<string> => {
    const read = await files.read(address, session === undefined ? {} : asSession(session));
    return read.ok ? new TextDecoder().decode(read.value.bytes) : `失败：${read.code}`;
};
/** 写入的失败码，成功为 `ok`。 */
const writeCode = async (files: WorkspaceFiles, address: string, session?: string): Promise<string> => {
    const written = await files.write(address, "新的", {expect: "any", createParents: true, ...(session === undefined ? {} : asSession(session))});
    return written.ok ? "ok" : written.code;
};

describe("方案 bots://（memory.md 输出 1）", () => {
    test("根列出 bot 记录里的 bot（条目名是 id、标题是名字）与说明；记录变了推根的 changed；只有记录里的 bot 有挂载点，目录不在时不替它建", async () => {
        const s = await scene();
        const listed = await s.server.list("bots://");
        if (!listed.ok || !("description" in listed.value)) throw new Error(JSON.stringify(listed));
        expect(listed.value.entries).toEqual([{name: "lyra", title: "星璃", address: "bots://lyra"}, {name: "mira", title: "米拉", address: "bots://mira"}]);
        for (const word of ["persona.md", "memory/", "bot://"]) expect(listed.value.description).toContain(word);
        const schemes = await s.browser.schemes({});
        expect(schemes.ok && schemes.value.find((scheme) => scheme.name === "bots")).toMatchObject({group: "agent", order: 4, readOnly: false, focus: null});

        // 目录在、记录里没有的不是挂载点。
        expect(await s.server.read("bots://ghost/persona.md")).toMatchObject({ok: false, code: "not-found"});

        const messages: RootsMessage[] = [];
        const subscribed = await s.browser.events.roots.subscribe({scheme: "bots"}, (message) => messages.push(message));
        if (!subscribed.ok) throw new Error(subscribed.code);
        await waitUntil("bots:// 的根订阅就绪", () => messages.some((message) => message.kind === "ready"));
        // 记录里有、目录不在的 bot：有挂载点，读得 not-found，写与取真实路径都不替它建目录。
        s.records.push({id: "nova", name: "诺瓦"});
        s.changed();
        await waitUntil("记录变了，根推 changed", () => {
            s.world.clock.advance(ROOT_BATCH_MS);
            return messages.some((message) => message.kind === "changed");
        });
        const relisted = await s.browser.list({scheme: "bots", path: ""});
        expect(relisted.ok && relisted.value.entries.map((entry) => entry.name)).toEqual(["lyra", "mira", "nova"]);
        expect(await s.server.read("bots://nova/persona.md")).toMatchObject({ok: false, code: "not-found"});
        expect(await s.server.readPath("bots://nova")).toMatchObject({ok: false, code: "not-found"});
        expect(await writeCode(s.server, "bots://nova/memory/a.md", "bot-nova")).not.toBe("ok");
        expect(await exists(join(s.container, "nova"))).toBe(false);
        subscribed.value.release();
    });
});

describe("谁能写（memory.md 输出 2）", () => {
    test("这个 bot 的主对话（会话 id bot-lyra）：读任何位置；写 persona.md 与 memory/ 下；头像、根下新建的名字、别的写法的两项都是 permission-denied", async () => {
        const s = await scene();
        const main = "bot-lyra";
        expect(await text(s.server, "bots://lyra/persona.md", main)).toBe("lyra 的人设");
        expect(await text(s.server, "bots://mira/memory/INDEX.md", main)).toBe("索引");
        const listed = await s.server.list("bots://lyra", asSession(main));
        expect(listed.ok && listed.value.entries.map((entry) => entry.name).sort()).toEqual(["avatar.webp", "memory", "persona.md"]);

        expect(await writeCode(s.server, "bots://lyra/persona.md", main)).toBe("ok");
        expect(await writeCode(s.server, "bots://lyra/memory/note.md", main)).toBe("ok");
        expect(await writeCode(s.server, "bots://lyra/memory/people/a.md", main)).toBe("ok");
        expect(await s.server.create("bots://lyra/memory/places", "directory", asSession(main))).toMatchObject({ok: true});
        expect(await readFile(join(s.container, "lyra", "memory", "people", "a.md"), "utf8")).toBe("新的");

        for (const path of ["avatar.webp", "avatar-user.png", "notes.md", "Persona.md", "MEMORY/a.md", ...NEAR_MISSES, "persona.md/x"]) {
            expect([path, await writeCode(s.server, `bots://lyra/${path}`, main)]).toEqual([path, path === "persona.md/x" ? expect.any(String) : "permission-denied"]);
        }
        expect(await readFile(join(s.container, "lyra", "avatar.webp"), "utf8")).toBe("图");
        expect((await readdir(join(s.container, "lyra"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        // 挂载点本身不能写。
        expect(await s.server.create("bots://lyra", "directory", asSession(main))).toMatchObject({ok: false});
    });

    test("这个 bot 在用的副聊天（聊天记录里有的）：同主对话，只写两项；写不了别的 bot 的", async () => {
        const s = await scene();
        expect(await writeCode(s.server, "bots://lyra/memory/a.md", "bot-lyra.c1")).toBe("ok");
        expect(await writeCode(s.server, "bots://lyra/persona.md", "bot-lyra.c1")).toBe("ok");
        expect(await writeCode(s.server, "bots://lyra/avatar.webp", "bot-lyra.c1")).toBe("permission-denied");
        expect(await writeCode(s.server, "bots://mira/memory/a.md", "bot-lyra.c1")).toBe("permission-denied");
    });

    test("别的 Agent 会话（子代理、fork 出的、别的 bot 的主对话、id 像副聊天但记录里没有的）：读得到，写这个 bot 的哪里都是 permission-denied；别的 bot 的主对话写它自己的目录照常", async () => {
        const s = await scene();
        for (const session of ["child-of-bot-lyra", "bot-mira", "lyra", "bot-lyra-2", "bot-lyra.c9", "bot-lyra.c1.c1"]) {
            expect(await text(s.server, "bots://lyra/persona.md", session)).toBe("lyra 的人设");
            expect([session, await writeCode(s.server, "bots://lyra/memory/a.md", session)]).toEqual([session, "permission-denied"]);
            expect([session, await writeCode(s.server, "bots://lyra/persona.md", session)]).toEqual([session, "permission-denied"]);
        }
        expect(await exists(join(s.container, "lyra", "memory", "a.md"))).toBe(false);
        expect(await writeCode(s.server, "bots://mira/memory/a.md", "bot-mira")).toBe("ok");
    });

    test("不代表会话的服务端插件与浏览器：同样只写 persona.md 与 memory/ 下；头像的删除、改名、覆盖与根下新建都是 permission-denied；memory/ 能删，挂载点删不掉", async () => {
        const s = await scene();
        // 服务端插件，不注明会话。
        expect(await writeCode(s.server, "bots://lyra/persona.md")).toBe("ok");
        expect(await writeCode(s.server, "bots://lyra/memory/x.md")).toBe("ok");
        expect(await writeCode(s.server, "bots://lyra/avatar.webp")).toBe("permission-denied");
        expect(await writeCode(s.server, "bots://lyra/new.md")).toBe("permission-denied");
        for (const path of ["Persona.md", "MEMORY/a.md", ...NEAR_MISSES]) expect([path, await writeCode(s.server, `bots://lyra/${path}`)]).toEqual([path, "permission-denied"]);

        // 浏览器。
        const files = s.browser;
        const persona = await files.read({scheme: "bots", path: "lyra/persona.md"});
        if (!persona.ok) throw new Error(persona.code);
        expect(await files.write({scheme: "bots", path: "lyra/persona.md", text: "用户改的", baseline: persona.value.baseline})).toMatchObject({ok: true});
        expect(await files.create({scheme: "bots", path: "lyra/memory/m.md", kind: "file"})).toMatchObject({ok: true});
        expect(await files.create({scheme: "bots", path: "lyra/notes.md", kind: "file"})).toMatchObject({ok: false, code: "permission-denied"});
        for (const path of ["Persona.md", "MEMORY/a.md", ...NEAR_MISSES]) {
            const created = await files.create({scheme: "bots", path: `lyra/${path}`, kind: "file"});
            expect([path, created.ok ? "ok" : created.code]).toEqual([path, "permission-denied"]);
        }
        expect(await files.delete({scheme: "bots", operation: "d1", items: [{path: "lyra/avatar.webp"}]})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await files.rename({scheme: "bots", path: "lyra/avatar.webp", name: "old.webp"})).toMatchObject({ok: false, code: "permission-denied"});
        // 改名成别的名字、移动到根下：新的位置不在能写的两项里。
        expect(await files.rename({scheme: "bots", path: "lyra/persona.md", name: "avatar-user.png"})).toMatchObject({ok: false, code: "permission-denied"});
        const moved = await files.move({scheme: "bots", operation: "m1", items: [{source: "lyra/memory/m.md", target: "lyra/avatar-user.png"}]});
        expect(moved).toMatchObject({ok: false, code: "permission-denied"});
        expect(await readFile(join(s.container, "lyra", "avatar.webp"), "utf8")).toBe("图");
        expect(await exists(join(s.container, "lyra", "avatar-user.png"))).toBe(false);
        expect(await exists(join(s.container, "lyra", "notes.md"))).toBe(false);
        expect((await readdir(join(s.container, "lyra"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);

        // memory/ 不受结构性保护，用户能删；挂载点本身删不掉。
        const removed = await files.delete({scheme: "bots", operation: "d2", items: [{path: "lyra/memory"}]});
        expect(removed.ok && removed.value.items).toEqual([expect.objectContaining({status: "done"})]);
        expect(await exists(join(s.container, "lyra", "memory"))).toBe(false);
        const mount = await files.delete({scheme: "bots", operation: "d3", items: [{path: "lyra"}]});
        expect(mount).toMatchObject({ok: false, code: "permission-denied"});
        expect(await exists(join(s.container, "lyra", "persona.md"))).toBe(true);
    });

    test(".created.json 与可能是它的别名的段：对所有调用方都是 protected-path，列出时不出现", async () => {
        const s = await scene();
        // 大写、小写两个方向都比（ſ 的大写是 S），Windows 上推不出指向谁的段（短名、结尾的点、含冒号）也算。
        const aliases = [".created.json", ".CREATED.JSON", ".created.jſon", "CREATE~1.JSO", ".created.json.", ".created.json:x"];
        for (const name of aliases) {
            for (const session of ["bot-lyra", "bot-mira", undefined]) {
                const read = await s.server.read(`bots://lyra/${name}`, session === undefined ? {} : asSession(session));
                expect([name, session, read.ok ? "ok" : read.code]).toEqual([name, session, "protected-path"]);
                expect([name, session, await writeCode(s.server, `bots://lyra/${name}`, session)]).toEqual([name, session, "protected-path"]);
            }
            const viaBrowser = await s.browser.read({scheme: "bots", path: `lyra/${name}`});
            expect([name, viaBrowser.ok ? "ok" : viaBrowser.code]).toEqual([name, "protected-path"]);
        }
        expect(await readFile(join(s.container, "lyra", ".created.json"), "utf8")).toBe("{}");
        const listed = await s.browser.list({scheme: "bots", path: "lyra"});
        expect(listed.ok && listed.value.entries.map((entry) => entry.name).sort()).toEqual(["avatar.webp", "memory", "persona.md"]);
    });
});

describe("拒绝写出原因（permissions.md 输出 30，验收 22）", () => {
    /** 失败结果里的说明文字；成功算失败用例。 */
    const detailOf = (result: {readonly ok: boolean; readonly detail?: unknown}): string => {
        if (result.ok) return "成功了";
        const {detail} = result;
        if (typeof detail === "string") return detail;
        // 经远程合同来的失败把说明包在 `{detail}` 里。
        return typeof detail === "object" && detail !== null && "detail" in detail && typeof detail.detail === "string" ? detail.detail : "";
    };

    test("头像、根下新建、挂载点本身、别的会话写：detail 在 permission-denied 后写出原因，四个判定位置（覆盖、批量、改名到新位置、经链接落到头像）都带", async () => {
        const s = await scene();
        const lyra = join(s.container, "lyra");
        await symlink(join(lyra, "avatar.webp"), join(lyra, "memory", "face.webp"));
        const own = "只有 bot lyra 自己的聊天能写它的目录，当前会话只能读";
        const shape = "bot 的目录里只能写 persona.md 与 memory/ 下的文件，头像在设置页“Bot”里改";

        // 单条写：覆盖头像（#run）。
        const overwrite = await s.server.write("bots://lyra/avatar.webp", "新", {expect: "any", ...asSession("bot-lyra")});
        expect(detailOf(overwrite)).toContain(`permission-denied（${shape}）`);
        // 别的会话写能写的位置：原因是调用方的身份，换成主对话就能写。
        const other = await s.server.write("bots://lyra/memory/a.md", "新", {expect: "any", ...asSession("bot-mira")});
        expect(detailOf(other)).toContain(`permission-denied（${own}）`);
        // 别的会话写头像：换成它的聊天也不能写，原因说头像在设置页改，不说“只有它自己的聊天能写”。
        const otherAvatar = await s.server.write("bots://lyra/avatar.webp", "新", {expect: "any", ...asSession("bot-mira")});
        expect(detailOf(otherAvatar)).toContain(`permission-denied（${shape}）`);
        expect(detailOf(otherAvatar)).not.toContain("自己的聊天");
        // 根下新建文件：只有 persona.md 与 memory/ 下能写（#run，新建）。
        const created = await s.server.write("bots://lyra/new.md", "新", {expect: "absent", ...asSession("bot-lyra")});
        expect(detailOf(created)).toContain(`permission-denied（${shape}）`);
        expect(await readdir(lyra)).not.toContain("new.md");
        // 挂载点本身：不能改动（批量删除，path 为空串）。
        const mount = await s.browser.delete({scheme: "bots", operation: "d2", items: [{path: "lyra"}]});
        expect(detailOf(mount)).toContain("permission-denied（挂载点本身不能改动）");
        expect(await readdir(lyra)).toContain("persona.md");
        // 批量：删头像（#runBatch）。
        const removed = await s.browser.delete({scheme: "bots", operation: "d1", items: [{path: "lyra/avatar.webp"}]});
        expect(detailOf(removed)).toContain(`permission-denied（${shape}）`);
        // 改名到不能写的名字（#authorizeAt，新位置）。
        const renamed = await s.browser.rename({scheme: "bots", path: "lyra/persona.md", name: "avatar-user.png"});
        expect(detailOf(renamed)).toContain(`permission-denied（${shape}）`);
        // 经链接写到头像：按真实落点判（#judgeReal），原因同样写出。
        const viaLink = await s.server.write("bots://lyra/memory/face.webp", "新", {expect: "any", ...asSession("bot-lyra")});
        expect(detailOf(viaLink)).toContain(`permission-denied（${shape}）`);
        expect(await readFile(join(lyra, "avatar.webp"), "utf8")).toBe("图");
    });

    test(".created.json 是 protected-path 并说明这是创建凭据；能写的位置不带原因", async () => {
        const s = await scene();
        const denied = await s.server.read("bots://lyra/.created.json", asSession("bot-lyra"));
        expect(denied.ok ? "成功了" : denied.detail).toContain("protected-path（");
        expect(denied.ok ? "" : denied.detail).toContain("创建凭据");
        // 写同样被拒、同样带这句原因（验收 22 的“读写创建凭据”），凭据文件原样不动。
        const written = await s.server.write("bots://lyra/.created.json", "{\"x\":1}", {expect: "any", ...asSession("bot-lyra")});
        expect(detailOf(written)).toContain("protected-path（");
        expect(detailOf(written)).toContain("创建凭据");
        expect(await readFile(join(s.container, "lyra", ".created.json"), "utf8")).toBe("{}");
        expect(await writeCode(s.server, "bots://lyra/persona.md", "bot-lyra")).toBe("ok");
    });
});

describe("经链接（memory.md 验收 4 的方案部分；workspace/resources.md 的“挂载方案”按真实落点判）", () => {
    test("memory/up 指回 bot 目录根：经它写头像位置被拒、根下没有新文件，读凭据是 protected-path；memory/ 下指到头像的链接写不进；指到目录外的链接读写都是 outside-root", async () => {
        const s = await scene();
        const lyra = join(s.container, "lyra");
        await symlink(lyra, join(lyra, "memory", "up"));
        await symlink(join(lyra, "avatar.webp"), join(lyra, "memory", "face.webp"));
        const outside = join(s.container, "..", "outside.md");
        await writeFile(outside, "目录外");
        await symlink(outside, join(lyra, "memory", "leak.md"));

        expect(await writeCode(s.server, "bots://lyra/memory/up/avatar-user.png", "bot-lyra")).toBe("permission-denied");
        expect(await writeCode(s.server, "bots://lyra/memory/up/notes.md", "bot-lyra")).toBe("permission-denied");
        expect((await readdir(lyra)).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        expect(await s.server.read("bots://lyra/memory/up/.created.json", asSession("bot-lyra"))).toMatchObject({ok: false, code: "protected-path"});
        // 经链接写到能写的位置照常（真实落点是 persona.md）。
        expect(await writeCode(s.server, "bots://lyra/memory/up/persona.md", "bot-lyra")).toBe("ok");

        expect(await writeCode(s.server, "bots://lyra/memory/face.webp", "bot-lyra")).toBe("permission-denied");
        expect(await writeCode(s.server, "bots://lyra/memory/face.webp")).toBe("permission-denied");
        expect(await readFile(join(lyra, "avatar.webp"), "utf8")).toBe("图");

        expect(await s.server.read("bots://lyra/memory/leak.md", asSession("bot-lyra"))).toMatchObject({ok: false, code: "outside-root"});
        expect(await writeCode(s.server, "bots://lyra/memory/leak.md", "bot-lyra")).toBe("outside-root");
        expect(await readFile(outside, "utf8")).toBe("目录外");
    });

    test("记忆页的保存（浏览器）：带基线覆盖、先建再写都落盘；基线过期是 conflict、磁盘不变；穿越、绝对路径、别的 bot 目录之外写不出去；链接逃逸被拒", async () => {
        const s = await scene();
        const lyra = join(s.container, "lyra");
        const files = s.browser;
        const at = (path: string) => ({scheme: "bots" as const, path});

        const first = await files.read(at("lyra/memory/INDEX.md"));
        if (!first.ok) throw new Error(first.code);
        expect(await files.write({...at("lyra/memory/INDEX.md"), text: "第一版", baseline: first.value.baseline})).toMatchObject({ok: true});
        expect(await readFile(join(lyra, "memory", "INDEX.md"), "utf8")).toBe("第一版");
        expect(await files.write({...at("lyra/memory/INDEX.md"), text: "拿旧基线写的", baseline: first.value.baseline})).toMatchObject({ok: false, code: "conflict"});
        expect(await readFile(join(lyra, "memory", "INDEX.md"), "utf8")).toBe("第一版");

        expect(await files.create({...at("lyra/memory/新的.md"), kind: "file"})).toMatchObject({ok: true});
        const created = await files.read(at("lyra/memory/新的.md"));
        if (!created.ok) throw new Error(created.code);
        expect(await files.write({...at("lyra/memory/新的.md"), text: "新的一篇", baseline: created.value.baseline})).toMatchObject({ok: true});
        expect(await readFile(join(lyra, "memory", "新的.md"), "utf8")).toBe("新的一篇");
        // 原子替换不留临时文件。
        expect((await readdir(join(lyra, "memory"))).sort()).toEqual(["INDEX.md", "新的.md"]);

        const outside = join(s.container, "..", "outside.md");
        await writeFile(outside, "目录外");
        for (const path of ["lyra/../../outside.md", "lyra/memory/../../../outside.md", "../outside.md", outside, "ghost/persona.md"]) {
            const written = await files.write({...at(path), text: "逃出去", baseline: created.value.baseline}).then((result) => result.ok, () => false);
            expect([path, written]).toEqual([path, false]);
        }
        expect(await readFile(join(s.container, "ghost", "persona.md"), "utf8")).toBe("ghost 的人设");

        await symlink(outside, join(lyra, "memory", "leak.md"));
        await symlink(join(lyra, "avatar.webp"), join(lyra, "memory", "face.md"));
        await symlink(join(s.container, ".."), join(lyra, "memory", "up"));
        expect(await files.write({...at("lyra/memory/leak.md"), text: "逃", baseline: created.value.baseline})).toMatchObject({ok: false, code: "outside-root"});
        expect(await files.write({...at("lyra/memory/up/outside.md"), text: "逃", baseline: created.value.baseline})).toMatchObject({ok: false, code: "outside-root"});
        expect(await files.write({...at("lyra/memory/face.md"), text: "逃", baseline: created.value.baseline})).toMatchObject({ok: false, code: "permission-denied"});
        expect(await readFile(outside, "utf8")).toBe("目录外");
        expect(await readFile(join(lyra, "avatar.webp"), "utf8")).toBe("图");
    });
});
