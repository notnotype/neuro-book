/**
 * Skill 安装的共用场景表：`nbstory skill install`（`packages/nb-story/src/cli/skill.ts`）与 `nbook integrate`
 * （`packages/neuro-book/src/cli/skill-install.ts`）各有一份安装函数，两份函数是复制关系（改一处另一处跟着改），
 * 行为由两边测试各跑一遍这张表守住（docs/specs/story/cli-skill.md 输出 16、17；docs/specs/runtime/cli.md 输出 24）。
 *
 * 场景只经 `SkillInstallSubject` 的三个函数与真实文件系统交互，不依赖命令行的包装、错误码拼写与退出码（两边不同，
 * 各自的测试另验）。每个场景自己在 `root`（调用方给的空临时目录）里摆放文件，用 `node:assert` 断言，bun 与 vitest 下都能跑；
 * 改过权限的目录在场景结束前恢复，`root` 由调用方删除。
 */

import assert from "node:assert/strict";
import {chmod, lstat, mkdir, readdir, readFile, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

/** 安装失败的中立类别：两边的错误码拼写不同（`skill_exists` 与 `skill-exists`），场景只看类别。 */
export type SkillInstallFailure = "exists" | "target-invalid" | "failed";

export interface SkillInstallSubject {
    /** Skill 的目录名，也是目标路径的最后一段（`nbstory`、`neuro-book`）。 */
    readonly skillName: string;
    /** 随包的 Skill 目录。 */
    readonly source: string;
    installSkill(source: string, target: string, force: boolean): Promise<{state: "installed" | "unchanged" | "replaced"; leftover?: {path: string; code: string}}>;
    skillTarget(options: {agent?: "claude" | "codex"; dir?: string; home?: string}): string;
    /** 把安装抛出的错误换成中立类别；不是 Skill 安装自己的错误时给 `undefined`（场景会因此失败）。 */
    failureOf(error: unknown): SkillInstallFailure | undefined;
}

export interface SkillInstallCase {
    readonly name: string;
    run(subject: SkillInstallSubject, root: string): Promise<void>;
}

async function failureOf(subject: SkillInstallSubject, action: () => unknown): Promise<{failure: SkillInstallFailure; message: string}> {
    try {
        await action();
    } catch (error) {
        const failure = subject.failureOf(error);
        assert.notEqual(failure, undefined, `不是 Skill 安装的错误：${String(error)}`);
        return {failure: failure as SkillInstallFailure, message: (error as Error).message};
    }
    throw new assert.AssertionError({message: "应该失败，却成功了"});
}

/** 目录里的文件（相对路径，含子目录里的）与内容；用来比较两棵目录树。 */
async function snapshot(directory: string): Promise<Record<string, string>> {
    const files: Record<string, string> = {};
    for (const entry of await readdir(directory, {recursive: true, withFileTypes: true})) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        files[path.slice(directory.length + 1)] = await readFile(path, "utf8");
    }
    return files;
}

async function assertSameAsSource(subject: SkillInstallSubject, target: string): Promise<void> {
    assert.deepEqual(await snapshot(target), await snapshot(subject.source));
}

/** 在 `directory` 下放 `SKILL.md`，建出一个“用户改过的”已装 Skill。 */
async function writeInstalled(directory: string, text: string): Promise<void> {
    await mkdir(directory, {recursive: true});
    await writeFile(join(directory, "SKILL.md"), text);
}

export const skillInstallCases: readonly SkillInstallCase[] = [
    {
        name: "目标不存在：装好且与随包一致；再装一次什么都不写，父目录里只有这一个目录",
        async run(subject, root) {
            const target = join(root, "skills", "nested", subject.skillName);

            assert.equal((await subject.installSkill(subject.source, target, false)).state, "installed");
            await assertSameAsSource(subject, target);
            assert.deepEqual(await readdir(join(root, "skills", "nested")), [subject.skillName]);

            assert.deepEqual(await subject.installSkill(subject.source, target, false), {state: "unchanged"});
            assert.deepEqual(await readdir(join(root, "skills", "nested")), [subject.skillName]);
        },
    },
    {
        name: "目标内容不同：不带 force 拒绝且不动它；带了换成随包的，多出的文件删掉，不留临时目录",
        async run(subject, root) {
            const parent = join(root, "skills");
            const target = join(parent, subject.skillName);
            await writeInstalled(target, "我自己改过\n");
            await writeFile(join(target, "notes.md"), "多出来的\n");

            assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, target, false))).failure, "exists");
            assert.equal(await readFile(join(target, "SKILL.md"), "utf8"), "我自己改过\n");
            assert.deepEqual((await readdir(parent)).sort(), [subject.skillName]);

            assert.deepEqual(await subject.installSkill(subject.source, target, true), {state: "replaced"});
            await assertSameAsSource(subject, target);
            assert.deepEqual(await readdir(parent), [subject.skillName]);
        },
    },
    {
        name: "目标只是多了一个文件也算不同：不带 force 拒绝",
        async run(subject, root) {
            const target = join(root, subject.skillName);
            await subject.installSkill(subject.source, target, false);
            await writeFile(join(target, "extra.md"), "用户加的\n");

            assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, target, false))).failure, "exists");
            assert.equal(await readFile(join(target, "extra.md"), "utf8"), "用户加的\n");
        },
    },
    {
        name: "目标位置：缺省 Claude Code，codex 在 ~/.agents/skills，--dir 在 <目录>/<名字>（相对路径按当前目录解析）",
        async run(subject, root) {
            assert.equal(subject.skillTarget({home: root}), join(root, ".claude", "skills", subject.skillName));
            assert.equal(subject.skillTarget({agent: "claude", home: root}), join(root, ".claude", "skills", subject.skillName));
            assert.equal(subject.skillTarget({agent: "codex", home: root}), join(root, ".agents", "skills", subject.skillName));
            assert.equal(subject.skillTarget({dir: join(root, "custom")}), join(root, "custom", subject.skillName));
            assert.equal(subject.skillTarget({dir: "relative-skills"}), join(process.cwd(), "relative-skills", subject.skillName));
            // --dir 优先：同时有用户目录时不看它。
            assert.equal(subject.skillTarget({dir: join(root, "custom"), home: join(root, "other")}), join(root, "custom", subject.skillName));
        },
    },
    {
        name: "用户目录为空或是相对路径又没给 --dir：失败并提示 --dir，不装进当前目录",
        async run(subject) {
            for (const home of ["", "relative-home"]) {
                const {failure, message} = await failureOf(subject, () => subject.skillTarget({home}));
                assert.equal(failure, "failed");
                assert.match(message, /--dir/u);
            }
        },
    },
    {
        name: "目标是符号链接或普通文件：拒绝，不跟随、不覆盖，带 force 也一样",
        async run(subject, root) {
            const real = join(root, "real");
            await mkdir(real);
            await mkdir(join(root, "link-parent"));
            await symlink(real, join(root, "link-parent", subject.skillName));
            await mkdir(join(root, "file-parent"));
            await writeFile(join(root, "file-parent", subject.skillName), "文件\n");

            for (const force of [false, true]) {
                assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, join(root, "link-parent", subject.skillName), force))).failure, "target-invalid");
                assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, join(root, "file-parent", subject.skillName), force))).failure, "target-invalid");
            }
            assert.deepEqual(await readdir(real), []);
            assert.equal((await lstat(join(root, "link-parent", subject.skillName))).isSymbolicLink(), true);
            assert.equal(await readFile(join(root, "file-parent", subject.skillName), "utf8"), "文件\n");
        },
    },
    {
        name: "目标读不了：失败，目标不动",
        async run(subject, root) {
            const target = join(root, subject.skillName);
            await writeInstalled(target, "旧的\n");
            await chmod(target, 0o000);
            try {
                assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, target, true))).failure, "failed");
            } finally {
                await chmod(target, 0o700);
            }
            assert.equal(await readFile(join(target, "SKILL.md"), "utf8"), "旧的\n");
        },
    },
    {
        name: "新目录就位后删旧目录失败：替换算成功，leftover 给出留下的旧目录（在目标旁边）与系统错误码",
        async run(subject, root) {
            const target = join(root, subject.skillName);
            await mkdir(join(target, "local"), {recursive: true});
            await writeFile(join(target, "local", "note.md"), "删不掉\n");
            await chmod(join(target, "local"), 0o500);

            const result = await subject.installSkill(subject.source, target, true);
            if (result.leftover !== undefined) await chmod(join(result.leftover.path, "local"), 0o700);

            assert.equal(result.state, "replaced");
            await assertSameAsSource(subject, target);
            assert.ok(result.leftover !== undefined, "应该留下旧目录");
            assert.ok(result.leftover.path.startsWith(join(root, `.${subject.skillName}-skill-old-`)), result.leftover.path);
            assert.notEqual(result.leftover.code, "");
            assert.equal(await readFile(join(result.leftover.path, "local", "note.md"), "utf8"), "删不掉\n");
        },
    },
    {
        name: "写不进去：失败，目标保持原样（原来没有的仍然没有，原来有的不变），不留临时目录",
        async run(subject, root) {
            const empty = join(root, "empty");
            const existing = join(root, "existing");
            await mkdir(empty);
            await writeInstalled(join(existing, subject.skillName), "旧的\n");
            await chmod(empty, 0o500);
            await chmod(existing, 0o500);
            try {
                assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, join(empty, subject.skillName), false))).failure, "failed");
                assert.equal((await failureOf(subject, () => subject.installSkill(subject.source, join(existing, subject.skillName), true))).failure, "failed");
            } finally {
                await chmod(empty, 0o700);
                await chmod(existing, 0o700);
            }
            assert.deepEqual(await readdir(empty), []);
            assert.deepEqual(await readdir(existing), [subject.skillName]);
            assert.equal(await readFile(join(existing, subject.skillName, "SKILL.md"), "utf8"), "旧的\n");
        },
    },
];
