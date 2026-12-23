/**
 * 找常驻文件、额度与两个槽的内容（docs/specs/bots/memory.md 输出 5、6、7、9，验收 3、4 里快照的部分）：`bots://` 按真实声明注册在真实的
 * `nbook.files` 上，bot 目录、链接与坏文件都在真实临时目录里；`collect` 以不代表会话的服务端插件身份经文件服务读，同 `nbook.bots`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {chmod, mkdir, rm, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {createTestSession} from "@notnotype/nb-harness/kernel/testing";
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

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";

import {checkHealth, fingerprintOf, HEALTH_DEBOUNCE_MS, HEALTHY, HealthTracker, isRelevantChange, PersonaFingerprints} from "./health";
import {collect, HEAD_BYTES, LABELS_LIMIT, limitNotice, MemoryUnavailable, memoryExtension, render, RESIDENT_LIMIT, SCAN_LIMIT, TAIL_LIMIT} from "./memory";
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
                    sideChat: () => false,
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

describe("人设与记忆的状态（输出 11）", () => {
    const abort = new AbortController().signal;
    /** 会话取快照时的人设指纹：用磁盘当时的内容算，同 `nbook.bots.memory` 取快照。 */
    const snapshotOf = async (s: Scene, bot = "lyra"): Promise<string> => fingerprintOf(render(await s.run(bot)).persona);

    test("什么都没变：没有问题；改人设只报人设已变；改常驻记忆的内容、加不常驻的文件都不报", async () => {
        const s = await scene({"lyra/persona.md": "我是星璃。\n", "lyra/memory/INDEX.md": fm("索引")});
        const expected = await snapshotOf(s);
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual(HEALTHY);
        await writeFile(join(s.container, "lyra", "memory", "INDEX.md"), fm("索引改了，bot 自己写的"));
        await writeFile(join(s.container, "lyra", "memory", "note.md"), "# 不常驻\n");
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual(HEALTHY);
        await writeFile(join(s.container, "lyra", "persona.md"), "我是新的星璃。\n");
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual({personaChanged: true, memory: []});
        // 改回去就不再报：比的是内容，不是有没有写过。
        await writeFile(join(s.container, "lyra", "persona.md"), "我是星璃。\n");
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual(HEALTHY);
    });

    test("会话没有登记过指纹（没打开过）时不报人设已变；人设被删（回落岗位默认）是变了", async () => {
        const s = await scene({"lyra/persona.md": "我是星璃。\n"});
        const expected = await snapshotOf(s);
        await writeFile(join(s.container, "lyra", "persona.md"), "别的人设\n");
        expect(await checkHealth(s.files, "lyra", abort, undefined)).toEqual(HEALTHY);
        await rm(join(s.container, "lyra", "persona.md"));
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual({personaChanged: true, memory: []});
    });

    test("记忆的问题各自成立且可以同时有：读不了（人设成了目录、正文非 UTF-8）、frontmatter 写坏、常驻部分放不全（超上限、标签超额度、扫描被截断）；人设读不了时不知道变没变", async () => {
        const unreadable = await scene({"lyra/persona.md/x": "人设成了目录"});
        expect(await checkHealth(unreadable.files, "lyra", abort, "p:旧")).toEqual({personaChanged: false, memory: ["unreadable"]});

        const bad = await scene({"lyra/memory/bad.md": new Uint8Array([...new TextEncoder().encode(fm("")), 0xff, 0xfe, 0x41]), "lyra/memory/ok.md": fm("好")});
        expect(await checkHealth(bad.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["unreadable"]});

        const broken = await scene({"lyra/memory/broken.md": "---\nalwaysLoad: [\n---\n正文"});
        expect(await checkHealth(broken.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["frontmatter"]});

        const big = await scene({"lyra/memory/big.md": fm("甲".repeat(RESIDENT_LIMIT))});
        expect(await checkHealth(big.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["incomplete"]});

        // 标签超额度：正文很小、地址很长的常驻文件太多。
        const tags: Record<string, string> = {};
        for (let index = 0; index < 120; index += 1) tags[`lyra/memory/${String(index).padStart(3, "0")}-${"n".repeat(100)}.md`] = fm("x");
        const labels = await scene(tags);
        expect(await checkHealth(labels.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["incomplete"]});

        const many: Record<string, string> = {};
        for (let index = 0; index <= SCAN_LIMIT; index += 1) many[`lyra/memory/f${String(index).padStart(4, "0")}.md`] = "x";
        const scanned = await scene(many);
        expect(await checkHealth(scanned.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["incomplete"]});

        const several = await scene({"lyra/memory/broken.md": "---\nalwaysLoad: [\n---\n", "lyra/memory/bad.md": new Uint8Array([...new TextEncoder().encode(fm("")), 0xff]), "lyra/memory/big.md": fm("乙".repeat(RESIDENT_LIMIT))});
        expect(await checkHealth(several.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["unreadable", "frontmatter", "incomplete"]});
    });

    test("人设正文不是合法的 UTF-8（例如记事本存成 GBK）：按“读不了”报，不报人设已变（点“应用”只会丢掉人设）；改回正常后恢复；人设为空照旧算变了（回落岗位默认）", async () => {
        const s = await scene({"lyra/persona.md": "我是星璃。\n"});
        const expected = await snapshotOf(s);
        await writeFile(join(s.container, "lyra", "persona.md"), new Uint8Array([0xff, 0xfe, 0x41]));
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual({personaChanged: false, memory: ["unreadable"]});
        // 同一份坏字节的人设，会话没有登记过指纹时同样是读不了。
        expect(await checkHealth(s.files, "lyra", abort, undefined)).toEqual({personaChanged: false, memory: ["unreadable"]});
        await writeFile(join(s.container, "lyra", "persona.md"), "我是新的星璃。\n");
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual({personaChanged: true, memory: []});
        await writeFile(join(s.container, "lyra", "persona.md"), "  \n");
        expect(await checkHealth(s.files, "lyra", abort, expected)).toEqual({personaChanged: true, memory: []});
    });

    test("bot 目录不在：读不了；修好之后状态消失", async () => {
        const s = await scene({"lyra/persona.md": "我是星璃。\n"}, ["lyra", "gone"]);
        expect(await checkHealth(s.files, "gone", abort, "p:x")).toEqual({personaChanged: false, memory: ["unreadable"]});
        // 修好：目录回来、人设还是取快照时的那份。
        await mkdir(join(s.container, "gone"), {recursive: true});
        await writeFile(join(s.container, "gone", "persona.md"), "我是小岛。\n");
        const expected = await snapshotOf(s, "gone");
        expect(await checkHealth(s.files, "gone", abort, expected)).toEqual(HEALTHY);
    });

    describe("人设指纹的登记与清理（会话装上与摘下）", () => {
        /** 真内核里装上 `nbook.bots.memory`：`bot://` 解到真实的 bot 目录，取快照、装上、摘下都走扩展自己的路径。 */
        async function memorySession(s: Scene, fingerprints: PersonaFingerprints) {
            const extension = memoryExtension({files: s.files, report: () => undefined, fingerprints});
            return createTestSession({extensions: [extension], resources: () => ({read: async () => undefined, resolve: (uri) => (uri === "bot://" ? "bots://lyra" : uri)})});
        }

        test("取快照时登记、会话摘下时清掉；重启后装上的会话按日志里的快照补登记（磁盘上后来改的人设不算），不沿用摘下前的表", async () => {
            const s = await scene({"lyra/persona.md": "我是星璃。\n"});
            const fingerprints = new PersonaFingerprints();
            const session = await memorySession(s, fingerprints);
            const snapshotFingerprint = fingerprintOf(render(await s.run("lyra")).persona);
            expect(fingerprints.get(session.id)).toBe(snapshotFingerprint);

            await session.close();
            expect(fingerprints.get(session.id)).toBeUndefined();

            // 摘下期间人设被改：重新装上时登记的是日志里取快照那一刻的指纹，所以现读磁盘会报人设已变。
            await writeFile(join(s.container, "lyra", "persona.md"), "我是新的星璃。\n");
            await session.reopen();
            expect(fingerprints.get(session.id)).toBe(snapshotFingerprint);
            expect(await checkHealth(s.files, "lyra", abort, fingerprints.get(session.id))).toEqual({personaChanged: true, memory: []});
            await session.close();
            expect(fingerprints.get(session.id)).toBeUndefined();
        });

        test("指纹按现行的槽格式算：固定的人设正文与地址对应固定的槽文字与指纹（改了人设槽的渲染格式，已有会话的指纹就全对不上，这条先失败）", async () => {
            const s = await scene({"lyra/persona.md": "我是星璃。\n"});
            const slot = render(await s.run("lyra")).persona;
            expect(slot).toBe("<persona source=\"bot://persona.md\">\n我是星璃。\n\n</persona>");
            expect(fingerprintOf(slot)).toBe("p:9b3eb7cc59c5b635edb677d47fb1785697f0b4f0c8137208acff89e9d0b48def");
        });
    });

    describe("跟踪", () => {
        /** 门面的替身：只给订阅（日志帧与状态帧）；`emit` 把帧交给订阅者。 */
        function fakeAgent(): {readonly service: AgentService; emit(frame: unknown): void; subscribers(): number} {
            const listeners = new Set<(frame: unknown) => void>();
            return {
                service: {session: () => ({subscribe: (listener: (frame: unknown) => void) => {
                    listeners.add(listener);
                    return () => listeners.delete(listener);
                }})} as unknown as AgentService,
                emit: (frame) => listeners.forEach((listener) => listener(frame)),
                subscribers: () => listeners.size,
            };
        }
        const logFrame = (type: string) => ({type: "log", event: {type, seq: 1}});
        const statusFrame = (state: string) => ({type: "status", status: {state}, afterSeq: 1});

        /**
         * 数 `bots://lyra` 这个目录被读了几次（每次检查读它一次），并记同一时刻在读的最多几次。`hold` 为真时第一次检查停在这次读上，
         * 直到 `release()`：用来在检查在途时制造又一次触发。
         */
        function counting(files: WorkspaceFiles, hold = false): {readonly files: WorkspaceFiles; checks(): number; maxInflight(): number; release(): void; failWith(error: Error | null): void} {
            let checks = 0;
            let inflight = 0;
            let max = 0;
            let release = (): void => undefined;
            let failure: Error | null = null;
            const gate = hold ? new Promise<void>((resolve) => {
                release = resolve;
            }) : null;
            return {
                files: new Proxy(files, {get(target, key, receiver) {
                    if (key !== "readPath") return Reflect.get(target, key, receiver);
                    return async (address: string, options: never) => {
                        if (address !== "bots://lyra") return target.readPath(address, options);
                        checks += 1;
                        inflight += 1;
                        max = Math.max(max, inflight);
                        try {
                            if (checks === 1 && gate !== null) await gate;
                            // 文件服务读盘时出了意外的错（不是“读不了”的返回码，而是抛出）。
                            if (failure !== null) throw failure;
                            return await target.readPath(address, options);
                        } finally {
                            inflight -= 1;
                        }
                    };
                }}),
                checks: () => checks,
                maxInflight: () => max,
                release: () => release(),
                failWith: (error) => {
                    failure = error;
                },
            };
        }

        async function tracked(layout: Readonly<Record<string, string>>, hold = false) {
            const s = await scene(layout);
            const fingerprints = new PersonaFingerprints();
            const clock = new ManualClock();
            const agent = fakeAgent();
            const spy = counting(s.files, hold);
            const reports: string[] = [];
            let changed = 0;
            const tracker = new HealthTracker({agent: agent.service, files: spy.files, clock, container: s.container, fingerprints, report: (code) => void reports.push(code), changed: () => {
                changed += 1;
            }});
            return {s, fingerprints, clock, agent, tracker, spy, reports, changes: () => changed};
        }

        test("触发之后等合并窗口再读：一阵触发只查一次；日志帧 reloaded、contextCleared、compaction 与一轮结束的状态帧都触发，别的帧不触发", async () => {
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"});
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.tracker.track("lyra");
            t.clock.advance(HEALTH_DEBOUNCE_MS - 1);
            expect(t.spy.checks()).toBe(0);
            t.clock.advance(1);
            await waitUntil("第一次检查", () => t.spy.checks() === 1);

            for (const frame of [logFrame("reloaded"), logFrame("contextCleared"), logFrame("compaction"), statusFrame("idle")]) {
                const before = t.spy.checks();
                // 一阵触发（同一窗口里五次）并成一次。
                for (let count = 0; count < 5; count += 1) t.agent.emit(frame);
                t.clock.advance(HEALTH_DEBOUNCE_MS);
                await waitUntil("这一帧触发了检查", () => t.spy.checks() === before + 1);
            }
            const quiet = t.spy.checks();
            for (const frame of [logFrame("assistant"), statusFrame("running"), {type: "diagnostic"}]) t.agent.emit(frame);
            t.clock.advance(HEALTH_DEBOUNCE_MS * 5);
            expect(t.spy.checks()).toBe(quiet);
            t.tracker.stop();
        });

        test("检查在途时又来的触发并成随后的一次重查（单飞）：同一时刻在途的检查不超过一个", async () => {
            // 第一次检查停在读盘上，期间窗口再次到期：没有守卫时第二次会并发去读，旧检查晚结束还会把新结果盖掉。
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"}, true);
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.tracker.track("lyra");
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("第一次检查在读盘", () => t.spy.checks() === 1);
            t.agent.emit(statusFrame("idle"));
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            // 窗口到期、触发已经交到 #run：给它几轮微任务，仍只有那一次在读。
            for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
            expect(t.spy.checks()).toBe(1);
            t.spy.release();
            await waitUntil("放行后恰好再查一次", () => t.spy.checks() === 2);
            t.clock.advance(HEALTH_DEBOUNCE_MS * 3);
            expect(t.spy.checks()).toBe(2);
            expect(t.spy.maxInflight()).toBe(1);
            t.tracker.stop();
        });

        test("登记指纹触发重查：人设已变在 /reload 取到新快照后消失；状态变了才通知，没变不通知", async () => {
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"});
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.tracker.track("lyra");
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("第一次检查", () => t.spy.checks() === 1);
            expect(t.tracker.item("lyra")).toEqual(HEALTHY);
            expect(t.changes()).toBe(0);

            await writeFile(join(t.s.container, "lyra", "persona.md"), "我是新的星璃。\n");
            t.agent.emit(statusFrame("idle"));
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("人设已变", () => t.tracker.item("lyra").personaChanged);
            expect(t.changes()).toBe(1);

            // 同样的状态再查一次：不再通知。
            t.agent.emit(statusFrame("idle"));
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("又查了一次", () => t.spy.checks() === 3);
            expect(t.changes()).toBe(1);

            // 取了新快照：会话登记新指纹，触发重查，提醒消失。
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("人设已变消失", () => !t.tracker.item("lyra").personaChanged);
            expect(t.changes()).toBe(2);
            t.tracker.stop();
        });

        test("bot 目录里人设与 memory/ 下的文件变动触发重查（真实监视）", async () => {
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"});
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.tracker.track("lyra");
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("第一次检查", () => t.spy.checks() === 1);

            await writeFile(join(t.s.container, "lyra", "persona.md"), "我是新的星璃。\n");
            await waitUntil("人设变动触发了检查", () => {
                t.clock.advance(HEALTH_DEBOUNCE_MS);
                return t.tracker.item("lyra").personaChanged;
            });
            await mkdir(join(t.s.container, "lyra", "memory", "sub"), {recursive: true});
            await writeFile(join(t.s.container, "lyra", "memory", "sub", "a.md"), "---\nalwaysLoad: [\n---\n");
            await waitUntil("memory 下的新文件触发了检查", () => {
                t.clock.advance(HEALTH_DEBOUNCE_MS);
                return t.tracker.item("lyra").memory.includes("frontmatter");
            });
            t.tracker.stop();
        });

        test("检查自己失败（读盘抛出意外的错）：写 bots.health-check-failed、提醒保持上一次的状态且不通知；读盘恢复后的下一次检查照常更新", async () => {
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"});
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.tracker.track("lyra");
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("第一次检查", () => t.spy.checks() === 1);
            await writeFile(join(t.s.container, "lyra", "persona.md"), "我是新的星璃。\n");
            t.agent.emit(statusFrame("idle"));
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("人设已变", () => t.tracker.item("lyra").personaChanged);
            const changes = t.changes();
            expect(t.reports).toEqual([]);

            t.spy.failWith(new Error("磁盘出错了"));
            t.agent.emit(statusFrame("idle"));
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("检查失败写了诊断", () => t.reports.length === 1);
            expect(t.reports).toEqual(["health-check-failed"]);
            // 保持上一次：不是退回“没有问题”，也没有状态变化的通知。
            expect(t.tracker.item("lyra")).toEqual({personaChanged: true, memory: []});
            expect(t.changes()).toBe(changes);

            // 读盘好了：这一次的结果照常取代旧的（取了新快照，人设已变消失）。
            t.spy.failWith(null);
            t.fingerprints.record("bot-lyra", render(await t.s.run("lyra")).persona);
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("恢复后更新", () => !t.tracker.item("lyra").personaChanged);
            expect(t.reports).toEqual(["health-check-failed"]);
            t.tracker.stop();
        });

        test("监视 bot 目录失败（目录不在）：写 bots.health-watch-failed，仍靠别的触发刷新，检查照常读出“读不了”", async () => {
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"});
            await rm(join(t.s.container, "lyra"), {recursive: true, force: true});
            t.tracker.track("lyra");
            expect(t.reports).toEqual(["health-watch-failed"]);
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("检查读出读不了", () => t.tracker.item("lyra").memory.includes("unreadable"));
            t.tracker.stop();
        });

        test("哪些变动算：人设与 memory/ 下的（不分大小写、含反斜杠路径），头像与创建凭据不算；平台没给文件名时算", () => {
            for (const name of ["persona.md", "Persona.md", "memory", "memory/a.md", "MEMORY\\sub\\a.md", null]) expect(isRelevantChange(name)).toBe(true);
            for (const name of ["avatar.webp", "avatar-user.png", ".created.json", "persona.md.bak", "memories/a.md"]) expect(isRelevantChange(name)).toBe(false);
        });

        test("放掉持有：不再订阅、不再监视，状态回到没有问题并通知；重复 track 不重复订阅", async () => {
            const t = await tracked({"lyra/persona.md": "我是星璃。\n"});
            t.fingerprints.record("bot-lyra", "旧人设");
            t.tracker.track("lyra");
            t.tracker.track("lyra");
            expect(t.agent.subscribers()).toBe(1);
            t.clock.advance(HEALTH_DEBOUNCE_MS);
            await waitUntil("人设已变", () => t.tracker.item("lyra").personaChanged);
            const changes = t.changes();
            t.tracker.untrack("lyra");
            expect(t.agent.subscribers()).toBe(0);
            expect(t.tracker.item("lyra")).toEqual(HEALTHY);
            expect(t.changes()).toBe(changes + 1);
            const before = t.spy.checks();
            t.agent.emit(statusFrame("idle"));
            t.clock.advance(HEALTH_DEBOUNCE_MS * 3);
            expect(t.spy.checks()).toBe(before);
        });
    });
});
