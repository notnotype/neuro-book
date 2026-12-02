/**
 * 找常驻文件、额度与两个槽的内容（docs/specs/bots/memory.md 输出 5、6、7、9，验收 3、4 里快照的部分）：`bots://` 按真实声明注册在真实的
 * `nbook.files` 上，bot 目录、链接与坏文件都在真实临时目录里；`collect` 以不代表会话的服务端插件身份经文件服务读，同 `nbook.bots`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {chmod, mkdir, rm, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {SCHEMES_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {SettingsWorld} from "nbook/plugins/settings/testing/world";

import {collect, HEAD_BYTES, LABELS_LIMIT, limitNotice, MemoryUnavailable, render, RESIDENT_LIMIT, SCAN_LIMIT, TAIL_LIMIT} from "./memory";
import type {Collected} from "./memory";
import {botsScheme} from "./scheme";

let tmp = "";
let counter = 0;
const worlds: SettingsWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-bots", "memory");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Diagnostic {
    readonly code: string;
    readonly data?: Readonly<Record<string, unknown>>;
}

interface Scene {
    readonly root: string;
    readonly container: string;
    readonly files: WorkspaceFiles;
    readonly diagnostics: Diagnostic[];
    run(bot: string, mode?: "snapshot" | "sizes"): Promise<Collected>;
}

/** 内容按 `<bot id>/<路径>` 写进容器；值是字符串或字节。记录里的 bot 由 `bots` 给（缺省 `lyra`）。 */
async function scene(layout: Readonly<Record<string, string | Uint8Array>>, bots: readonly string[] = ["lyra"]): Promise<Scene> {
    counter += 1;
    const root = join(tmp, `w${String(counter)}`);
    const container = join(root, "bots");
    await mkdir(container, {recursive: true});
    for (const [path, content] of Object.entries(layout)) {
        await mkdir(dirname(join(container, path)), {recursive: true});
        await writeFile(join(container, path), content);
    }
    const holder = {files: null as WorkspaceFiles | null};
    const world = await settingsWorld(root, [
        definitionAt("server", filesDescriptor, filesBackendPlugin),
        {id: "nbook.test-bots", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: workspaceFilesKey}],
            contributions: [{capability: SCHEMES_POINT, id: "bots", declaration: {}}],
            activate: (context) => {
                holder.files = context.services.require(workspaceFilesKey);
                return {contributions: {[SCHEMES_POINT]: {bots: botsScheme({
                    container,
                    bots: () => bots.map((id) => ({id, name: id})),
                    has: (id) => bots.includes(id),
                    onRecordsChanged: () => () => undefined,
                })}}};
            },
        })]} satisfies PluginDefinition,
    ]);
    worlds.push(world);
    if (holder.files === null) throw new Error("测试插件没有激活");
    const files = holder.files;
    const diagnostics: Diagnostic[] = [];
    return {
        root,
        container,
        files,
        diagnostics,
        run: (bot, mode = "snapshot") => collect(files, `bots://${bot}`, new AbortController().signal, (code, _message, data) => diagnostics.push({code, ...(data === undefined ? {} : {data})}), mode),
    };
}

/** 带 frontmatter 的记忆文件；`front` 缺省是常驻。 */
const fm = (body: string, front = "alwaysLoad: true"): string => `---\n${front}\n---\n${body}`;
const sources = (collected: Collected): string[] => collected.files.map((item) => item.source);
const codes = (diagnostics: readonly Diagnostic[]): string[] => diagnostics.map((item) => `${item.code}:${String(item.data?.address ?? "")}:${String(item.data?.code ?? "")}`);

describe("找常驻文件（输出 6）与两个槽的内容（输出 5）", () => {
    test("按 memory/ 下的路径以码元顺序；跳过 . 开头的；.md 不分大小写；alwaysLoad 只认布尔真值；BOM 与 CRLF 都认；人设在 persona 槽，记忆不带 frontmatter", async () => {
        const s = await scene({
            "lyra/persona.md": "我是星璃。\n",
            "lyra/memory/INDEX.md": fm("索引正文"),
            "lyra/memory/a.md": fm("甲"),
            "lyra/memory/b/2.MD": fm("乙在子目录"),
            "lyra/memory/crlf.md": "﻿---\r\nalwaysLoad: true\r\n---\r\nCRLF 正文",
            "lyra/memory/.hidden.md": fm("藏起来的"),
            "lyra/memory/.dir/x.md": fm("点目录里的"),
            "lyra/memory/01-origin.md": "# 没有 frontmatter",
            "lyra/memory/str.md": fm("字符串的 true", "alwaysLoad: \"true\""),
            "lyra/memory/yes.md": fm("yes", "alwaysLoad: yes"),
            "lyra/memory/off.md": fm("不常驻", "title: 普通"),
            "lyra/memory/note.txt": fm("不是 md"),
        });
        const collected = await s.run("lyra");
        expect(sources(collected)).toEqual(["bot://memory/INDEX.md", "bot://memory/a.md", "bot://memory/b/2.MD", "bot://memory/crlf.md"]);
        expect(s.diagnostics).toEqual([]);
        const slots = render(collected);
        expect(slots.persona).toBe("<persona source=\"bot://persona.md\">\n我是星璃。\n\n</persona>");
        expect(slots.memory).toContain("bot://memory/");
        expect(slots.memory).toContain("32 KiB");
        expect(slots.memory).toContain("<memory source=\"bot://memory/INDEX.md\">\n索引正文\n</memory>\n\n<memory source=\"bot://memory/a.md\">\n甲\n</memory>");
        expect(slots.memory).toContain("<memory source=\"bot://memory/crlf.md\">\nCRLF 正文\n</memory>");
        expect(slots.memory).not.toContain("alwaysLoad: true\n");
        for (const absent of ["藏起来的", "点目录里的", "没有 frontmatter", "字符串的 true", "不常驻", "不是 md"]) expect(slots.memory).not.toContain(absent);
        expect(slots.memory).not.toContain("超出");
    });

    test("没有人设、没有 memory/ 时 persona 槽没有内容，memory 槽只有说明", async () => {
        const s = await scene({"lyra/avatar.webp": "图"});
        const slots = render(await s.run("lyra"));
        expect(slots.persona).toBeNull();
        expect(slots.memory).toContain("bot://persona.md");
        expect(slots.memory).not.toContain("<memory source");
    });

    test(`看过 ${String(SCAN_LIMIT)} 个目录项就停：写 bots.memory-scan-truncated（带 bot id），已经找到的照用`, async () => {
        const layout: Record<string, string> = {};
        for (let index = 0; index <= SCAN_LIMIT; index += 1) layout[`lyra/memory/f${String(index).padStart(4, "0")}.md`] = fm("x");
        const s = await scene(layout);
        const collected = await s.run("lyra", "sizes");
        expect(collected.files).toHaveLength(SCAN_LIMIT);
        expect(sources(collected)).not.toContain(`bot://memory/f${String(SCAN_LIMIT)}.md`);
        expect(s.diagnostics).toEqual([{code: "memory-scan-truncated", data: {bot: "lyra"}}]);
    });
});

describe("额度（输出 7、8）", () => {
    test("验收 3：常驻部分 40 KiB：人设在额度最前、完整；跨过 32 KiB 的那一份只放开头且截在完整字符上，之后的不放，末行按地址列出；写入时的提示与快照算的合计相同", async () => {
        const crossing = `x${"字".repeat(5461)}`; // 16 KiB：开头 1 个字节，之后每个字 3 字节，32 KiB 的边界落在字的中间
        const s = await scene({
            "lyra/persona.md": "p".repeat(4 * 1024),
            "lyra/memory/a.md": fm("a".repeat(16 * 1024)),
            "lyra/memory/b.md": fm(crossing),
            "lyra/memory/c.md": fm("c".repeat(4 * 1024)),
        });
        const collected = await s.run("lyra");
        expect(collected.total).toBe(40 * 1024);
        expect(collected.persona).toMatchObject({placed: "full", text: "p".repeat(4 * 1024)});
        expect(collected.files.map((item) => [item.source, item.placed])).toEqual([["bot://memory/a.md", "full"], ["bot://memory/b.md", "partial"], ["bot://memory/c.md", "none"]]);
        // 留给 b 的是 32 − 4 − 16 = 12 KiB：1 + 3 × 4095 = 12286 字节，再多一个字就跨过边界。
        expect(collected.files[1]?.text).toBe(`x${"字".repeat(4095)}`);
        const memory = render(collected).memory;
        expect(memory).toContain("只放了开头：bot://memory/b.md；没放进来：bot://memory/c.md。");
        expect(memory).not.toContain("c".repeat(10));

        const sizes = await s.run("lyra", "sizes");
        expect(sizes.total).toBe(collected.total);
        const notice = limitNotice(sizes) ?? "";
        expect(notice).toContain("40.0 KiB");
        expect(notice).toContain("只放了开头：bot://memory/b.md；没放进来：bot://memory/c.md。");
    });

    test("人设只放了开头时末行同样列出它；记忆挤不掉人设", async () => {
        const s = await scene({
            "lyra/persona.md": "p".repeat(RESIDENT_LIMIT + 10),
            "lyra/memory/a.md": fm("a"),
        });
        const collected = await s.run("lyra");
        expect(collected.persona).toMatchObject({placed: "partial"});
        expect(collected.persona?.text).toHaveLength(RESIDENT_LIMIT);
        expect(render(collected).memory).toContain("只放了开头：bot://persona.md；没放进来：bot://memory/a.md。");
    });

    test("验收 3：990 个正文只有一个字、地址很长的常驻文件：放进来的标签合计不超过 8 KiB，末行地址不超过 2 KiB 并写“另有 N 份”", async () => {
        const layout: Record<string, string> = {};
        const name = (index: number) => `${"很长的记忆文件名".repeat(4)}-${String(index).padStart(3, "0")}.md`;
        for (let index = 0; index < 990; index += 1) layout[`lyra/memory/${name(index)}`] = fm("字");
        const s = await scene(layout);
        const collected = await s.run("lyra");
        const placed = collected.files.filter((item) => item.placed === "full");
        expect(placed.length).toBeGreaterThan(0);
        expect(placed.length).toBeLessThan(990);
        const label = (source: string) => new TextEncoder().encode(`<memory source="${source}">\n\n</memory>`).length;
        expect(placed.reduce((sum, item) => sum + label(item.source), 0)).toBeLessThanOrEqual(LABELS_LIMIT);
        // 放不下标签的那一份起都不放：放进来的是排在最前的那些。
        expect(placed.map((item) => item.source)).toEqual(sources(collected).slice(0, placed.length));
        const memory = render(collected).memory;
        const tail = memory.slice(memory.lastIndexOf("没放进来："));
        const listed = tail.match(/bot:\/\/memory\/[^、；。]+/gu) ?? [];
        expect(listed.length).toBeGreaterThan(0);
        expect(listed.reduce((sum, address) => sum + new TextEncoder().encode(address).length, 0)).toBeLessThanOrEqual(TAIL_LIMIT);
        expect(tail).toContain(`另有 ${String(990 - placed.length - listed.length)} 份`);

        // 正文合计 990 字节、没超过 32 KiB：只是标签先到额度。末行与写入提示都写这个原因，不写“超出 32 KiB”，也不建议改短。
        expect(collected.total).toBeLessThan(RESIDENT_LIMIT);
        expect(memory).toContain("常驻文件太多，标签合计超出 8 KiB 的额度");
        expect(memory).not.toContain("超出 32 KiB");
        const notice = limitNotice(await s.run("lyra", "sizes")) ?? "";
        expect(notice).toContain("（没超过 32 KiB），但常驻文件太多，标签合计超出 8 KiB 的额度");
        expect(notice).toEndWith("把不必常驻的文件的 alwaysLoad 去掉。]");
        expect(notice).not.toContain("改短");
    });

    test("输出 5、7：地址里的 &、\"、< 照内核 <Tag> 的规则转义，按 XML 属性读回是原地址；8 KiB 标签额度按转义后的字节算", async () => {
        // 每个 & 转义后多 4 个字节：按原地址算额度时放进来的约是按转义后算的两倍，槽里的标签会超出 8 KiB。
        const name = (index: number) => `${"&".repeat(24)}"<-${String(index).padStart(3, "0")}.md`;
        const layout: Record<string, string> = {"lyra/persona.md": "人设"};
        for (let index = 0; index < 300; index += 1) layout[`lyra/memory/${name(index)}`] = fm("字");
        const s = await scene(layout);
        const collected = await s.run("lyra");
        const slots = render(collected);
        const unescape = (value: string) => value.replaceAll("&lt;", "<").replaceAll("&quot;", "\"").replaceAll("&amp;", "&");
        expect(slots.persona).toStartWith("<persona source=\"bot://persona.md\">\n");
        const labels = [...slots.memory.matchAll(/<memory source="([^"]*)">\n/gu)];
        expect(labels.length).toBeGreaterThan(0);
        expect(labels.length).toBeLessThan(300);
        expect(labels.map((match) => unescape(match[1]!))).toEqual(collected.files.filter((item) => item.placed === "full").map((item) => item.source));
        expect(labels.map((match) => unescape(match[1]!))).toEqual(Array.from({length: labels.length}, (_, index) => `bot://memory/${name(index)}`));
        const encoder = new TextEncoder();
        expect(labels.reduce((sum, match) => sum + encoder.encode(`${match[0]}\n</memory>`).length, 0)).toBeLessThanOrEqual(LABELS_LIMIT);
    });

    test("为空：正文只有空白、整个文件在开头 8 KiB 之内的不放、不占额度；伸到 8 KiB 之外的空白按不空算；写入提示的合计同快照", async () => {
        const s = await scene({
            "lyra/persona.md": " \n\t\n",
            "lyra/memory/blank.md": fm("   \n\n  "),
            "lyra/memory/long-blank.md": fm(" ".repeat(HEAD_BYTES + 100)),
            "lyra/memory/z.md": fm("正文"),
        });
        const collected = await s.run("lyra");
        expect(collected.persona).toBeNull();
        expect(sources(collected)).toEqual(["bot://memory/long-blank.md", "bot://memory/z.md"]);
        expect(collected.total).toBe(HEAD_BYTES + 100 + new TextEncoder().encode("正文").length);
        expect((await s.run("lyra", "sizes")).total).toBe(collected.total);
        expect(render(collected).persona).toBeNull();
    });
});

describe("frontmatter 与读不到（输出 9）", () => {
    test("开头 8 KiB 恰好截在一行 ---x 的 --- 之后：没到末尾时只看最后一个换行之前，按读不懂算；结束行在文件末尾（没有换行）照认；结束行之后的正文伸出 8 KiB 照常", async () => {
        const head = "---\nalwaysLoad: true\n";
        // 全是 ASCII：字符数就是字节数。`edge` 之后的 `---x` 一行里，开头 8 KiB 恰好截在 `---` 之后。
        const edge = `${head}# ${"x".repeat(HEAD_BYTES - 3 - head.length - 3)}\n`;
        expect(new TextEncoder().encode(edge).length).toBe(HEAD_BYTES - 3);
        const s = await scene({
            "lyra/memory/edge.md": `${edge}---x\n---\n边缘的正文`,
            "lyra/memory/eof.md": "---\nalwaysLoad: true\n---",
            "lyra/memory/long.md": fm(`长${"l".repeat(HEAD_BYTES * 2)}`),
        });
        const collected = await s.run("lyra");
        expect(sources(collected)).toEqual(["bot://memory/long.md"]);
        expect(collected.files[0]?.size).toBe(new TextEncoder().encode(`长${"l".repeat(HEAD_BYTES * 2)}`).length);
        expect(codes(s.diagnostics)).toEqual(["memory-frontmatter-invalid:bots://lyra/memory/edge.md:"]);
    });

    test.skipIf(process.getuid?.() === 0)("输出 9：memory/ 下某个子目录列不出来：跳过它、写 bots.memory-unreadable（带码），其余常驻文件照常找到", async () => {
        const s = await scene({
            "lyra/memory/a.md": fm("甲"),
            "lyra/memory/sub/inner.md": fm("子目录里的"),
            "lyra/memory/z.md": fm("丙"),
        });
        const sub = join(s.container, "lyra", "memory", "sub");
        await chmod(sub, 0o000);
        try {
            const collected = await s.run("lyra");
            expect(sources(collected)).toEqual(["bot://memory/a.md", "bot://memory/z.md"]);
            expect(render(collected).memory).not.toContain("子目录里的");
            expect(s.diagnostics).toHaveLength(1);
            expect(s.diagnostics[0]).toMatchObject({code: "memory-unreadable", data: {bot: "lyra", address: "bots://lyra/memory/sub"}});
            expect(typeof s.diagnostics[0]?.data?.code).toBe("string");
        } finally {
            await chmod(sub, 0o755);
        }
    });

    test("输出 9：frontmatter 区域不是合法的 UTF-8：按读不懂算，写 bots.memory-frontmatter-invalid、不进快照；文件在 sizes 里同样不算常驻", async () => {
        const bad = new Uint8Array([...new TextEncoder().encode("---\nalwaysLoad: true\ntitle: "), 0xff, 0xfe, ...new TextEncoder().encode("\n---\n正文")]);
        const s = await scene({"lyra/memory/bad.md": bad, "lyra/memory/good.md": fm("好")});
        const collected = await s.run("lyra");
        expect(sources(collected)).toEqual(["bot://memory/good.md"]);
        expect(codes(s.diagnostics)).toEqual(["memory-frontmatter-invalid:bots://lyra/memory/bad.md:"]);
        expect(s.diagnostics[0]?.data?.bot).toBe("lyra");
        s.diagnostics.length = 0;
        expect(sources(await s.run("lyra", "sizes"))).toEqual(["bot://memory/good.md"]);
        expect(codes(s.diagnostics)).toEqual(["memory-frontmatter-invalid:bots://lyra/memory/bad.md:"]);
    });

    test("验收 4：链接：指到 bot 目录外的不进快照、不写诊断；指回 bot 目录根的不进去；同一个真实文件只算第一次；悬空的与 frontmatter 不是映射的写诊断", async () => {
        const s = await scene({
            "lyra/persona.md": "人设",
            "lyra/memory/INDEX.md": fm("索引"),
            "lyra/memory/bad.md": fm("坏", "- a\n- b"),
        });
        const outside = join(s.root, "outside.md");
        await writeFile(outside, fm("外面的秘密"));
        const memory = join(s.container, "lyra", "memory");
        await symlink(outside, join(memory, "leak.md"));
        await symlink("..", join(memory, "up"));
        await symlink("INDEX.md", join(memory, "alias.md"));
        await symlink("gone.md", join(memory, "dangling.md"));
        const collected = await s.run("lyra");
        expect(sources(collected)).toEqual(["bot://memory/INDEX.md"]);
        const slots = render(collected);
        expect(slots.memory).not.toContain("外面的秘密");
        expect(slots.memory.split("索引").length - 1).toBe(1);
        expect(codes(s.diagnostics).sort()).toEqual(["memory-frontmatter-invalid:bots://lyra/memory/bad.md:", "memory-unreadable:bots://lyra/memory/dangling.md:not-found"]);
    });

    test("经链接找到的常驻文件写链接的地址；链接排在前面时只算链接那一次", async () => {
        const s = await scene({"lyra/memory/z-real.md": fm("真身")});
        await symlink("z-real.md", join(s.container, "lyra", "memory", "a-link.md"));
        const collected = await s.run("lyra");
        expect(sources(collected)).toEqual(["bot://memory/a-link.md"]);
        expect(collected.files[0]?.text).toBe("真身");
    });

    test("验收 4：memory 本身是指向 bot 目录里另一个目录的链接：不找，写 bots.memory-unreadable（not-a-directory）", async () => {
        const s = await scene({"mira/persona.md": "米拉", "mira/notes/INDEX.md": fm("经链接的常驻")}, ["mira"]);
        await symlink("notes", join(s.container, "mira", "memory"));
        const collected = await s.run("mira");
        expect(collected.files).toEqual([]);
        expect(render(collected).memory).not.toContain("经链接的常驻");
        expect(codes(s.diagnostics)).toEqual(["memory-unreadable:bots://mira/memory:not-a-directory"]);
    });

    test("验收 4：memory 是指到 bot 目录外的目录的链接（列 bot 目录时看不到它）：同样没有常驻文件、写 bots.memory-unreadable（not-a-directory）；真的不在时不写诊断", async () => {
        const s = await scene({"mira/persona.md": "米拉", "lyra/persona.md": "星璃"}, ["mira", "lyra"]);
        const outside = join(s.root, "outside-memory");
        await mkdir(outside, {recursive: true});
        await writeFile(join(outside, "INDEX.md"), fm("外面的常驻"));
        await symlink(outside, join(s.container, "mira", "memory"));
        const collected = await s.run("mira");
        expect(collected.files).toEqual([]);
        expect(render(collected).memory).not.toContain("外面的常驻");
        expect(codes(s.diagnostics)).toEqual(["memory-unreadable:bots://mira/memory:not-a-directory"]);

        s.diagnostics.length = 0;
        expect((await s.run("lyra")).files).toEqual([]);
        expect(s.diagnostics).toEqual([]);
    });

    test("正文不是合法的 UTF-8：取快照时跳过、写 memory-unreadable（not-text），不占额度；只看大小的写入提示照算它", async () => {
        const bad = new Uint8Array([...new TextEncoder().encode(fm("")), 0xff, 0xfe, 0x41]);
        const s = await scene({"lyra/memory/bad.md": bad, "lyra/memory/good.md": fm("好")});
        const collected = await s.run("lyra");
        expect(sources(collected)).toEqual(["bot://memory/good.md"]);
        expect(codes(s.diagnostics)).toEqual(["memory-unreadable:bots://lyra/memory/bad.md:not-text"]);
        expect(sources(await s.run("lyra", "sizes"))).toEqual(["bot://memory/bad.md", "bot://memory/good.md"]);
    });

    test("bot 记录在、目录不在，人设不是文件，或人设是指到挂载点外的链接（列 bot 目录时看不到它）：这一次不取（抛出）；人设不在不算失败", async () => {
        const s = await scene({"mira/persona.md/x": "人设成了目录", "lyra/memory/a.md": fm("甲"), "nova/memory/a.md": fm("乙")}, ["lyra", "mira", "nova", "gone"]);
        const outside = join(s.root, "outside-persona.md");
        await writeFile(outside, "外面的人设");
        await symlink(outside, join(s.container, "nova", "persona.md"));
        await expect(s.run("gone")).rejects.toBeInstanceOf(MemoryUnavailable);
        await expect(s.run("gone")).rejects.toMatchObject({code: "not-found"});
        await expect(s.run("mira")).rejects.toBeInstanceOf(MemoryUnavailable);
        await expect(s.run("nova")).rejects.toMatchObject({code: "outside-root"});
        const lyra = await s.run("lyra");
        expect(lyra.persona).toBeNull();
        expect(sources(lyra)).toEqual(["bot://memory/a.md"]);
    });
});
