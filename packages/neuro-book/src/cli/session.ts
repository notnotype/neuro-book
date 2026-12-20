/**
 * `nbook session`、`context`、`path`（docs/specs/runtime/cli.md 输出 22）：外部会话本身与资源地址。三者都先建立（或核对）外部会话，
 * 用完就关连接；会话不带对话，不打开任何界面（agent.external 的外部会话）。
 */

import {unwrap, openExternalSession} from "./external";
import type {ExternalContext, ExternalFlags} from "./external";
import {CliFailure} from "./output";

const CONTRACT = "nbook.agent/external";

export async function showSession(context: ExternalContext, flags: ExternalFlags): Promise<void> {
    const held = await openExternalSession(context, flags);
    held.connection.close();
    const project = held.project === null ? "没有绑定作品" : `${held.project.name}（${held.project.id}）${held.project.path}`;
    context.output.result(`会话：${held.session}\n作品：${project}\n新建：${held.created ? "是" : "否"}`, {session: held.session, project: held.project, created: held.created});
}

export async function showContext(context: ExternalContext, flags: ExternalFlags): Promise<void> {
    const held = await openExternalSession(context, flags);
    try {
        const value = unwrap(await held.external.context({session: held.session}), CONTRACT);
        const lines: string[] = [];
        lines.push(value.project === null ? "作品：没有绑定作品（加 --project，或在作品目录里运行）" : `作品：${value.project.name}（${value.project.id}）\n作品目录：${value.project.path}`);
        lines.push("", "地址对照：NeuroBook 里的 Agent 看到 project://、user:// 这样的地址，在这里用 nbook path <地址> 换成本机路径；正文与文件直接用你自己的文件工具改。");
        if (value.project !== null) lines.push(`  project:// = ${value.project.path}`);
        lines.push("", "规则文件：");
        for (const rule of value.rules) {
            lines.push(`  ${rule.address}${rule.exists ? ` → ${rule.path ?? ""}` : "（不存在）"}`);
        }
        for (const rule of value.rules) {
            if (rule.text !== undefined) lines.push("", `--- ${rule.address} ---`, rule.text.trimEnd());
        }
        lines.push("", "--- 工作指引 ---", value.guide.work.trimEnd(), "", "--- 写作指引 ---", value.guide.writing.trimEnd());
        context.output.result(lines.join("\n"), {session: held.session, project: value.project, rules: value.rules, guide: value.guide});
    } finally {
        held.connection.close();
    }
}

export async function showPath(context: ExternalContext, flags: ExternalFlags, address: string): Promise<void> {
    if (address.trim() === "") throw new CliFailure("usage", {zh: "地址不能为空", en: "The address must not be empty"}, 2);
    const held = await openExternalSession(context, flags);
    try {
        const value = unwrap(await held.external.resolve({session: held.session, address}), CONTRACT);
        context.output.result(value.path, {session: held.session, address, path: value.path});
    } finally {
        held.connection.close();
    }
}
