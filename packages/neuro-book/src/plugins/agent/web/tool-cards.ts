/**
 * 插件的工具卡片（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：`agent.toolCards` 的接收者。每个有效的贡献变成
 * 注册表里一条按工具 id 认的工具渲染器（`ToolRendererEntry.toolIds`），所以不与内置工具、别的插件的同名工具撞上。
 *
 * 不生效的（写诊断 `tool-card-invalid`，别的贡献不受影响）：
 * - `tool` 不是贡献插件自己的工具（工具 id 以 `<插件 id>.` 开头）；
 * - 同一个工具有两条贡献：两条都不生效，与发布先后无关（Spec 输出 28）；各写一条诊断，其中先发布的那条在第二条发布时才被判为无效，
 *   所以诊断在那时补上。只在通过了前两项检查的贡献里找对手：不是自己工具、非内置的那条本来就无效，不挡合法的那条。撤回其中一条后另一条恢复生效；
 * - 贡献插件不是内置插件（id 不以 `nbook.` 开头）。
 * 实现的回调（`title`、`phrase`、`approval`）抛错或返回的形状不对（审批卡的标题与一句话不是文字）时写诊断 `tool-card-failed`：每个贡献、
 * 每个回调只写一次（撤回贡献后清掉，修好重新发布再坏会再写），并退回缺省画法（静态标题、没有这一句、审批卡按显示名）；这些回调在每次渲染都会被问，
 * 不去重会刷屏。
 * 组件加载失败时（`tool-card-failed`）这一项画成只写工具名的一行：卡片要等组件加载完才有，失败后注册表里没有别的画法可退，
 * 所以由包装组件自己兜底，不让加载的错误冒到应用的错误处理里。
 */

import {defineAsyncComponent, defineComponent, h, markRaw, shallowRef} from "vue";
import type {Component, ShallowRef} from "vue";
import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";
import {isText} from "@notnotype/nb-ui/text";
import type {Text} from "@notnotype/nb-ui/text";
import type {ToolCallView, ToolComponentProps, ToolRendererEntry} from "@notnotype/nb-agent-ui";

import type {AgentToolCardDeclaration, AgentToolCardImplementation, ToolApprovalCard, ToolCardCall} from "../shared/tool-card-point";

type Handle = ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>;

export interface ToolCards {
    /** 注册表的工具登记项（按工具 id 认）。 */
    readonly entries: ShallowRef<readonly ToolRendererEntry[]>;
    /**
     * 这个工具（完整的工具 id）等批准时审批卡上写什么：有生效的贡献、实现给了 `approval`、算出了结果才有，别的都是 `undefined`。
     * 实现抛错或返回的不是 `{title, summary}`（两项都是文字）也是 `undefined`，并写一次诊断 `tool-card-failed`：卡片照旧按显示名画，不让一个插件的错挡住审批。
     */
    approval(toolId: string, args: unknown, text: (text: Text) => string): ToolApprovalCard | undefined;
    receiver(): ContributionReceiver<AgentToolCardDeclaration, AgentToolCardImplementation>;
}

/** 失败的调用（出错、参数不合、结果不明；被拒绝执行不算，同 `toolCallPhase`）行尾写的原因：没有原因时空串。 */
function failureOf(call: ToolCallView): string {
    const failed = call.status === "error" || call.status === "invalid" || call.status === "unknown";
    return failed ? (call.error ?? call.result?.text ?? "") : "";
}

/** 渲染器回调看到的调用：只给状态、参数与结果的 `details`。 */
const cardCall = (call: ToolCallView): ToolCardCall => ({status: call.status, args: call.args, ...(call.result?.details === undefined ? {} : {details: call.result.details})});

/** `report`：贡献不合、组件加载失败时写诊断，不抛出。 */
export function createToolCards(report: (code: "tool-card-invalid" | "tool-card-failed", message: string) => void): ToolCards {
    const handles = new Map<string, Handle>();
    /** 已经写过诊断的无效贡献：一条贡献只写一次，撤回对手而恢复生效、之后再次无效时才再写。 */
    let flagged = new Set<Handle>();
    const entries = shallowRef<readonly ToolRendererEntry[]>([]);
    const components = new WeakMap<Handle, Component>();
    /** 已经写过“回调坏了”诊断的 `贡献 id + 回调名`；贡献撤回时清掉。 */
    const failedCallbacks = new Set<string>();
    const callbackKey = (handle: Handle, name: string): string => `${handle.id}\u0000${name}`;
    const failedCallback = (handle: Handle, name: string, reason: unknown): void => {
        const key = callbackKey(handle, name);
        if (failedCallbacks.has(key)) return;
        failedCallbacks.add(key);
        report("tool-card-failed", `Tool card ${handle.id}: ${name}() ${reason instanceof Error ? `threw: ${reason.message}` : String(reason)}`);
    };

    /** 实现的回调抛错、返回 `undefined` 时不写（注册表还会再包一层，但它那一层看不到这里已吞掉的错，所以诊断在这里写）。 */
    const ask = <R>(handle: Handle, name: "title" | "phrase", ...args: [ToolCardCall] | [readonly ToolCardCall[]]): R | undefined => {
        try {
            const callback = (handle.implementation() as Partial<AgentToolCardImplementation>)[name] as ((...values: unknown[]) => R | undefined) | undefined;
            const value = callback?.(...args);
            // 标题与这一句要给界面当文字用，别的类型会在渲染里炸开，按没有处理。
            if (value !== undefined && !isText(value)) {
                failedCallback(handle, name, "returned something that is not text");
                return undefined;
            }
            return value;
        } catch (error) {
            failedCallback(handle, name, error);
            return undefined;
        }
    };

    /** 单条贡献自己的问题：不是内置插件的、不是自己的工具。 */
    const ownProblem = (handle: Handle): string | null => {
        if (!handle.plugin.startsWith("nbook.")) return `Tool card ${handle.id} comes from ${handle.plugin}, which is not a built-in plugin`;
        if (!handle.declaration.tool.startsWith(`${handle.plugin}.`)) return `Tool card ${handle.id} names tool ${handle.declaration.tool}, which does not belong to ${handle.plugin}`;
        return null;
    };

    const invalid = (handle: Handle): string | null => {
        const own = ownProblem(handle);
        if (own !== null) return own;
        const rival = [...handles.values()].find((other) => other !== handle && other.declaration.tool === handle.declaration.tool && ownProblem(other) === null);
        if (rival !== undefined) return `Tool card ${handle.id} names tool ${handle.declaration.tool}, which ${rival.id} also has a card for; neither takes effect`;
        return null;
    };

    /** 组件包一层，补上 `sessionId`；加载失败时写诊断，画一个空的占位（组件还没加载好时同样）。 */
    const componentOf = (handle: Handle): Component => {
        let component = components.get(handle);
        if (component === undefined) {
            /** 加载失败时换上的组件：只写工具名，让这次调用在对话里还有一行。 */
            const Fallback = defineComponent({props: {call: {type: Object, required: true}}, setup: (props) => () => h("div", {"data-tool-card-failed": ""}, (props.call as ToolCallView).name)});
            const loaded = markRaw(defineAsyncComponent(async () => {
                try {
                    const module = await handle.implementation().load!();
                    return "default" in (module as object) ? (module as {default: Component}).default : module as Component;
                } catch (error) {
                    report("tool-card-failed", `Tool card ${handle.id} failed to load: ${error instanceof Error ? error.message : String(error)}`);
                    return Fallback;
                }
            }));
            component = markRaw(defineComponent({
                name: "PluginToolCard",
                inheritAttrs: false,
                props: {call: {type: Object, required: true}, ctx: {type: Object, required: true}},
                setup: (props) => () => h(loaded, {call: props.call as ToolCallView, sessionId: (props.ctx as ToolComponentProps["ctx"]).session?.id ?? null}),
            }));
            components.set(handle, component);
        }
        return component;
    };

    const rebuild = (): void => {
        const list = [...handles.values()].sort((a, b) => a.id.localeCompare(b.id));
        const valid: ToolRendererEntry[] = [];
        const problems = new Map<Handle, string>();
        for (const handle of list) {
            const problem = invalid(handle);
            if (problem !== null) problems.set(handle, problem);
        }
        // 新判为无效的写诊断（包括先发布的、被后来的对手拖成无效的那条）；已写过的不重复。
        for (const [handle, problem] of problems) if (!flagged.has(handle)) report("tool-card-invalid", problem);
        flagged = new Set(problems.keys());
        for (const handle of list) {
            if (problems.has(handle)) continue;
            const {title, presentation, outcome} = handle.declaration;
            const hasComponent = typeof (handle.implementation() as Partial<AgentToolCardImplementation>).load === "function";
            const component = hasComponent ? componentOf(handle) : undefined;
            const hasTitle = typeof (handle.implementation() as Partial<AgentToolCardImplementation>).title === "function";
            const hasPhrase = typeof (handle.implementation() as Partial<AgentToolCardImplementation>).phrase === "function";
            valid.push({
                id: handle.id,
                toolIds: [handle.declaration.tool],
                category: "other",
                icon: "i-lucide-puzzle",
                // 给了标题时行上写标题；行尾只在失败时写原因（没有这一句，出错的行看不出错在哪），不再重复工具名。
                label: title ?? "",
                summary: title === undefined ? (call) => call.name : failureOf,
                presentation,
                ...(presentation === "node" && outcome === true ? {outcome: true} : {}),
                ...(hasTitle ? {labelOf: (call: ToolCallView): Text => ask<Text>(handle, "title", cardCall(call)) ?? title ?? ""} : {}),
                ...(hasPhrase ? {phrase: (calls: readonly ToolCallView[]): Text | null => ask<Text>(handle, "phrase", calls.map(cardCall)) ?? null} : {}),
                ...(component === undefined ? {} : presentation === "node" ? {node: component} : {detail: component}),
            });
        }
        entries.value = valid;
    };

    return {
        entries,
        approval: (toolId, args, text) => {
            // 登记变了要重算：调用方在 computed 里问，靠读这个 ref 跟着贡献的发布与撤回更新。
            void entries.value;
            const handle = [...handles.values()].find((candidate) => candidate.declaration.tool === toolId && invalid(candidate) === null);
            if (handle === undefined) return undefined;
            try {
                const card = (handle.implementation() as Partial<AgentToolCardImplementation>).approval?.(args, {text});
                if (card === undefined || card === null) return undefined;
                if (typeof card !== "object" || !isText((card as {title?: unknown}).title) || !isText((card as {summary?: unknown}).summary)) {
                    failedCallback(handle, "approval", "returned something other than {title, summary} as text");
                    return undefined;
                }
                return card;
            } catch (error) {
                failedCallback(handle, "approval", error);
                return undefined;
            }
        },
        receiver: () => ({
            published: (handle) => {
                const implementation = handle.implementation() as Partial<AgentToolCardImplementation>;
                if (typeof implementation.load !== "function" && handle.declaration.presentation === "node") {
                    report("tool-card-invalid", `Tool card ${handle.id} is a node card but its implementation has no load()`);
                    return;
                }
                handles.set(handle.id, handle);
                rebuild();
            },
            revoke: (handle) => {
                if (handles.get(handle.id) !== handle) return;
                handles.delete(handle.id);
                for (const key of [...failedCallbacks]) if (key.startsWith(`${handle.id}\u0000`)) failedCallbacks.delete(key);
                rebuild();
            },
        }),
    };
}

/**
 * 宿主审批卡要的已翻译文字（会话宿主的 `approvalCard`）：先问 `cards.approval`，再把标题与一句话翻成字符串。翻译也可能因为贡献给的
 * 文字引用坏了而抛错；这个映射在待处理事项列表里，抛出去整张列表与审批都出不来，所以退回按显示名画（`undefined`），每个工具只写一次
 * `tool-card-failed`（审批卡每次渲染都会问）。
 */
export function translatedApproval(cards: Pick<ToolCards, "approval">, translate: (text: Text) => string, report: (code: "tool-card-failed", message: string) => void): (toolId: string, args: unknown) => {readonly title: string; readonly summary: string} | undefined {
    const failed = new Set<string>();
    return (toolId, args) => {
        const card = cards.approval(toolId, args, translate);
        if (card === undefined) return undefined;
        try {
            return {title: translate(card.title), summary: translate(card.summary)};
        } catch (error) {
            if (failed.has(toolId)) return undefined;
            failed.add(toolId);
            report("tool-card-failed", `Approval card for ${toolId} could not be translated: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
        }
    };
}
