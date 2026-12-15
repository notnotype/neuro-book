/**
 * Skill 安装与随包的 Skill（docs/specs/runtime/cli.md 输出 24、验收 16）：安装函数跑与 nb-story 共用的场景表（真实文件系统），
 * 随包 Skill 的头字段与正文要点按文本核对。命令行的包装（退出码、失败码、`--dir`）由 `cli.test.ts` 的“nbook integrate”经真实进程验证。
 */

import {afterEach, describe, expect, it} from "bun:test";
import {chmod, readdir, readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {skillInstallCases} from "@notnotype/neuro-book-test-support/skill-install-cases";
import type {SkillInstallSubject} from "@notnotype/neuro-book-test-support/skill-install-cases";

import {AGENT_SKILL_DIRECTORY, locateAgentSkill} from "./integrate";
import {installSkill, SKILL_NAME, SkillInstallError, skillTarget} from "./skill-install";

const SOURCE = join(import.meta.dir, "..", "..", ...AGENT_SKILL_DIRECTORY);

const subject: SkillInstallSubject = {
    skillName: SKILL_NAME,
    source: SOURCE,
    installSkill,
    skillTarget,
    failureOf: (error) => {
        if (!(error instanceof SkillInstallError)) return undefined;
        return {"skill-exists": "exists", "skill-target-invalid": "target-invalid", "skill-install-failed": "failed"}[error.code] as "exists" | "target-invalid" | "failed";
    },
};

const roots: string[] = [];

afterEach(async () => {
    for (const root of roots.splice(0)) {
        await chmod(root, 0o700).catch(() => undefined);
        await rm(root, {recursive: true, force: true});
    }
});

describe("安装函数（与 nb-story 共用的场景表）", () => {
    for (const scenario of skillInstallCases) {
        it(scenario.name, async () => {
            const root = await createTestTmpRoot("nbook-skill-install", "skill-install-test");
            roots.push(root);
            await scenario.run(subject, root);
        });
    }
});

describe("随包的 Skill", () => {
    async function skillText(): Promise<string> {
        return readFile(join(SOURCE, "SKILL.md"), "utf8");
    }

    /** 头字段（两条 `---` 之间）逐行拆成键值；Skill 的头字段都是单行。 */
    function frontmatter(text: string): Record<string, string> {
        const header = /^---\n([\s\S]*?)\n---\n/u.exec(text)?.[1] ?? "";
        return Object.fromEntries(header.split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]));
    }

    it("输出 24：头字段只有 name 与 description，description 写明触发的场合", async () => {
        const header = frontmatter(await skillText());

        expect(Object.keys(header).sort()).toEqual(["description", "name"]);
        expect(header.name).toBe(SKILL_NAME);
        for (const word of ["NeuroBook", "nbook", "小说", "作品", "设定", "剧情", "章节", "写作工作区", ".nbook/"]) expect(header.description).toContain(word);
    });

    it("输出 24：正文教外部 Agent 先看 status 与 context、参数走标准输入、不确定的结果先读回、桌面更新稍后重试、改文件后检查作品", async () => {
        const text = await skillText();

        for (const phrase of ["nbook status", "nbook context", "--args-file -", "unknown-outcome", "exists", "request-id-reused", "--call-id", "desktop-updating", "nbook project check", "nbook tool list", "nbook path", "审批"]) {
            expect(text).toContain(phrase);
        }
        // PowerShell 会吞掉 JSON 的引号：给出管道写法。
        expect(text).toContain("powershell");
    });

    it("输出 24：工具清单不抄进 Skill，整份文本里出现的工具名只有 canon_read 一例", async () => {
        const files = (await readdir(SOURCE, {recursive: true})).filter((name) => name.endsWith(".md"));
        const names = new Set<string>();
        for (const file of files) for (const match of (await readFile(join(SOURCE, file), "utf8")).matchAll(/\b[a-z]+_[a-z_]+\b/gu)) names.add(match[0]);

        expect(files.sort()).toEqual(["SKILL.md", "references/cli.md"]);
        expect([...names]).toEqual(["canon_read"]);
    });

    it("按安装位置的约定找得到：从包根下任何一层往上都定位到同一个目录", () => {
        expect(locateAgentSkill(join(import.meta.dir))).toBe(SOURCE);
        expect(locateAgentSkill(join(SOURCE, "references"))).toBe(SOURCE);
    });
});
