/**
 * `nbook docs [<地址>]`（docs/specs/runtime/cli.md 输出 22）：读 `docs://` 下的产品文档，不给地址时列目录。直接经 `nbook.files/schemes`
 * 的 `list`、`read`：文档不属于哪个会话，不必建外部会话。地址指向目录时列出，指向文件时打印正文。
 */

import {schemesFilesContract} from "nbook/plugins/files/shared/contracts";

import {connectInstance, routed} from "./instance";
import type {InstanceContext} from "./instance";
import {CliFailure} from "./output";

const CONTRACT = schemesFilesContract.id;
const SCHEME = "docs";

/** `docs://agent/x.md`、`agent/x.md`、`docs://` 都认；别的地址方案是用法错误。 */
function docsPath(address: string | undefined): string {
    if (address === undefined) return "";
    const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(.*)$/u.exec(address);
    if (match !== null && match[1] !== SCHEME) throw new CliFailure("usage", {zh: `nbook docs 只读 docs:// 下的文档，收到 ${address}`, en: `nbook docs only reads docs:// addresses, got ${address}`}, 2);
    return (match === null ? address : match[2]!).replace(/^\/+|\/+$/gu, "");
}

export async function showDocs(context: InstanceContext, address: string | undefined): Promise<void> {
    const path = docsPath(address);
    const connection = await connectInstance(context);
    try {
        const files = connection.use(schemesFilesContract);
        const listed = routed(await files.list({scheme: SCHEME, path}), CONTRACT);
        if (listed.ok) {
            const {value} = listed;
            if ("kind" in value) {
                const rows = value.entries.map((entry) => `${entry.address}${entry.title === undefined ? "" : `  ${entry.title}`}`);
                context.output.result([value.description, ...rows].join("\n"), {address: `docs://${path}`, description: value.description, entries: value.entries});
            } else {
                const rows = value.entries.map((entry) => `docs://${path === "" ? "" : `${path}/`}${entry.name}${entry.kind === "directory" ? "/" : ""}${entry.title === undefined ? "" : `  ${entry.title}`}`);
                context.output.result(rows.join("\n"), {address: `docs://${path}`, entries: value.entries});
            }
            return;
        }
        // 不是目录就当文件读；别的失败（找不到、不许读）照原因交出。
        if (listed.code !== "not-a-directory") throw docsFailure(listed.code, `docs://${path}`, listed.detail);
        const read = routed(await files.read({scheme: SCHEME, path}), CONTRACT);
        if (!read.ok) throw docsFailure(read.code, `docs://${path}`, read.detail);
        context.output.result(read.value.text, {address: `docs://${path}`, text: read.value.text});
    } finally {
        connection.close();
    }
}

function docsFailure(code: string, address: string, detail: unknown): CliFailure {
    const why = typeof detail === "object" && detail !== null && "detail" in detail ? String((detail as {detail: unknown}).detail) : null;
    const hint = code === "not-found" ? "；运行 nbook docs 看有哪些文档" : "";
    return new CliFailure(code, {zh: `读不了 ${address}（${code}）${why === null ? "" : `：${why}`}${hint}`, en: `Cannot read ${address} (${code})${why === null ? "" : `: ${why}`}${code === "not-found" ? "; run nbook docs to list the documents" : ""}`}, 1, {address});
}
