/**
 * 预设的文件核对与代次（docs/specs/bots/bots.md 输出 1 与“时序与寿命”）：真实文件，插件包按入口用的同一个查找（`entryInside`：逐段
 * `lstat`、不跟随链接）。贡献句柄只带接收方读的字段；平台的贡献点校验与插件包查询各有自己的测试（plugin-platform）。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {lstat, mkdir, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {entryInside} from "nbook/plugin-platform/backend/plugin-files";

import {Value} from "typebox/value";

import {AVATAR_MAX_BYTES, PresetDeclarationSchema, presetsPoint, SEED_MAX_BYTES, SEED_MAX_FILES} from "../shared/contracts";
import type {BotPresetDeclaration} from "../shared/contracts";
import {presetDeclarationProblem} from "./preset-files";
import {PresetTable} from "./presets";
import type {PresetLocator} from "./presets";
import {BAD_PRESETS, declarationOf, writeBadPreset} from "./testing/bad-presets";

let tmp = "";
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-bots", "presets");
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const DECLARATION: BotPresetDeclaration = {name: "测试", avatar: "a/avatar.png", profile: "test.profile", persona: "a/persona.md"};

/** 一个插件包：`files` 是相对包根的文件。交回包根。 */
async function pack(name: string, files: Readonly<Record<string, string>>): Promise<string> {
    const root = join(tmp, name);
    for (const [path, text] of Object.entries(files)) {
        await mkdir(join(root, path, ".."), {recursive: true});
        await writeFile(join(root, path), text);
    }
    return root;
}

/** `done` 数查完的调用：核对查完头像（最后一个文件）之后只剩读它的大小。 */
const locator = (roots: Readonly<Record<string, string>>, gate?: () => Promise<void>, done?: {count: number}): PresetLocator => async (plugin, path, kind) => {
    await gate?.();
    const root = roots[plugin];
    if (root === undefined) return null;
    const found = await entryInside(root, path.split("/"), kind);
    if (done !== undefined) done.count += 1;
    return typeof found === "object" && "path" in found ? found.path : null;
};

/** 等一次核对走完：两个文件都查过，再等它读完头像的大小、交回结果。 */
async function checkedTwice(done: {count: number}, avatar: string): Promise<void> {
    await waitUntil("两个文件都查过", () => done.count >= 2);
    await lstat(avatar);
    for (let round = 0; round < 3; round += 1) await new Promise((resolve) => setImmediate(resolve));
}

const handle = (id: string, plugin: string, declaration: BotPresetDeclaration = DECLARATION) => ({id, plugin, declaration}) as unknown as ContributionHandle<BotPresetDeclaration>;

function table(locate: PresetLocator): {readonly presets: PresetTable; readonly reports: Array<Readonly<Record<string, unknown>>>} {
    const reports: Array<Readonly<Record<string, unknown>>> = [];
    return {presets: new PresetTable({locate, report: (_code, _message, data) => reports.push(data)}), reports};
}

describe("预设的文件核对", () => {
    test("输出 1：文件都在、都合规的可用；越出插件包（链接）、不在、太大、扩展名不对、记忆种子含链接或文件太多的不可用，各写一条诊断，别的预设不受影响", async () => {
        const outside = await pack("outside", {"secret.md": "包外的文件"});
        const good = await pack("good", {"a/persona.md": "人设", "a/avatar.png": "图", "seed/notes.md": "种子"});
        const linked = await pack("linked", {"a/avatar.png": "图"});
        await symlink(join(outside, "secret.md"), join(linked, "a", "persona.md"));
        const big = await pack("big", {"a/persona.md": "字".repeat(100_000), "a/avatar.png": "图"});
        const crowded = await pack("crowded", {"a/persona.md": "人设", "a/avatar.png": "图", ...Object.fromEntries(Array.from({length: SEED_MAX_FILES + 1}, (_, index) => [`seed/${String(index)}.md`, "x"]))});
        const heavy = await pack("heavy", {"a/persona.md": "人设", "a/avatar.png": "图".repeat(Math.ceil(AVATAR_MAX_BYTES / 3) + 1)});
        const seedHeavy = await pack("seedheavy", {"a/persona.md": "人设", "a/avatar.png": "图", "seed/a.md": "x".repeat(SEED_MAX_BYTES / 2), "seed/b.md": "x".repeat(SEED_MAX_BYTES / 2 + 1)});
        const seedLink = await pack("seedlink", {"a/persona.md": "人设", "a/avatar.png": "图", "seed/ok.md": "x"});
        await symlink(join(outside, "secret.md"), join(seedLink, "seed", "linked.md"));
        const {presets, reports} = table(locator({good, linked, big, crowded, heavy, seedheavy: seedHeavy, seedlink: seedLink}));
        const cases: Array<[string, string, BotPresetDeclaration]> = [
            ["good.ok", "good", {...DECLARATION, memorySeed: "seed"}],
            ["linked.bad", "linked", DECLARATION],
            ["good.missing", "good", {...DECLARATION, persona: "a/nope.md"}],
            ["big.bad", "big", DECLARATION],
            ["good.extension", "good", {...DECLARATION, avatar: "a/persona.md"}],
            ["crowded.bad", "crowded", {...DECLARATION, memorySeed: "seed"}],
            ["heavy.avatar", "heavy", DECLARATION],
            ["seedheavy.bad", "seedheavy", {...DECLARATION, memorySeed: "seed"}],
            ["seedlink.bad", "seedlink", {...DECLARATION, memorySeed: "seed"}],
            ["nobody.bad", "nobody", DECLARATION],
        ];
        for (const [id, plugin, declaration] of cases) presets.receiver.published!(handle(id, plugin, declaration), undefined);
        const settled = await Promise.all(cases.map(([id]) => presets.settled(id)));
        expect(settled.map((preset) => preset?.id ?? null)).toEqual(["good.ok", ...cases.slice(1).map(() => null)]);
        expect(presets.get("good.ok")).toMatchObject({persona: join(good, "a", "persona.md"), avatar: join(good, "a", "avatar.png"), memorySeed: join(good, "seed")});
        // 每个不可用的各有一条诊断，原因说的是它自己那处毛病。
        const reasons = new Map(reports.map((report) => [report.preset as string, report.reason as string]));
        expect([...reasons.keys()].sort()).toEqual(cases.slice(1).map(([id]) => id).sort());
        expect(Object.fromEntries([...reasons].map(([id, reason]) => [id, reason.split("：")[0]]))).toEqual({
            "linked.bad": "a/persona.md 不存在，或不是插件包里的普通文件",
            "good.missing": "a/nope.md 不存在，或不是插件包里的普通文件",
            "big.bad": expect.stringContaining("a/persona.md 有"),
            "good.extension": "头像要是 png、jpg、jpeg、webp 图片",
            "crowded.bad": "记忆种子 seed",
            "heavy.avatar": expect.stringContaining("a/avatar.png 有"),
            "seedheavy.bad": "记忆种子 seed",
            "seedlink.bad": "记忆种子 seed",
            "nobody.bad": "a/persona.md 不存在，或不是插件包里的普通文件",
        });
        // 诊断带出是哪个字段不合，构建期的核对用同一份规则、同样指明字段（bots.md 输出 27）。
        expect(Object.fromEntries(reports.map((report) => [report.preset, report.field]))).toEqual({
            "linked.bad": "persona", "good.missing": "persona", "big.bad": "persona", "good.extension": "avatar", "crowded.bad": "memorySeed", "heavy.avatar": "avatar", "seedheavy.bad": "memorySeed", "seedlink.bad": "memorySeed", "nobody.bad": "persona",
        });
        expect([reasons.get("crowded.bad"), reasons.get("seedheavy.bad"), reasons.get("seedlink.bad")]).toEqual([expect.stringContaining("多于"), expect.stringContaining("合计超过"), expect.stringContaining("linked.md 不是普通文件或目录")]);
    });

    test("输出 1：共用坏输入表里运行时也判不可用的各条（声明的结构、名字、路径写法与各种文件问题）都不可用，出错的字段与表里写的一致；只在构建时才判的几条不在这里跑", async () => {
        const outside = await pack("bad-outside", {"secret.md": "包外的文件"});
        const entries = BAD_PRESETS.filter((entry) => entry.scope === "both");
        expect(entries.map((entry) => entry.layer)).toContain("declaration");
        expect(entries.map((entry) => entry.layer)).toContain("files");
        for (const [index, entry] of entries.entries()) {
            const plugin = `bad${String(index)}`;
            const root = join(tmp, `bad-${plugin}`);
            await writeBadPreset(root, entry, join(outside, "secret.md"));
            const declaration = declarationOf(entry);
            if (entry.layer === "declaration") {
                // 平台接收声明时核对的两个函数：结构，再是名字与路径写法；构建期的字段名取自同一处判断。
                expect([entry.name, Value.Check(PresetDeclarationSchema, declaration) && presetsPoint.validate!({declaration} as never) === null]).toEqual([entry.name, false]);
                expect([entry.name, presetDeclarationProblem(plugin, `${plugin}.bad`, declaration)?.field]).toEqual([entry.name, entry.field]);
                continue;
            }
            const {presets, reports} = table(locator({[plugin]: root}));
            presets.receiver.published!(handle(`${plugin}.bad`, plugin, declaration as unknown as BotPresetDeclaration), undefined);
            expect([entry.name, await presets.settled(`${plugin}.bad`)]).toEqual([entry.name, null]);
            expect([entry.name, reports.map((report) => report.field)]).toEqual([entry.name, [entry.field]]);
        }
    });

    test("输出 20：可用的预设按插件 id、再按预设 id 排，与发布的先后无关；不可用的与撤回的不在里面", async () => {
        const alpha = await pack("list-alpha", {"a/persona.md": "人设", "a/avatar.png": "图"});
        const beta = await pack("list-beta", {"a/persona.md": "人设", "a/avatar.png": "图"});
        const {presets} = table(locator({"list-alpha": alpha, "list-beta": beta}));
        const published = [["list-beta.one", "list-beta"], ["list-alpha.two", "list-alpha"], ["list-alpha.one", "list-alpha"], ["list-alpha.gone", "list-alpha"], ["list-beta.bad", "list-beta"]] as const;
        // 一个核对完再发下一个：核对完成的先后就是发布的先后，不是排好的次序。
        for (const [id, plugin] of published) {
            presets.receiver.published!(handle(id, plugin, id === "list-beta.bad" ? {...DECLARATION, persona: "a/nope.md"} : DECLARATION), undefined);
            await presets.settled(id);
        }
        presets.receiver.revoke!(handle("list-alpha.gone", "list-alpha"), undefined, "revoked" as never);
        expect(presets.list().map((preset) => preset.id)).toEqual(["list-alpha.one", "list-alpha.two", "list-beta.one"]);
    });

    test("时序与寿命：撤回之后才查完的结果作废，不复活；同一个 id 再发布时旧结果不盖掉新的", async () => {
        const good = await pack("generations", {"a/persona.md": "人设", "a/avatar.png": "图"});
        let release!: () => void;
        let blocked = true;
        const gate = () => (blocked ? new Promise<void>((resolve) => {
            release = resolve;
        }) : Promise.resolve());
        const done = {count: 0};
        const {presets} = table(locator({generations: good}, gate, done));
        presets.receiver.published!(handle("p.one", "generations"), undefined);
        presets.receiver.revoke!(handle("p.one", "generations"), undefined, "revoked" as never);
        blocked = false;
        release();
        expect(await presets.settled("p.one")).toBeNull();
        await checkedTwice(done, join(good, "a", "avatar.png"));
        expect(presets.get("p.one")).toBeUndefined();

        blocked = true;
        presets.receiver.published!(handle("p.two", "generations", {...DECLARATION, name: "旧的"}), undefined);
        const releaseOld = release;
        blocked = false;
        presets.receiver.published!(handle("p.two", "generations", {...DECLARATION, name: "新的"}), undefined);
        expect((await presets.settled("p.two"))?.declaration.name).toBe("新的");
        releaseOld();
        await new Promise((resolve) => setImmediate(resolve));
        expect(presets.get("p.two")?.declaration.name).toBe("新的");
    });

    test("输出 1、输入与前置条件：声明的结构与路径规则由贡献点交给平台校验：名字照 bot 名字的规则（1–40 个码点、没有控制字符）且首尾没有空白，路径是插件包里 / 分段的相对路径", () => {
        const accepted = (declaration: Record<string, unknown>): boolean => Value.Check(PresetDeclarationSchema, declaration) && presetsPoint.validate!({declaration} as never) === null;
        expect(accepted({...DECLARATION})).toBe(true);
        expect(accepted({...DECLARATION, memorySeed: "seed/notes"})).toBe(true);
        expect(accepted({...DECLARATION, name: "😀".repeat(40)})).toBe(true);
        for (const name of ["", "两行\n名字", "字".repeat(41), "制\t表", " 首尾有空白 "]) expect([name, accepted({...DECLARATION, name})]).toEqual([name, false]);
        for (const path of ["../a.md", "/a.md", "a//b.md", "C:a.md", "a\\b.md", "./a.md"]) {
            expect([path, accepted({...DECLARATION, persona: path})]).toEqual([path, false]);
            expect([path, accepted({...DECLARATION, memorySeed: path})]).toEqual([path, false]);
        }
        expect(accepted({...DECLARATION, extra: true})).toBe(false);
    });
});
