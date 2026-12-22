/**
 * `write`（docs/specs/agent/builtin-tools.md 输出 9）：整份写入，自动建上级目录，不核对基线（照 code agent 的做法）；只有几个会话共用的根
 * 例外，覆盖前核对会话见过的内容。核对放在工具里而不放在拦截或审批里：那两处之后还可能等用户批准，核对过的内容会过时。
 */

import {hashlineFormatHeader} from "@oh-my-pi/pi-natives";

import type {ToolResult} from "../../kernel/contracts.js";
import {failed, failure, globalAddress, shown} from "../files/index.js";
import type {SessionFiles, WriteExpect} from "../files/index.js";
import {relativeInside} from "../files/inside.js";
import type {SeenFiles, SessionEditStores} from "./snapshot.js";
import type {KitToolDeclaration, KitToolImplementation} from "./types.js";

export const writeDeclaration = (pathParameter: string): KitToolDeclaration => ({
    description: "把内容整份写进一个资源地址：不存在就新建（上级目录自动建好），存在就覆盖。写完可以直接用结果里的行锚改。",
    parameters: {
        type: "object",
        properties: {
            path: {type: "string", description: pathParameter},
            content: {type: "string", description: "文件的全部内容"},
        },
        required: ["path", "content"],
    },
    version: "1",
    concurrency: "exclusive",
    effect: "write",
});

const changedElsewhere = (address: string): ToolResult => failed("stale-write", `stale-write: ${address} 在别处改过了，什么都没有写：先 read 再改，或用 edit`);
const notSeen = (address: string): ToolResult => failed("stale-write", `stale-write: ${address} 已经有内容，这个会话还没读过它现在的样子，什么都没有写：先 read 再改，或用 edit`);

/** 目标的真实位置在某个共用的根下。定位不到的根不算：它不在时，下面也不会有已存在的文件。 */
async function inShared(files: SessionFiles, path: string, signal: AbortSignal): Promise<boolean> {
    for (const root of files.layout.sharedWrites ?? []) {
        const located = await files.readPath(root, {signal});
        if (located.ok && relativeInside(located.value.path, path) !== null) return true;
    }
    return false;
}

/**
 * 与任何内容都对不上的基线。会话见过的已经过时的，也照常去写、由写入接口拒绝：不让写的位置先得它自己的码（例如 `permission-denied`），
 * 不会叫模型去读一遍再写一次。
 */
const NEVER: WriteExpect = {hash: ""};

interface Check {
    readonly expect: WriteExpect;
    /** 写入得 `conflict` 时交给模型的失败；`expect` 是 `any` 时用不到。 */
    readonly stale: (address: string) => ToolResult;
}
const UNCHECKED: Check = {expect: "any", stale: changedElsewhere};

/** 这次写该核对什么。不在共用的根下时不核对；在的话已有的文件要与会话见过的一样，不在的只许新建（几个会话可能同时建它）。 */
async function checkOf(files: SessionFiles, seen: SeenFiles, address: string, signal: AbortSignal): Promise<Check> {
    const roots = files.layout.sharedWrites ?? [];
    if (roots.length === 0) return UNCHECKED;
    const located = await files.readPath(address, {signal});
    if (!located.ok) {
        // 还不存在的只能按地址判；别的失败留给写入自己报。
        const named = roots.some((root) => {
            const expanded = files.expand(root);
            return expanded.ok && address.startsWith(expanded.address.endsWith("/") ? expanded.address : `${expanded.address}/`);
        });
        return named && located.code === "not-found" ? {expect: "absent", stale: changedElsewhere} : UNCHECKED;
    }
    const {path, kind} = located.value;
    if (kind !== "file" || !(await inShared(files, path, signal))) return UNCHECKED;
    const current = await files.read(address, {signal});
    if (current.ok && seen.matches(path, current.value.bytes)) return {expect: current.value.baseline, stale: changedElsewhere};
    // 定位之后被删掉了：同不存在。
    if (!current.ok && current.code === "not-found") return {expect: "absent", stale: changedElsewhere};
    return {expect: NEVER, stale: seen.has(path) ? changedElsewhere : notSeen};
}

export function writeTool(stores: SessionEditStores): KitToolImplementation {
    return {
        subjects: (args) => [{kind: "path", access: "write", address: args.path as string}],
        create: (context, {files}) => {
            const held = stores.acquire(context.sessionId);
            return {
                dispose: () => held.release(),
                execute: async (args, call) => {
                    const expanded = globalAddress(files, args.path as string);
                    if (!expanded.ok) return expanded.failure;
                    const {address} = expanded;
                    const content = args.content as string;
                    const check = await checkOf(files, held.seen, address, call.signal);
                    const saved = await files.call(call).write(address, content, {expect: check.expect, createParents: true});
                    if (!saved.ok) return check.expect !== "any" && saved.code === "conflict" ? check.stale(address) : failure(saved);
                    const lines = content === "" ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0);
                    // 结果记下会话写法（与 edit 的 `details.files` 同形，docs/specs/agent/resources.md 输出 21）：宿主的主项目文件是单数地址，
                    // 界面按会话核对后打开（docs/specs/agent/conversation.md 输出 58）。
                    const display = shown(files, address);
                    const details = {files: [{address: display, status: "written"}]};
                    const located = await files.readPath(address, {signal: call.signal});
                    // 写已经成了；定位失败（例如刚被删）只是这次给不了行锚，下一次 `read` 会给。
                    if (!located.ok) return {text: `[${display}] 已写入，${String(lines)} 行`, details};
                    // 内容是模型自己给的，全部行都算看过。
                    const seen = lines === 0 ? [0] : Array.from({length: lines}, (_, index) => index + 1);
                    const tag = held.store.recordSnapshot(located.value.path, content, seen);
                    held.seen.saw(located.value.path, content);
                    return {text: `${hashlineFormatHeader(display, tag)} 已写入，${String(lines)} 行`, details};
                },
            };
        },
    };
}
