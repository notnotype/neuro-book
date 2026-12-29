/**
 * 外部对话的记录换成能迁进内置会话的历史（docs/specs/agent/external-sessions.md“换模型接着聊”）：一句用户的话连同它的回复是一轮，回复里
 * 文字、思考、工具照当时的先后分成几步。NeuroBook 自己的工具照原样成为工具卡；引擎自带的工具内置会话里没有同名的，写成一段文字。
 * 纯函数；图片先由调用方复制好，这里只换地址。
 */

import type {ImportedEntry, ImportedStep, JsonValue, ToolImage, UserAttachment} from "@notnotype/nb-harness/kernel/contracts";
import {findPromptLinks} from "@notnotype/nb-markdown";

import {externalModelKey} from "../../shared/external-chats";
import type {ChatEvent, ChatRecordItem, ChatToolImage, ExternalRuntime} from "../../shared/external-chats";
import {EMBEDDED_MCP_SERVER, LEGACY_MCP_SERVER} from "./driver";

/** 一张图片在内置会话里的新家；`tool` 是工具结果要的内嵌内容。 */
export interface MovedImage {
    readonly uri: string;
    readonly tool: ToolImage;
}

const ARGS_CHARS = 200;
const OUTPUT_CHARS = 600;
const clip = (text: string, limit: number): string => {
    const characters = [...text.trim()];
    return characters.length <= limit ? characters.join("") : `${characters.slice(0, limit).join("")}…`;
};

/** 记录里用到的全部图片地址。 */
export function imagesOf(records: readonly ChatRecordItem[]): readonly string[] {
    const found = new Set<string>();
    for (const {event} of records) {
        if (event.type === "user") {
            for (const {uri} of event.attachments ?? []) found.add(uri);
        } else if (event.type === "tool-result" || event.type === "tool-finished") {
            for (const {uri} of event.images ?? []) found.add(uri);
        }
    }
    return [...found];
}

interface Tool {
    readonly kind: "tool";
    readonly id: string;
    name: string;
    /** NeuroBook 的工具 id；引擎自带的工具为 null。 */
    tool: string | null;
    args: unknown;
    ok: boolean | null;
    text: string;
    code?: string;
    details?: unknown;
    images: readonly ChatToolImage[];
    refused: string | null;
}
type Part = {readonly kind: "text" | "thinking"; readonly id: string; readonly at: number; text: string} | (Tool & {readonly at: number});

interface Round {
    readonly at: number;
    readonly said: Extract<ChatEvent, {type: "user"}>;
    endedAt: number;
    model: string | null;
    readonly parts: Part[];
    end: Extract<ChatEvent, {type: "turn-finished"}> | null;
}

/** 没有说完的一轮在回复后面补一句：历史里看得出它停在哪，新模型也不会以为那是说完的话。 */
const UNFINISHED: Readonly<Record<string, string>> = {
    stopped: "（这一条说到这里被停下了。）",
    interrupted: "（这一条说到这里断开了。）",
    failed: "（这一条没有说完就出错了。）",
};

function roundsOf(records: readonly ChatRecordItem[]): Round[] {
    const rounds: Round[] = [];
    for (const {at, event} of records) {
        if (event.type === "user") {
            rounds.push({at, said: event, endedAt: at, model: null, parts: [], end: null});
            continue;
        }
        const round = rounds.at(-1);
        if (round === undefined) continue;
        round.endedAt = at;
        const written = (kind: "text" | "thinking", id: string): Extract<Part, {kind: "text" | "thinking"}> => {
            const found = round.parts.find((part) => part.kind === kind && part.id === id);
            if (found !== undefined && found.kind !== "tool") return found;
            const added = {kind, id, at, text: ""};
            round.parts.push(added);
            return added;
        };
        const tool = (id: string, name: string, args: unknown): Tool => {
            const found = round.parts.find((part) => part.kind === "tool" && part.id === id);
            if (found?.kind === "tool") return found;
            const added = {kind: "tool" as const, id, at, name, tool: null, args, ok: null, text: "", images: [], refused: null};
            round.parts.push(added);
            return added;
        };
        const known = (id: string): Tool | null => round.parts.find((part): part is Tool & {readonly at: number} => part.kind === "tool" && part.id === id) ?? null;
        switch (event.type) {
            case "turn-started": round.model = event.model; break;
            case "text": written("text", event.item).text += event.delta; break;
            case "assistant": written("text", event.item).text = event.text; break;
            case "thinking": written("thinking", event.item).text += event.delta; break;
            case "thought": written("thinking", event.item).text = event.text; break;
            case "tool-started": tool(event.item, event.name, event.args); break;
            case "tool-called": Object.assign(tool(event.item, event.tool, event.args), {tool: event.tool, name: event.tool, args: event.args}); break;
            case "tool-result": {
                const call = known(event.item);
                if (call !== null) Object.assign(call, {ok: event.ok, text: event.text, images: event.images ?? [], ...(event.code === undefined ? {} : {code: event.code}), ...(event.details === undefined ? {} : {details: event.details})});
                break;
            }
            case "tool-finished": {
                // NeuroBook 的工具以 `tool-result` 为准。
                const call = known(event.item);
                if (call !== null && call.ok === null) Object.assign(call, {ok: event.ok, text: event.text, images: event.images ?? []});
                break;
            }
            case "approval": {
                const call = event.item === null ? null : known(event.item);
                if (call !== null && event.outcome !== "allowed") call.refused = event.note === undefined ? "没有得到批准，没有执行。" : `没有得到批准，没有执行。附言：${event.note}`;
                break;
            }
            case "turn-finished": round.end = event; break;
        }
    }
    return rounds;
}

const argsText = (args: unknown): string => {
    if (typeof args !== "object" || args === null) return args === undefined ? "" : String(args);
    const {command} = args as {command?: unknown};
    if (typeof command === "string") return command;
    return Object.keys(args).length === 0 ? "" : JSON.stringify(args);
};

/** 引擎自带的一次工具调用写成一段引用：做了什么、成没成、结果的开头，图片跟在后面。 */
function toolNote(call: Tool, images: ReadonlyMap<string, MovedImage>): string {
    const outcome = call.refused !== null ? "没有执行" : call.ok === null ? "不知道有没有做完" : call.ok ? "完成" : "失败";
    // 引擎有时把 NeuroBook 的工具报成自己的 MCP 条目：只留工具名。
    const name = call.name.replace(new RegExp(`^(?:${EMBEDDED_MCP_SERVER}|${LEGACY_MCP_SERVER})[/.]`, "u"), "");
    const args = clip(argsText(call.args).replace(/\s+/gu, " "), ARGS_CHARS);
    const lines = [`自带工具 ${name}（${outcome}）${args === "" ? "" : `：${args}`}`];
    const output = clip(call.text, OUTPUT_CHARS);
    if (output !== "") lines.push(...output.split("\n"));
    const pictures = call.images.flatMap(({uri, name: title}) => {
        const moved = images.get(uri);
        return moved === undefined ? ["（一张没能带过来的图片）"] : [`![${(title ?? "图片").replace(/[[\]]/gu, "")}](${moved.uri})`];
    });
    return [lines.map((line) => `> ${line}`).join("\n"), ...pictures].join("\n\n");
}

function inputOf(said: Round["said"], images: ReadonlyMap<string, MovedImage>): {readonly text: string; readonly attachments?: readonly UserAttachment[]} {
    let {text} = said;
    for (const [from, {uri}] of images) text = text.replaceAll(from, uri);
    const placed = new Map(findPromptLinks(text).filter((link) => link.image).map((link) => [link.destination, link]));
    const attachments = (said.attachments ?? []).flatMap((item): UserAttachment[] => {
        const moved = images.get(item.uri);
        if (moved === undefined) return [];
        const link = placed.get(moved.uri);
        return [{
            kind: "image",
            uri: moved.uri,
            ...(item.name === undefined ? {} : {name: item.name}),
            ...(item.mime === undefined ? {} : {mime: item.mime}),
            ...(item.width === undefined ? {} : {width: item.width}),
            ...(item.height === undefined ? {} : {height: item.height}),
            ...(link === undefined ? {} : {from: link.start, to: link.end}),
        }];
    });
    return {text, ...(attachments.length === 0 ? {} : {attachments})};
}

/** `chat` 用来让工具调用的 id 在整个会话里不重复：各场的条目 id 是引擎各自数的。 */
export function importedTurns(chat: string, runtime: ExternalRuntime, records: readonly ChatRecordItem[], images: ReadonlyMap<string, MovedImage>): ImportedEntry[] {
    return roundsOf(records).map((round): ImportedEntry => {
        const model = externalModelKey(runtime, round.model);
        const steps: {at: number; model: string; text: string; thinking?: string; calls?: NonNullable<ImportedStep["calls"]>[number][]}[] = [];
        const step = (at: number, fits: (last: (typeof steps)[number]) => boolean): (typeof steps)[number] => {
            const last = steps.at(-1);
            if (last !== undefined && fits(last)) return last;
            const added = {at, model, text: ""};
            steps.push(added);
            return added;
        };
        const join = (before: string | undefined, text: string): string => (before === undefined || before === "" ? text : `${before}\n\n${text}`);
        for (const part of round.parts) {
            if (part.kind !== "tool") {
                if (part.text.trim() === "") continue;
                // 一步里先想、再说、再调工具：接不上这个次序的另起一步。
                const target = step(part.at, (last) => last.calls === undefined && (part.kind === "text" || last.text === ""));
                if (part.kind === "text") target.text = join(target.text, part.text);
                else target.thinking = join(target.thinking, part.text);
                continue;
            }
            if (part.tool === null) {
                const target = step(part.at, (last) => last.calls === undefined);
                target.text = join(target.text, toolNote(part, images));
                continue;
            }
            const target = step(part.at, () => true);
            const pictures = part.images.flatMap(({uri}) => images.get(uri)?.tool ?? []);
            const args = typeof part.args === "object" && part.args !== null && !Array.isArray(part.args) ? part.args as Readonly<Record<string, unknown>> : {};
            (target.calls ??= []).push({
                call: {id: `${chat}/${part.id}`, tool: part.tool, args},
                result: {
                    text: part.refused ?? part.text,
                    status: part.refused !== null ? "denied" : part.ok === null ? "unknown" : part.ok ? "ok" : "error",
                    ...(pictures.length === 0 ? {} : {images: pictures}),
                    ...(part.details === undefined ? {} : {details: part.details as JsonValue}),
                    ...(part.code === undefined ? {} : {code: part.code}),
                    ...(part.refused === null ? {} : {by: "user"}),
                },
            });
        }
        const note = round.end === null || round.end.outcome === "completed" ? null : UNFINISHED[round.end.outcome]!;
        if (note !== null) {
            const target = step(round.endedAt, (last) => last.calls === undefined);
            target.text = join(target.text, note);
        }
        return {kind: "turn", at: round.at, endedAt: round.endedAt, input: inputOf(round.said, images), steps};
    });
}
