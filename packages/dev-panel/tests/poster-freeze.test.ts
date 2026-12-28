import {afterEach, describe, expect, test} from "bun:test";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {readArtifact} from "../src/core/artifacts.js";
import {isDraftComponentName, posterKeyForLabEmbed, posterRelPathForLabEmbed, sha256Utf8Hex} from "../src/core/poster-key.js";
import {locateRepository} from "../src/core/repo.js";
import {freezeArtifacts, scanArtifactLabEmbeds} from "../src/dev/poster.js";
import {cleanupFixtures, createFixture} from "./git-fixture.js";

const FAKE_DEV = resolve(import.meta.dirname, "fixtures", "fake-dev.ts");

/** 最小合法 WebP 字节（RIFF/WEBP 头），用于单测替身截图落盘并验证文件集与提交链路。 */
const TINY_WEBP = Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=", "base64");

afterEach(async () => {
    await cleanupFixtures();
});

describe("归档海报冻结（w00022/t30 Phase 3：poster-key + artifact freeze + close --freeze）", () => {
    test("sha256Utf8Hex 与 node:crypto SHA-256 逐字节一致；posterKey 确定性且草稿名识别准确", () => {
        for (const text of ["", "hello", "SettingsFieldRow\0modified\0main\0free\0nbook\0auto\0panel", "中文字符🎉".repeat(32)]) {
            const expected = createHash("sha256").update(text, "utf8").digest("hex");
            expect(sha256Utf8Hex(text)).toBe(expected);
        }
        const k1 = posterKeyForLabEmbed({component: "SettingsFieldRow", scene: "modified", checkout: "wt-1"});
        const k2 = posterKeyForLabEmbed({component: "SettingsFieldRow", scene: "modified", checkout: "wt-1", vp: "free", theme: "nbook", cw: "auto", backdrop: "panel"});
        expect(k1).toBe(k2);
        expect(k1).toMatch(/^[0-9a-f]{12}$/u);
        expect(posterRelPathForLabEmbed({component: "SettingsFieldRow", scene: "modified", checkout: "wt-1"})).toBe(`_posters/${k1}.webp`);

        expect(isDraftComponentName("Draft_W76_T14_Picker")).toBe(true);
        expect(isDraftComponentName("ModelPickerDraft")).toBe(true);
        expect(isDraftComponentName("SettingsFieldRow")).toBe(false);
    });

    test("freezeArtifacts 扫描 [data-nbdev-lab]、拉起轻模式服务截海报并纳入文件集提交；缺失 checkout 记警告跳过", async () => {
        const fixture = await createFixture("poster-freeze-flow");
        const created = await fixture.cli(["work", "new", "alpha", "--title", "Alpha", "--goal", "目标", "--task", "board", "--as", "bot", "--json"]);
        expect(created.exitCode).toBe(0);
        const {workId, taskId} = (JSON.parse(created.stdout) as {data: {workId: string; taskId: string}}).data;

        const appDir = join(fixture.main, "packages", "neuro-book");
        await mkdir(appDir, {recursive: true});
        const lightCmd = `FAKE_DEV_READY_MS=30 FAKE_DEV_STYLE=listhen ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_DEV)}`;
        await writeFile(
            join(appDir, "package.json"),
            `${JSON.stringify({name: "fake-nbook", scripts: {"dev:lab-embed": lightCmd}}, null, 2)}\n`,
        );

        const artDir = join(fixture.main, `.agents/works/${workId}/tasks/${taskId}/artifacts/review`);
        await mkdir(artDir, {recursive: true});
        await writeFile(
            join(artDir, "index.html"),
            `<!doctype html><title>真机评审</title>
            <section data-nbdev-question="pick-1" data-nbdev-type="single" data-nbdev-options="a:甲|b:乙">
                <h2>看看这个整体页面</h2>
                <div data-nbdev-lab="SettingsFieldRow" data-scene="modified" data-checkout="main"></div>
                <div data-nbdev-lab="GhostComp" data-scene="default" data-checkout="gone-wt"></div>
            </section>`,
        );
        const pub = await fixture.cli(["artifact", "publish", workId, taskId, "review", "--kind", "design", "--as", "bot", "--json"]);
        expect(pub.exitCode).toBe(0);

        const context = await locateRepository(fixture.main);
        const scanned = await scanArtifactLabEmbeds(
            fixture.main,
            {workId, taskId, artifactId: "review"},
            ["index.html"],
        );
        expect(scanned).toHaveLength(2);

        const capturedUrls: string[] = [];
        const frozen = await freezeArtifacts(
            context,
            {workRef: workId, taskRef: taskId, artifactId: "review"},
            {
                capture: async (tasks) => {
                    const out = [];
                    for (const task of tasks) {
                        capturedUrls.push(task.url);
                        await writeFile(task.outPath, TINY_WEBP);
                        out.push({outPath: task.outPath, ok: true, bytes: TINY_WEBP.length});
                    }
                    return out;
                },
            },
        );

        expect(frozen.items).toHaveLength(1);
        const item = frozen.items[0]!;
        expect(item.embedsFound).toBe(2);
        expect(item.captured).toHaveLength(1);
        expect(item.skipped).toHaveLength(1);
        expect(item.skipped[0]?.reason).toBe("missing_checkout");
        expect(item.committed).toBe(true);
        expect(frozen.warnings.some((w) => w.code === "poster_checkout_missing")).toBe(true);

        const posterRel = item.captured[0]!;
        expect(posterRel).toBe(posterRelPathForLabEmbed({component: "SettingsFieldRow", scene: "modified", checkout: "main"}));
        expect(existsSync(join(artDir, posterRel))).toBe(true);
        expect(capturedUrls[0]).toContain("/lab?embed=1&c=SettingsFieldRow&s=modified");

        // 核对新发布的版本记录已把 _posters/<sha12>.webp 纳入 files 集合
        const snap = await readArtifact(fixture.main, {workId, taskId, artifactId: "review"});
        expect(snap.latest?.files).toContain(posterRel);
    }, 30_000);

    test("CLI 命令 nbdev artifact freeze（无 Lab 画布产物）与 nbdev artifact close --freeze 正常执行并返回合法外壳", async () => {
        const fixture = await createFixture("poster-freeze-cli");
        const created = await fixture.cli(["work", "new", "beta", "--title", "Beta", "--goal", "目标", "--task", "check", "--as", "bot", "--json"]);
        expect(created.exitCode).toBe(0);
        const {workId, taskId} = (JSON.parse(created.stdout) as {data: {workId: string; taskId: string}}).data;
        const artDir = join(fixture.main, `.agents/works/${workId}/tasks/${taskId}/artifacts/review`);
        await mkdir(artDir, {recursive: true});
        await writeFile(
            join(artDir, "index.html"),
            `<!doctype html><title>纯文字评审</title>
            <section data-nbdev-question="q1" data-nbdev-type="confirm" data-nbdev-text-only><h2>确认吗</h2></section>`,
        );
        expect((await fixture.cli(["artifact", "publish", workId, taskId, "review", "--kind", "review", "--as", "bot", "--json"])).exitCode).toBe(0);

        const freezeRes = await fixture.cli(["artifact", "freeze", workId, taskId, "--as", "bot", "--json"]);
        expect(freezeRes.exitCode).toBe(0);
        const freezeJson = JSON.parse(freezeRes.stdout) as {schema: string; ok: boolean; data: {items: Array<{artifactId: string; embedsFound: number}>}};
        expect([freezeJson.schema, freezeJson.ok, freezeJson.data.items[0]?.embedsFound]).toEqual(["nbdev.artifact-freeze/v1", true, 0]);

        const closeRes = await fixture.cli(["artifact", "close", workId, taskId, "review", "--freeze", "--as", "bot", "--json"]);
        expect(closeRes.exitCode).toBe(0);
        const closeJson = JSON.parse(closeRes.stdout) as {schema: string; ok: boolean; data: {version: number}};
        expect([closeJson.schema, closeJson.ok, closeJson.data.version]).toEqual(["nbdev.artifact-close/v1", true, 2]);
    }, 30_000);
});
