/**
 * 渲染工具 `format`：把对话事件渲染成带来源的块，拼成消息。文字的优先级与缺省见 docs/specs/harness/profile.md 输出 6–8。
 *
 * `render` 抛错时用缺省文字并交给 `onProblem`；回复与工具结果的 `render` 返回 null（类型不允许，JS 写法可能出现）
 * 同样用缺省文字：丢掉它们会留下没有结果的工具调用。
 */

import {replyText} from "../api/index.js";
import type {UserAttachment} from "../api/basics.js";
import type {ConversationTurn, Format, Issuer, LogEvent, Message, Origin, RenderTable, ReplyEvent, RequestBlock, Step, ToolResultEvent} from "../api/index.js";
import {hostNoticeText} from "./source-line.js";

export type RenderFn = (event: LogEvent<string, any>) => string | null;

export interface RenderProblem {
    readonly code: "render-threw";
    /** 写这个 `render` 的扩展或 Profile 的 id；`withRender` 给的算 Profile 的。 */
    readonly extension: string;
    readonly event: LogEvent;
    readonly error: unknown;
}

export interface RenderSources {
    /** Profile 的 `render`（键是事件名，依赖的写全名）。 */
    readonly profile: RenderTable;
    /** 扩展 id → 它给自己事件的 `render`（键是短名）。 */
    readonly extensions: ReadonlyMap<string, RenderTable>;
    readonly profileId: string;
    readonly onProblem: (problem: RenderProblem) => void;
    /** 压缩省略的条目：渲染成占位（优先于一切 `render`），消息与工具调用照样在（runtime.md 输出 49）。 */
    readonly omitted: ReadonlyMap<string, string>;
    /** 这个 seq 之前的用户消息，图片换成带地址的占位（runtime.md 输出 83）。 */
    readonly imagesBefore?: number;
}

function originOf(event: LogEvent): Origin {
    const slash = event.type.lastIndexOf("/");
    return {kind: "event", eventId: event.id, type: event.type, extension: slash < 0 ? "kernel" : event.type.slice(0, slash)};
}

function defaultText(event: LogEvent): string {
    if (event.type === "assistant") return replyText((event as ReplyEvent).data.content);
    if (event.type === "hostNotice") return hostNoticeText(event.data as {by: Issuer; text: string});
    const data = event.data as {text?: unknown};
    if (typeof data?.text === "string") return data.text;
    return `<system-reminder>\n${JSON.stringify(event.data)}\n</system-reminder>`;
}

function attachmentsOf(event: LogEvent): readonly UserAttachment[] {
    if (event.type !== "input" && event.type !== "steer") return [];
    return (event.data as {attachments?: readonly UserAttachment[]}).attachments ?? [];
}

const hasRange = (item: UserAttachment, text: string): boolean => item.from !== undefined && item.to !== undefined && item.from >= 0 && item.to <= text.length && item.from < item.to && text.slice(item.from, item.to).includes(item.uri);

/**
 * 一条事件的文字优先级：被压缩省略的占位，然后 `override`（`withRender`）、Profile 的 `render`、拥有者扩展的 `render`，最后缺省。
 * `format` 渲染消息与写入时盖显示信息（`modelTextOf`）共用这一份，界面上的字才与模型看到的字一致。
 */
function textResolver(sources: RenderSources, override: RenderTable) {
    /** 按优先级找到的 `render` 与它的主人；没有时为 null（用缺省）。 */
    const rendererOf = (event: LogEvent): {fn: RenderFn; owner: string} | null => {
        const fn = override[event.type] ?? sources.profile[event.type];
        if (fn !== undefined) return {fn, owner: sources.profileId};
        const slash = event.type.lastIndexOf("/");
        if (slash < 0) return null;
        const owner = event.type.slice(0, slash);
        const own = sources.extensions.get(owner)?.[event.type.slice(slash + 1)];
        return own === undefined ? null : {fn: own, owner};
    };
    /** `undefined`：没有覆盖或覆盖出错，用缺省。 */
    const overriddenText = (event: LogEvent): string | null | undefined => {
        const renderer = rendererOf(event);
        if (renderer === null) return undefined;
        try {
            return renderer.fn(event);
        } catch (error) {
            sources.onProblem({code: "render-threw", extension: renderer.owner, event, error});
            return undefined;
        }
    };
    const textOf = (event: LogEvent): string | null => {
        const placeholder = sources.omitted.get(event.id);
        if (placeholder !== undefined) return placeholder;
        const text = overriddenText(event);
        return text === undefined ? defaultText(event) : text;
    };
    return {overriddenText, textOf};
}

/**
 * 模型看到的这条事件的文字；`null` 是渲染成不要这条。写入时给要显示的 `conv` 事件盖显示文字用
 * （docs/specs/harness/extensions.md 输出 40），不改请求里的任何东西。
 */
export function modelTextOf(sources: RenderSources, event: LogEvent): string | null {
    return textResolver(sources, {}).textOf(event);
}

export function createFormat(sources: RenderSources, override: RenderTable = {}): Format<RenderTable> {
    const {overriddenText, textOf} = textResolver(sources, override);
    /** 回复与工具结果：覆盖返回 null 也用缺省。 */
    const requiredTextOf = (event: LogEvent): string | undefined => sources.omitted.get(event.id) ?? overriddenText(event) ?? undefined;
    const block = (text: string, origin: Origin): RequestBlock => ({kind: "text", text, origin});
    /** 一个事件进用户消息的块：文字，加这个事件带的附件（runtime.md 输出 82）。 */
    const userBlocks = (event: LogEvent): RequestBlock[] => {
        const text = textOf(event);
        // 渲染成 null 是不要这条，连图一起。被压缩省略的只留占位，也不附图。
        if (text === null) return [];
        const origin = originOf(event);
        const attachments = sources.omitted.has(event.id) ? [] : attachmentsOf(event);
        const plain = (value: string): RequestBlock[] => (value === "" ? [] : [block(value, origin)]);
        if (attachments.length === 0) return plain(text);
        const old = event.seq < (sources.imagesBefore ?? 0);
        const imageOf = (item: UserAttachment): RequestBlock => (old
            ? block(`[图片 ${item.name ?? item.uri}${item.width === undefined || item.height === undefined ? "" : ` ${String(item.width)}×${String(item.height)}`}：压缩之前的图不再随请求发送，需要时读 ${item.uri}]`, origin)
            : {kind: "imageRef", uri: item.uri, ...(item.mime === undefined ? {} : {mime: item.mime}), ...(item.width === undefined ? {} : {width: item.width}), ...(item.height === undefined ? {} : {height: item.height}), origin});
        const fileOf = (item: UserAttachment): RequestBlock => block(`[文件 ${item.name ?? item.uri}：${item.uri}]`, origin);
        // 范围只在文字是原文时有效：Profile 的 `render` 改写过就对不上了。内核不解析写法，只核对范围里确实是这个地址。
        const original = (event.data as {text?: unknown}).text;
        const placed = text === original ? attachments.filter((item) => hasRange(item, text)).sort((a, b) => a.from! - b.from!) : [];
        const blocks: RequestBlock[] = [];
        let at = 0;
        for (const item of placed) {
            // 重叠的范围（宿主算错了）不切，放到末尾。
            if (item.from! < at) continue;
            if (item.kind === "file") continue;
            blocks.push(...plain(text.slice(at, item.from!)), imageOf(item));
            at = item.to!;
        }
        blocks.push(...plain(text.slice(at)));
        const done = new Set(placed.filter((item) => item.kind === "file" || blocks.some((one) => one.kind === "imageRef" && one.uri === item.uri) || old));
        for (const item of attachments) {
            if (done.has(item)) continue;
            blocks.push(item.kind === "image" ? imageOf(item) : fileOf(item));
        }
        return blocks;
    };
    const format: Format<RenderTable> = {
        user(...parts) {
            const content: RequestBlock[] = [];
            for (const part of parts) {
                if (part === null || part === undefined || part === false) continue;
                if (typeof part === "string") {
                    if (part !== "") content.push(block(part, {kind: "fixed", by: "profile"}));
                    continue;
                }
                content.push(...userBlocks(part));
            }
            return content.length === 0 ? null : {role: "user", content};
        },
        assistant(reply: ReplyEvent): Message {
            const origin = originOf(reply);
            const overridden = requiredTextOf(reply);
            const content: RequestBlock[] = overridden !== undefined
                ? [block(overridden, origin)]
                : reply.data.content.map((item) => ({...item, origin}) as RequestBlock);
            return {role: "assistant", content, ...(reply.data.toolCalls.length === 0 ? {} : {toolCalls: reply.data.toolCalls}), model: reply.data.model, ...(reply.data.origin === undefined ? {} : {origin: reply.data.origin})};
        },
        assistantText(reply: ReplyEvent): Message | null {
            const text = textOf(reply);
            return text === null || text === "" ? null : {role: "assistant", content: [block(text, originOf(reply))], model: reply.data.model, ...(reply.data.origin === undefined ? {} : {origin: reply.data.origin})};
        },
        tool(result: ToolResultEvent): Message {
            const origin = originOf(result);
            // 被压缩省略的条目只发占位：图片再附上去，估算就和实际请求对不上了（docs/specs/harness/runtime.md 输出 58）。
            const images = sources.omitted.has(result.id) ? [] : (result.data.images ?? []).map((image): RequestBlock => ({kind: "image", ...image, origin}));
            return {role: "tool", callId: result.data.callId, content: [block(requiredTextOf(result) ?? defaultText(result), origin), ...images], isError: result.data.status !== "ok"};
        },
        step(step: Step) {
            return [format.assistant(step.reply), ...step.results.map((result) => format.tool(result)), format.user(...step.after)];
        },
        steps(steps: readonly Step[]) {
            return steps.flatMap((step) => format.step(step));
        },
        turn(turn: ConversationTurn<any>) {
            return [format.user(...turn.attachments, turn.input), ...format.steps(turn.steps)];
        },
        withRender(render: RenderTable) {
            return createFormat(sources, {...override, ...render});
        },
    };
    return format;
}
