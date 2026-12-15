/**
 * 内置检查“身份与登记”（docs/specs/runtime/projects.md 输出 27）：作品目录里的身份文件 `.nbook/project.json` 是否合法，
 * 与登记表对不对得上。只读；问题都不可修：身份文件是作品的身份，不由检查改写（重新登记用 `project_add`）。
 */

import {identityFromText} from "nbook/server/projects/identity";
import type {CheckImplementation, CheckIssue} from "nbook/plugins/projects/shared/check";

export const IDENTITY_CHECK_ID = "nbook.projects.identity";
export const IDENTITY_CHECK_DECLARATION = {title: "身份与登记", description: "作品的身份文件是否合法，与登记表是否对得上"} as const;

const IDENTITY_PATH = ".nbook/project.json";

const issue = (code: string, severity: CheckIssue["severity"], message: string): CheckIssue => ({code, path: IDENTITY_PATH, severity, message, fixable: false});

export const identityCheck: CheckImplementation = {
    run: async ({files, project}) => {
        const present = await files.stat(IDENTITY_PATH);
        if (present === null) {
            // 没登记的目录本来可以没有身份文件（登记时才建）：只提示；登记过的作品没有它是错。
            return project === null
                ? [{code: "not-registered", path: "", severity: "info", message: "目录没有登记为作品，没有身份文件；要让 NeuroBook 管它用 nbook project add 登记", fixable: false}]
                : [issue("identity-missing", "error", "已登记的作品没有身份文件；用 project_add 重新登记这个目录会重建它")];
        }
        const text = present.kind === "file" ? await files.read(IDENTITY_PATH) : null;
        if (text === null) return [issue("identity-invalid", "error", "身份文件读不出来（不是普通文件、不是 UTF-8 文本或太大）")];
        const identity = identityFromText(text);
        if (identity.status === "invalid") return [issue("identity-invalid", "error", identity.detail)];
        if (identity.status === "missing") return [issue("identity-missing", "error", "身份文件是空的")];
        const found: CheckIssue[] = identity.problems.map((problem) => issue("identity-metadata", "warning", `作品信息的 ${problem.field} 不合规，按没写处理：${problem.detail}`));
        if (project === null) found.push({code: "not-registered", path: "", severity: "info", message: "目录没有登记为作品；要让 NeuroBook 管它用 nbook project add 登记", fixable: false});
        else if (identity.id !== project.id) found.push(issue("identity-mismatch", "error", `身份文件的 id（${identity.id}）与登记表里这本作品的 id（${project.id}）不一致`));
        return found;
    },
};
