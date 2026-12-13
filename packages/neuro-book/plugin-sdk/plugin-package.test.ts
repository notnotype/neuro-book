/**
 * `nbooke pack`（plugin-sources 场景 1）：打示例插件，解包后能装；两次打包字节相同；开发版本、带 `+` 的版本、缺入口、`files`
 * 漏文件、超限与 Windows 保留名都被拒；包说明与包一致。示例插件先按 `build:examples` 的方式构建。
 */

import {afterAll, beforeAll, describe, expect, it, setDefaultTimeout} from "bun:test";

import {createHash} from "node:crypto";
import {cp, mkdir, readFile, readdir, rm, utimes, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

import {unpackPackageFile} from "@notnotype/nb-plugin-format/archive";
import {manifestFormat} from "@notnotype/nb-plugin-format/neurobook";
import {parsePackageInfo, summarizeContributions} from "@notnotype/nb-plugin-format/package";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createPluginInventory} from "../src/plugin-platform/backend/inventory";
import {NO_INSTALLED_PLUGINS} from "../src/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "../src/plugin-platform-profile";
import {buildExample} from "./build-examples";
import {packPlugin, PluginPackError} from "./plugin-package";

// 每条用例都打包、自检并真的安装一遍，机器忙时超过缺省的 5 秒。
setDefaultTimeout(60_000);

let tmp = "";
let notes = "";
let skillPack = "";

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plugin-package", "plugin-package");
    notes = join(tmp, "notes-dist");
    skillPack = join(tmp, "skill-pack-dist");
    await buildExample("notes", notes);
    await buildExample("skill-pack", skillPack);
}, 120_000);

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 复制一份构建目录，让用例随意改。 */
async function copyOf(source: string, name: string): Promise<string> {
    const target = join(tmp, name);
    await cp(source, target, {recursive: true});
    return target;
}

async function editManifest(directory: string, change: (manifest: Record<string, unknown>) => void): Promise<void> {
    const file = join(directory, "package.json");
    const manifest = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    change(manifest);
    await writeFile(file, JSON.stringify(manifest));
}

async function failureOf(directory: string, limits?: Parameters<typeof packPlugin>[0]["limits"]): Promise<PluginPackError> {
    try {
        await packPlugin({directory, outDir: join(tmp, `out-${String(Math.random())}`), ...(limits === undefined ? {} : {limits})});
    } catch (error) {
        if (error instanceof PluginPackError) return error;
        throw error;
    }
    throw new Error("期望打包失败");
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

describe("nbooke pack", () => {
    it("产物能装：解包后 inventory.install 成功；包说明的 sha256、大小、文件名与包一致，贡献摘要与清单一致", async () => {
        const out = join(tmp, "out-notes");
        const result = await packPlugin({directory: notes, outDir: out});
        expect(result.file).toBe(join(out, "example.notes-0.1.0.nbook.zip"));
        expect((await readdir(out)).sort()).toEqual(["example.notes-0.1.0.nbook.zip", "nbook-plugin.json"]);

        const bytes = new Uint8Array(await readFile(result.file));
        const written = JSON.parse(await readFile(result.infoFile, "utf8")) as unknown;
        const parsed = parsePackageInfo(NEUROBOOK_PROFILE, written);
        if (!parsed.ok) throw new Error(parsed.problems.join("；"));
        expect(parsed.info).toMatchObject({id: "example.notes", version: "0.1.0", file: "example.notes-0.1.0.nbook.zip", size: bytes.length, sha256: sha256(bytes), engines: {neurobook: expect.any(String)}});
        const manifest = manifestFormat.read(JSON.parse(await readFile(join(notes, "package.json"), "utf8")));
        if (manifest.status !== "valid") throw new Error("清单应有效");
        expect(parsed.info.contributes).toEqual(summarizeContributions(manifest.manifest));
        expect(parsed.info.contributes).toMatchObject({serverCode: true, browserCode: true});

        // 解包、装进一个空的状态根：与作者之外的人拿到包之后做的事一样。
        const source = join(tmp, "unpacked-notes");
        await unpackPackageFile(result.file, source);
        const inventory = createPluginInventory({root: join(tmp, "state-notes", "plugins"), profile: NEUROBOOK_PROFILE, builtin: [], startup: NO_INSTALLED_PLUGINS, record: () => undefined});
        expect(await inventory.install(source)).toMatchObject({ok: true, value: {id: "example.notes"}});
    });

    it("包说明里的分类与标签（plugin-sources 场景 14）：抄清单的；手改成不合规则的给警告、不写进包说明、能被读回；没有这两个字段时包说明里没有它们", async () => {
        const plain = await packPlugin({directory: notes, outDir: join(tmp, "out-plain-catalog")});
        expect(Object.keys(plain.info)).not.toContain("categories");
        expect(Object.keys(plain.info)).not.toContain("keywords");

        const tagged = await copyOf(notes, "notes-tagged");
        await editManifest(tagged, (manifest) => { manifest.categories = ["writing"]; manifest.keywords = ["fantasy"]; });
        const good = await packPlugin({directory: tagged, outDir: join(tmp, "out-tagged")});
        expect(good.info).toMatchObject({categories: ["writing"], keywords: ["fantasy"]});
        expect(parsePackageInfo(NEUROBOOK_PROFILE, JSON.parse(await readFile(good.infoFile, "utf8")))).toMatchObject({ok: true, info: {categories: ["writing"], keywords: ["fantasy"]}});

        await editManifest(tagged, (manifest) => { manifest.keywords = ["A B"]; });
        const dropped = await packPlugin({directory: tagged, outDir: join(tmp, "out-tagged-bad")});
        expect(Object.keys(dropped.info)).not.toContain("keywords");
        expect(dropped.warnings.some((warning) => warning.includes("keywords") && warning.includes("A B"))).toBe(true);
    });

    it("示例的发布者是 example：警告，但打包成功", async () => {
        const result = await packPlugin({directory: notes, outDir: join(tmp, "out-warn")});
        expect(result.warnings).toEqual([expect.stringContaining("example")]);
        // 别的发布者不警告：用只带清单字段的最小目录。
        const minimal = join(tmp, "acme-minimal");
        await mkdir(minimal, {recursive: true});
        await writeFile(join(minimal, "package.json"), JSON.stringify({publisher: "acme", name: "minimal", version: "1.0.0", engines: {neurobook: "*"}}));
        const clean = await packPlugin({directory: minimal, outDir: join(tmp, "out-minimal")});
        expect(clean.warnings).toEqual([]);
        expect(clean.info.contributes).toEqual({serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0});
        for (const publisher of ["my", "local"]) {
            await writeFile(join(minimal, "package.json"), JSON.stringify({publisher, name: "minimal", version: "1.0.0", engines: {neurobook: "*"}}));
            expect((await packPlugin({directory: minimal, outDir: join(tmp, "out-minimal")})).warnings).toEqual([expect.stringContaining(publisher)]);
        }
    });

    it("同样的内容打两次字节相同，改文件时间戳也不影响", async () => {
        const first = await packPlugin({directory: notes, outDir: join(tmp, "out-a")});
        for (const name of await readdir(notes)) await utimes(join(notes, name), new Date(2030, 5, 5), new Date(2030, 5, 5));
        const second = await packPlugin({directory: notes, outDir: join(tmp, "out-b")});
        expect(first.info.sha256).toBe(second.info.sha256);
        expect(Buffer.from(await readFile(first.file)).equals(Buffer.from(await readFile(second.file)))).toBe(true);
        expect(await readFile(first.infoFile, "utf8")).toBe(await readFile(second.infoFile, "utf8"));
    });

    it("换时区也是同样的字节", async () => {
        const script = join(tmp, "pack-in-zone.ts");
        await writeFile(script, `import {packPlugin} from ${JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), "plugin-package.ts"))};\nconst r = await packPlugin({directory: process.argv[2]!, outDir: process.argv[3]!});\nconsole.log(r.info.sha256);\n`);
        const shaIn = async (zone: string): Promise<string> => {
            const run = Bun.spawn(["bun", script, notes, join(tmp, `out-${zone.replace("/", "-")}`)], {env: {...process.env, TZ: zone}, stdout: "pipe", stderr: "pipe"});
            const [stdout, stderr, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
            if (code !== 0) throw new Error(stderr);
            return stdout.trim();
        };
        const zones = await Promise.all(["Asia/Tokyo", "America/Los_Angeles", "UTC"].map(shaIn));
        expect(new Set(zones).size).toBe(1);
        expect(zones[0]).toBe((await packPlugin({directory: notes, outDir: join(tmp, "out-local-zone")})).info.sha256);
    }, 60_000);

    it("Skill 与带资源的插件：贡献摘要数出 Skill；包说明抄清单的宿主特性（贡献到内置的 agent.skills）", async () => {
        const result = await packPlugin({directory: skillPack, outDir: join(tmp, "out-skill")});
        expect(result.info.contributes.skills).toBeGreaterThan(0);
        // 选版本时还没下载包，靠包说明里的这一项判断兼容（plugin-sources 的包说明）。
        expect(result.info.hostFeatures).toEqual(["agent.skills"]);
    });

    it("开发版本与带 + 的版本被拒，不写出任何文件", async () => {
        for (const [name, version] of [["dev", "0.1.0+dev.20261208120000"], ["build", "0.1.0+build5"]] as const) {
            const directory = await copyOf(notes, `version-${name}`);
            await editManifest(directory, (manifest) => {
                manifest.version = version;
            });
            const out = join(tmp, `out-version-${name}`);
            await expect(packPlugin({directory, outDir: out})).rejects.toMatchObject({summary: expect.stringContaining("构建元数据")});
            await expect(readdir(out)).rejects.toThrow();
        }
    });

    it("入口文件缺失：被拒", async () => {
        const directory = await copyOf(notes, "no-entry");
        await rm(join(directory, "browser.js"));
        expect((await failureOf(directory)).problems).toEqual(["browser.js"]);
    });

    it("files 漏掉清单要用的文件：打包时就报，不等安装", async () => {
        const directory = await copyOf(notes, "files-miss");
        await editManifest(directory, (manifest) => {
            manifest.files = ["server.js"];
        });
        const error = await failureOf(directory);
        expect(error.summary).toContain("files");
        expect(error.problems).toContain("browser.js");
    });

    it("消息目录缺失、清单不合格、构建目录不存在：被拒并写明原因", async () => {
        const directory = await copyOf(notes, "bad-manifest");
        await editManifest(directory, (manifest) => {
            manifest.publisher = "Bad Publisher";
        });
        expect((await failureOf(directory)).summary).toBe("构建目录不合格");
        expect((await failureOf(join(tmp, "does-not-exist"))).summary).toBe("找不到构建目录");
    });

    it("超过文件数、单个文件或总量的上限：被拒", async () => {
        const count = await failureOf(notes, {maxFiles: 1, maxTotalBytes: 64 * 1024 * 1024, maxFileBytes: 32 * 1024 * 1024});
        expect(count).toMatchObject({summary: "插件超过上限"});
        const single = await failureOf(notes, {maxFiles: 100, maxTotalBytes: 64 * 1024 * 1024, maxFileBytes: 10});
        expect(single).toMatchObject({summary: "插件超过上限"});
        const total = await failureOf(notes, {maxFiles: 100, maxTotalBytes: 100, maxFileBytes: 32 * 1024 * 1024});
        expect(total).toMatchObject({summary: "插件超过上限"});
    });

    it("Windows 保留名与只差大小写的路径：被拒", async () => {
        const reserved = await copyOf(notes, "reserved");
        await writeFile(join(reserved, "nul.txt"), "x");
        expect(await failureOf(reserved)).toMatchObject({summary: "文件路径不合格", problems: [expect.stringContaining("保留名")]});
        const collide = await copyOf(notes, "collide");
        await writeFile(join(collide, "Readme.txt"), "x");
        await writeFile(join(collide, "README.txt"), "x");
        expect(await failureOf(collide)).toMatchObject({summary: "文件路径不合格", problems: [expect.stringContaining("撞名")]});
    });
});

describe("nbooke pack 命令行", () => {
    const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.ts");
    async function run(...args: string[]): Promise<{readonly code: number; readonly stdout: string; readonly stderr: string}> {
        const child = Bun.spawn(["bun", cli, ...args], {stdout: "pipe", stderr: "pipe"});
        const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        return {code, stdout, stderr};
    }

    it("成功时退出码 0：发布者警告在标准错误，标准输出写出包、包说明与 sha256", async () => {
        const out = join(tmp, "out-cli");
        const result = await run("pack", notes, "--out", out);
        expect(result.code).toBe(0);
        expect(result.stderr).toContain("警告：发布者 example");
        const info = JSON.parse(await readFile(join(out, "nbook-plugin.json"), "utf8")) as {sha256: string};
        expect(result.stdout).toContain(info.sha256);
    }, 60_000);

    it("构建目录有问题时退出码 1，用法不对时退出码 2", async () => {
        const directory = await copyOf(notes, "cli-dev");
        await editManifest(directory, (manifest) => {
            manifest.version = "0.1.0+dev.1";
        });
        const failed = await run("pack", directory, "--out", join(tmp, "out-cli-fail"));
        expect(failed.code).toBe(1);
        expect(failed.stderr).toContain("构建元数据");
        expect((await run("pack", "a", "b")).code).toBe(2);
    }, 60_000);
});
