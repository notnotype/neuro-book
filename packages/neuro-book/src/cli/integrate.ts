/**
 * `nbook integrate <claude|codex>`（docs/specs/runtime/cli.md 输出 24）：把随应用包的 Skill 装进外部 Agent 的 Skill 目录，
 * 让它知道怎样用 `nbook` 读写作品。不要求实例在运行，不读状态根。
 */

import {existsSync} from "node:fs";
import {join} from "node:path";

import {packageRootOf} from "nbook/backend/package-root";

import {CliFailure} from "./output";
import type {Output} from "./output";
import {installSkill, SKILL_NAME, SkillInstallError, skillTarget} from "./skill-install";
import type {SkillAgent} from "./skill-install";

/** Skill 在应用包里的位置（相对包根的各段）：`scripts/pack-app.ts` 把它原样复制进包，从源码运行时读同一个位置。 */
export const AGENT_SKILL_DIRECTORY = ["agent-skill", SKILL_NAME] as const;

/** `from` 是起点目录（缺省本模块所在目录；打包后是 `<包>/server/`），测试用它模拟安装布局。 */
export function locateAgentSkill(from: string = import.meta.dir): string | null {
    const root = packageRootOf(from);
    if (root === null) return null;
    const candidate = join(root, ...AGENT_SKILL_DIRECTORY);
    return existsSync(join(candidate, "SKILL.md")) ? candidate : null;
}

export const INTEGRATE_AGENTS: readonly SkillAgent[] = ["claude", "codex"];

export interface IntegrateOptions {
    readonly agent: string;
    readonly dir?: string;
    readonly force: boolean;
}

/** 安装函数的错误到命令行码：目标的问题是用法类（以 2 退出），写不进去是失败（以 1 退出）。 */
const EXIT: Record<SkillInstallError["code"], 1 | 2> = {"skill-exists": 2, "skill-target-invalid": 2, "skill-install-failed": 1};

export async function integrate(context: {readonly output: Output}, options: IntegrateOptions): Promise<void> {
    const {output} = context;
    const agent = INTEGRATE_AGENTS.find((each) => each === options.agent);
    if (agent === undefined) throw new CliFailure("usage", {zh: `不认识的 Agent ${options.agent}；可用的：${INTEGRATE_AGENTS.join("、")}`, en: `Unknown Agent ${options.agent}; available: ${INTEGRATE_AGENTS.join(", ")}`}, 2);
    const source = locateAgentSkill();
    if (source === null) throw new CliFailure("skill-install-failed", {zh: "找不到随应用包的 Skill（agent-skill/neuro-book）；装的应用包不完整，重装 NeuroBook", en: "The bundled Skill (agent-skill/neuro-book) is missing; the package is incomplete, reinstall NeuroBook"}, 1);
    try {
        const target = skillTarget({agent, dir: options.dir});
        const {state, leftover} = await installSkill(source, target, options.force);
        const text = {installed: `已装好 Skill：${target}`, unchanged: `Skill 已是最新：${target}`, replaced: `已换成随包的 Skill：${target}`}[state];
        const note = leftover === undefined ? "" : `\n旧目录没能删掉（${leftover.code}），留在 ${leftover.path}，确认后手动删除`;
        output.result(`${text}${note}`, {path: target, state, ...(leftover === undefined ? {} : {leftover})});
    } catch (error) {
        if (error instanceof SkillInstallError) throw new CliFailure(error.code, {zh: error.text, en: error.message}, EXIT[error.code]);
        throw error;
    }
}
