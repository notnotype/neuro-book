/**
 * Skill 的安装函数（docs/specs/runtime/cli.md 输出 24，规则同 docs/specs/story/cli-skill.md 输出 16、17）：把随包的 Skill
 * 目录装进外部 Agent 的 Skill 目录。
 *
 * 与 `packages/nb-story/src/cli/skill.ts` 里的同名函数是两份：应用不依赖 nb-story（它会带进 openai、clack 等整包），
 * 抽成独立小包又要多发一个 npm 包。改这里时那边跟着改；两份的行为由 `packages/neuro-book-test-support/src/skill-install-cases.ts`
 * 的共用场景表守住，两边的测试各跑一遍。
 *
 * 不装半份：先把内容写进目标旁边的临时目录，写完再改名到目标位置；替换时先把旧目录改名让开，新目录就位后才删旧的。
 * 临时目录与目标在同一个父目录下，改名不跨文件系统。新目录就位是提交点：之前任何一步失败，目标保持原样；之后删旧
 * 目录失败（例如里面有不可写的子目录），替换照样算成功，留下的旧目录路径交给调用方。
 */

import {randomUUID} from "node:crypto";
import {cp, lstat, mkdir, readdir, readFile, rename, rm} from "node:fs/promises";
import {dirname, isAbsolute, join, relative, resolve} from "node:path";

/** 装出来的目录名；也是 Skill 的 `name`。 */
export const SKILL_NAME = "neuro-book";

/** 外部 Agent 的用户级 Skill 目录（相对用户目录）。Codex 读 `~/.agents/skills`（它的文档，2026-10-24 查）。 */
export const AGENT_SKILL_DIRS = {claude: [".claude", "skills"], codex: [".agents", "skills"]} as const;
export type SkillAgent = keyof typeof AGENT_SKILL_DIRS;

export type InstallState = "installed" | "unchanged" | "replaced";

export interface InstallResult {
    state: InstallState;
    /** 替换后没能删掉的旧目录与删除时的系统错误码；删掉了就没有。 */
    leftover?: {path: string; code: string};
}

export type SkillErrorCode = "skill-exists" | "skill-target-invalid" | "skill-install-failed";

export class SkillInstallError extends Error {
    /** 给人看的中文；`message` 是英文的开发诊断。 */
    readonly text: string;

    constructor(
        readonly code: SkillErrorCode,
        text: {readonly zh: string; readonly en: string},
    ) {
        super(text.en);
        this.text = text.zh;
        this.name = "SkillInstallError";
    }
}

/**
 * 目标目录：`--dir` 优先，否则按 Agent 放进用户目录下的约定位置。用户目录在 Windows 上是 USERPROFILE（Claude Code
 * 与 Codex 在 Windows 上都按它找 `.claude`、`.agents`），其余平台是 HOME。为空或是相对路径时报错，不去猜：拼出来的
 * 相对路径会装进当前目录；Bun 的 `os.homedir()` 与 `os.userInfo().homedir` 也只是读这两个变量，没有可靠的后备。
 */
export function skillTarget(options: {agent?: SkillAgent; dir?: string; home?: string}): string {
    if (options.dir !== undefined) return join(resolve(options.dir), SKILL_NAME);
    const variable = process.platform === "win32" ? "USERPROFILE" : "HOME";
    const home = options.home ?? process.env[variable] ?? "";
    if (!isAbsolute(home)) throw new SkillInstallError("skill-install-failed", {
        zh: `${variable} 不是绝对路径（${home === "" ? "空" : home}），找不到用户级 Skill 目录；设好 ${variable}，或用 --dir 指定目录`,
        en: `${variable} is not an absolute path (${home === "" ? "empty" : home}); set it or use --dir`,
    });
    return join(home, ...AGENT_SKILL_DIRS[options.agent ?? "claude"], SKILL_NAME);
}

export async function installSkill(source: string, target: string, force: boolean): Promise<InstallResult> {
    const parent = dirname(target);
    const staging = join(parent, `.${SKILL_NAME}-skill-${randomUUID()}`);
    try {
        const existing = await targetKind(target);
        if (existing === "invalid") throw new SkillInstallError("skill-target-invalid", {zh: `${target} 是符号链接或文件，不是 Skill 目录；不跟随、不覆盖`, en: `${target} is a symbolic link or a file, not a Skill directory; it is neither followed nor overwritten`});
        if (existing === "directory") {
            if (await sameTree(source, target)) return {state: "unchanged"};
            if (!force) throw new SkillInstallError("skill-exists", {zh: `${target} 已存在且内容不同；加 --force 换成随包的内容（目录里多出的文件会被删掉）`, en: `${target} exists with different content; --force replaces it with the bundled one`});
        }
        await mkdir(parent, {recursive: true});
        await cp(source, staging, {recursive: true, errorOnExist: true, force: false});
        if (existing === "absent") {
            await rename(staging, target);
            return {state: "installed"};
        }
        const previous = join(parent, `.${SKILL_NAME}-skill-old-${randomUUID()}`);
        await rename(target, previous);
        try {
            await rename(staging, target);
        } catch (error) {
            // 新目录没能就位：把旧目录放回去，目标保持原样。
            await rename(previous, target);
            throw error;
        }
        try {
            await rm(previous, {recursive: true, force: true});
            return {state: "replaced"};
        } catch (error) {
            // 已经过了提交点：目标是新内容，只是旧目录没删干净。rm 可能删掉了一部分，所以不再尝试放回去。
            return {state: "replaced", leftover: {path: previous, code: (error as NodeJS.ErrnoException).code ?? "unknown"}};
        }
    } catch (error) {
        await rm(staging, {recursive: true, force: true});
        if (error instanceof SkillInstallError) throw error;
        const code = (error as NodeJS.ErrnoException).code ?? "unknown";
        throw new SkillInstallError("skill-install-failed", {zh: `装到 ${target} 失败（${code}）：${(error as Error).message}`, en: `Installing to ${target} failed (${code}): ${(error as Error).message}`});
    }
}

async function targetKind(target: string): Promise<"absent" | "directory" | "invalid"> {
    try {
        const stats = await lstat(target);
        return stats.isDirectory() ? "directory" : "invalid";
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return "absent";
        throw new SkillInstallError("skill-install-failed", {
            zh: `读不了 ${target}（${(error as NodeJS.ErrnoException).code ?? "unknown"}）`,
            en: `Cannot read ${target} (${(error as NodeJS.ErrnoException).code ?? "unknown"})`,
        });
    }
}

/** 两边的文件集合与每个文件的字节都相同。目录里的符号链接等非普通文件算不同。 */
async function sameTree(left: string, right: string): Promise<boolean> {
    const [leftFiles, rightFiles] = await Promise.all([listFiles(left), listFiles(right)]);
    if (leftFiles === null || rightFiles === null || leftFiles.length !== rightFiles.length) return false;
    for (let index = 0; index < leftFiles.length; index += 1) {
        const file = leftFiles[index] as string;
        if (file !== rightFiles[index]) return false;
        const [a, b] = await Promise.all([readFile(join(left, file)), readFile(join(right, file))]);
        if (!a.equals(b)) return false;
    }
    return true;
}

async function listFiles(root: string): Promise<string[] | null> {
    const files: string[] = [];
    for (const entry of await readdir(root, {recursive: true, withFileTypes: true})) {
        if (entry.isDirectory()) continue;
        if (!entry.isFile()) return null;
        files.push(relative(root, join(entry.parentPath, entry.name)));
    }
    return files.sort();
}
