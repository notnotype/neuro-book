import {describe, expect, it} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import {defineComponent, h, nextTick, ref, shallowRef} from "vue";

import {NB_UI_CATALOGS, NB_UI_NAMESPACE} from "@notnotype/nb-ui/locales";
import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";
import {TEXT_PORT_KEY} from "@notnotype/nb-ui/text-port";
import type {TextPort} from "@notnotype/nb-ui/text-port";

import type {AgentViewContribution} from "../registry";

import type {MarkdownActivation} from "../ports";
import {createAgentViewRegistry} from "../registry";
import {applyComposerAction} from "../composer-actions";
import {agentRef} from "../text";
import {NB_AGENT_UI_CATALOGS, NB_AGENT_UI_NAMESPACE} from "../locales";
import type {AgentConversationContext, AgentConversationServices, AgentLocale, AgentViewAction, AgentWelcomeView, AssistantMessageView, MessageView} from "../types";
import AgentConversationView from "./AgentConversationView.vue";
import PlainPromptEditor from "./fallback/PlainPromptEditor.vue";
import {builtinComposerContribution} from "./builtin-composer";
import {builtinMessageActionsContribution} from "./builtin-message-actions";
import {builtinRolesContribution} from "./builtin-roles";
import {builtinToolsContribution} from "./builtin-tools";

function context(): AgentConversationContext {
    return {
        session: {id: "s1", title: "第三章", summary: "", profileName: "写作助手", profileIcon: "i-lucide-feather", archived: false, summaryState: "idle"},
        availability: {status: "ready", message: "", actions: []},
        interaction: {canSend: true, canSteer: true, canQueue: true, canAnswer: true, canMutateHistory: true, canStop: true, canRegisterAttachments: false, canChangeRuntime: true, canArchive: true, canRestore: true, canManageModels: false},
        run: {status: "idle", phase: ""},
        messages: [
            {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "画张图"}], contentOmitted: false},
            {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "![甲](a.png) ![乙](b.png)", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        ],
        history: {hasMore: false, loading: false, error: null},
        branches: {},
        editing: null,
        pendingInputs: [],
        workflows: {},
        workspaceChanges: {groups: [], selectedPath: null, loading: false, error: null},
        composer: {models: [], modelKey: null, thinkingLevels: [], thinking: null, modes: [], mode: "normal", queued: [], attachments: [], recall: [], draft: {text: "", version: 1}, resume: null},
        usage: {contextTokens: 0, contextLimit: null, totalTokens: 0, cacheRead: 0, cacheWrite: 0, cacheHitRate: null, cost: null, currency: "USD"},
        connection: {status: "connected", actionRequired: false},
        panels: {},
        now: 3,
        extensions: {},
    };
}

const registry = createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, builtinMessageActionsContribution, builtinComposerContribution]);

/** 注入的 Markdown 显示的替身：每张图一个按钮，点了发出 image 的 activate。 */
const FakeMarkdown = defineComponent({
    props: {text: {type: String, required: true}},
    emits: ["activate"],
    setup(props, {emit}) {
        return () => h("div", [...props.text.matchAll(/\]\(([^)]+)\)/gu)].map((match) => {
            const activation: MarkdownActivation = {kind: "image", address: match[1]!};
            return h("button", {"data-image": match[1], onClick: () => emit("activate", activation)});
        }));
    },
});

/** 可以手动完成的图片换算：记下每次请求、它的取消信号与归还次数。 */
function controllableResolver() {
    const requests: Array<{src: string; signal: AbortSignal; released: number; finish: () => void}> = [];
    const resolveMarkdownAsset: NonNullable<AgentConversationServices["resolveMarkdownAsset"]> = (src, signal) => new Promise((resolve) => {
        const request = {src, signal, released: 0, finish: () => resolve({url: `blob:lab/${src}`, release: () => { request.released += 1; }})};
        requests.push(request);
    });
    return {requests, resolveMarkdownAsset};
}

function mountView(locale: AgentLocale, services: Partial<AgentConversationServices> = {}, options: {ctx?: AgentConversationContext; registry?: typeof registry; plain?: boolean; header?: boolean; processDisclosure?: "collapsed" | "live"; bareServices?: boolean; markdownPreview?: (text: string) => string; promptBareness?: (texts: readonly string[]) => boolean; port?: TextPort; viewMode?: "turns" | "raw"; viewSwitch?: boolean; attachTo?: HTMLElement} = {}) {
    return mount(AgentConversationView, {
        ...(options.port === undefined ? {} : {global: {provide: {[TEXT_PORT_KEY as symbol]: options.port}}}),
        props: {
            ...(options.header === undefined ? {} : {header: options.header}),
            ...(options.processDisclosure === undefined ? {} : {processDisclosure: options.processDisclosure}),
            ...(options.viewMode === undefined ? {} : {viewMode: options.viewMode}),
            ...(options.viewSwitch === undefined ? {} : {viewSwitch: options.viewSwitch}),
            ctx: options.ctx ?? context(),
            registry: options.registry ?? registry,
            locale,
            renderers: {...(options.plain === true ? {} : {markdown: FakeMarkdown}), ...(options.markdownPreview === undefined ? {} : {markdownPreview: options.markdownPreview}), ...(options.promptBareness === undefined ? {} : {promptBareness: options.promptBareness})},
            services: options.bareServices === true ? services : {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []}), ...services},
        },
        attachTo: options.attachTo ?? document.body,
    });
}

/** 面板头给的几个位置：挂在 body 上的空元素，标题那格在一个按钮里（像工作台的标题按钮）。 */
function headTargets() {
    const make = (tag: string) => document.body.appendChild(document.createElement(tag));
    const anchor = make("button");
    const title = anchor.appendChild(document.createElement("span"));
    return {start: make("div"), title, end: make("div"), anchor};
}

/** 测头用：可以给会话列表与右列的插槽、`headTargets`、`draftProfile`。 */
function mountHeadView(options: {ctx?: AgentConversationContext; newSession?: boolean; sessions?: boolean; trailing?: boolean; headTargets?: ReturnType<typeof headTargets>; draftProfile?: {name: string; icon: string}} = {}) {
    return mount(AgentConversationView, {
        props: {
            ctx: options.ctx ?? context(),
            registry,
            locale: "zh-CN",
            services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})},
            ...(options.newSession === undefined ? {} : {newSession: options.newSession}),
            ...(options.headTargets === undefined ? {} : {headTargets: options.headTargets}),
            ...(options.draftProfile === undefined ? {} : {draftProfile: options.draftProfile}),
        },
        slots: {
            ...(options.sessions === true ? {sessions: ({close}: {close: () => void}) => h("div", {"data-probe-sessions": ""}, [h("button", {type: "button", "data-probe-close": "", onClick: close}, "关")])} : {}),
            ...(options.trailing === true ? {"head-trailing": () => h("button", {type: "button", "data-probe-trailing": ""}, "子代理")} : {}),
        },
        attachTo: document.body,
    });
}

describe("AgentConversationView", () => {
    it("视图自己的文字也跟着 locale：英文界面下顶栏按钮是英文", () => {
        const view = mountView("en-US");
        expect(view.find("[aria-label='More actions']").exists()).toBe(true);
        expect(view.find("[aria-label='更多操作']").exists()).toBe(false);
        view.unmount();
    });

    it("整轮摘要的计数词（验收 60）：工具调用写“N 次操作”、模型回复写“N 次模型调用”，英文单复数分开；用户一侧的角色名写“我”", () => {
        const call = (id: string) => ({id, name: "read", status: "success" as const, args: {path: `${id}.md`}});
        const turn = (calls: number, replies: number): AgentConversationContext => {
            const ctx = context();
            const assistants = Array.from({length: replies}, (_, index) => ({
                kind: "assistant" as const, id: `a${index}`, timestamp: 2 + index, status: "done" as const, text: index === replies - 1 ? "好了" : "", thinking: "", model: "m", contentOmitted: false,
                toolCalls: index === 0 ? Array.from({length: calls}, (_unused, at) => call(`r${at}`)) : [],
            }));
            ctx.messages = [ctx.messages[0]!, ...assistants];
            return ctx;
        };
        const zh = mountView("zh-CN", {}, {ctx: turn(3, 2)});
        const zhSummary = zh.get("[data-turn-summary]").text();
        expect(zhSummary).toContain("3 次操作");
        expect(zhSummary).toContain("2 次模型调用");
        expect(zhSummary).not.toContain("次请求");
        expect(zh.get('[data-role="user"] .acv-role').text()).toBe("我");
        zh.unmount();
        const one = mountView("en-US", {}, {ctx: turn(1, 1)});
        expect(one.get("[data-turn-summary]").text()).toContain("1 action");
        expect(one.get("[data-turn-summary]").text()).toContain("1 model call");
        expect(one.get("[data-turn-summary]").text()).not.toMatch(/model calls/);
        one.unmount();
        const many = mountView("en-US", {}, {ctx: turn(4, 3)});
        expect(many.get("[data-turn-summary]").text()).toContain("4 actions");
        expect(many.get("[data-turn-summary]").text()).toContain("3 model calls");
        many.unmount();
    });

    describe("角色行（验收 59）", () => {
        const turnCtx = (session: Partial<NonNullable<AgentConversationContext["session"]>>, interaction: Partial<AgentConversationContext["interaction"]> = {}): AgentConversationContext => {
            const ctx = context();
            ctx.session = {...ctx.session!, ...session};
            ctx.interaction = {...ctx.interaction, ...interaction};
            ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "好的", thinking: "", model: "deepseek-chat", usage: {input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: null}, toolCalls: [], contentOmitted: false}];
            return ctx;
        };
        const roles = (view: ReturnType<typeof mountView>) => ({assistant: view.get('[data-role="assistant"] .acv-role').text(), user: view.get('[data-role="user"] .acv-role').text()});

        it("助手一侧：会话档写 Profile 名；bot 档的名字与头像同取归属身份，身份名与 Profile 名不同时不写 Profile 名；用户一侧写“我”、时间显示时分悬停看完整时间；模型铭牌与轮末用量常驻", () => {
            const atUser = new Date(2026, 9, 20, 16, 40, 23).getTime();
            const atBot = new Date(2026, 9, 20, 16, 41, 9).getTime();
            const timed = (ctx: AgentConversationContext): AgentConversationContext => ({
                ...ctx,
                messages: [
                    {...ctx.messages[0]!, timestamp: atUser},
                    {...ctx.messages[1]!, timestamp: atBot},
                ],
            });
            const plain = mountView("zh-CN", {}, {ctx: timed(turnCtx({profileName: "星璃"}))});
            expect(roles(plain)).toEqual({assistant: "星璃", user: "我"});
            expect(plain.get('[data-role="user"] .acv-role').classes()).not.toContain("sr-only");
            expect(plain.get('[data-role="user"] time.acv-meta').text()).toBe("16:40");
            expect(plain.get('[data-role="user"] time.acv-meta').attributes("title")).toContain("16:40:23");
            expect(plain.get('[data-role="assistant"] time.acv-meta').text()).toBe("16:41");
            expect(plain.get('[data-role="assistant"] time.acv-meta').attributes("title")).toContain("16:41:09");
            expect(plain.find('[data-role="assistant"] [data-turn-avatar]').exists()).toBe(false);
            plain.unmount();

            const bot = mountView("zh-CN", {}, {ctx: timed(turnCtx({profileName: "星璃", identity: {name: "小星", avatar: "/api/nbook.bots/avatar/xiaoxing"}, avatar: "/api/nbook.bots/avatar/xiaoxing"}, {placement: "dock", canCreate: false}))});
            expect(roles(bot)).toEqual({assistant: "小星", user: "我"});
            expect(bot.get('[data-role="assistant"]').text()).not.toContain("星璃");
            expect(bot.get('[data-role="assistant"] [data-turn-avatar]').attributes("src")).toBe("/api/nbook.bots/avatar/xiaoxing");
            expect(bot.get('[data-role="assistant"] [data-model-plate]').text()).toBe("deepseek-chat");
            expect(bot.get("button[data-turn-usage]").attributes("aria-expanded")).toBe("false");
            bot.unmount();

            // 来自父 Agent 的消息（带 author）不是用户自己，角色名写它的。
            const parentCtx = turnCtx({profileName: "核查员"});
            parentCtx.messages = [
                {kind: "user", id: "u-parent", timestamp: atUser, intent: "normal", blocks: [{kind: "text", text: "去查一下"}], contentOmitted: false, author: {label: "星璃", icon: "i-lucide-sparkles"}},
                parentCtx.messages[1]!,
            ];
            const fromParent = mountView("zh-CN", {}, {ctx: parentCtx});
            expect(fromParent.get('[data-role="user"] .acv-role').text()).toBe("星璃");
            fromParent.unmount();
        });

        it("提问工具的常显节点带正常字体类（acv-node-card--prose），避免中文题目落进等宽字体", () => {
            const ctx = context();
            ctx.run = {status: "waiting", phase: ""};
            ctx.messages = [
                ctx.messages[0]!,
                {
                    kind: "assistant",
                    id: "a-ask",
                    timestamp: 2,
                    status: "streaming",
                    text: "",
                    thinking: "",
                    model: "m",
                    toolCalls: [{id: "c-ask", name: "ask", status: "running", args: {questions: [{question: "第 42 章末尾收尾语气定哪一种？"}]}}],
                    contentOmitted: false,
                },
            ];
            const view = mountView("zh-CN", {}, {ctx});
            const card = view.get("[data-node] .nb-collapsible-card");
            expect(card.classes()).toContain("acv-node-card--prose");
            expect(card.text()).toContain("第 42 章末尾收尾语气定哪一种？");
            view.unmount();
        });

        it("Profile 名为空写“助手”；英文界面里写英文的缺省名", () => {
            const empty = mountView("zh-CN", {}, {ctx: turnCtx({profileName: ""})});
            expect(roles(empty).assistant).toBe("助手");
            empty.unmount();
            const english = mountView("en-US", {}, {ctx: turnCtx({profileName: ""})});
            expect(roles(english)).toEqual({assistant: "Assistant", user: "You"});
            english.unmount();
        });

        it("Profile 目录晚到：先写“助手”，显示名到了换成显示名，不露出原始 key", async () => {
            const view = mountView("zh-CN", {}, {ctx: turnCtx({profileName: ""})});
            expect(roles(view).assistant).toBe("助手");
            await view.setProps({ctx: turnCtx({profileName: "星璃"})});
            expect(roles(view).assistant).toBe("星璃");
            view.unmount();
        });
    });

    it("composer-top 插槽在输入框上面；attention 写在根的 data-attention 上，没给时不写", async () => {
        const view = mount(AgentConversationView, {
            props: {ctx: context(), registry, locale: "zh-CN", services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})}, attention: "send"},
            slots: {"composer-top": () => h("div", {"data-probe-top": ""}, "引导")},
            attachTo: document.body,
        });
        expect(view.get(".agent-conversation-view").attributes("data-attention")).toBe("send");
        const top = view.get("[data-probe-top]").element;
        const composer = view.get("[data-agent-composer]").element;
        expect(top.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        await view.setProps({attention: null});
        expect(view.get(".agent-conversation-view").attributes("data-attention")).toBeUndefined();
        view.unmount();
    });

    it("消息流带 data-nb-agent=\"skip\"，输入框不在它里面（边界与兼容）", () => {
        const view = mountView("zh-CN");
        expect(view.get("[data-agent-stream]").attributes("data-nb-agent")).toBe("skip");
        expect(view.get("[data-agent-composer]").element.closest("[data-nb-agent='skip']")).toBeNull();
        view.unmount();
    });

    it("宿主注入了翻译端口时语言以端口为准，locale 不起作用；端口换语言，不重新挂载就跟着换", async () => {
        const translator = createMinimalTranslator({catalogs: {[NB_UI_NAMESPACE]: NB_UI_CATALOGS, [NB_AGENT_UI_NAMESPACE]: NB_AGENT_UI_CATALOGS}, strict: true});
        const locale = ref("en-US");
        const port: TextPort = {locale, t: (text) => translator.translate(text, locale.value), variants: (text) => translator.variants(text)};
        const view = mountView("zh-CN", {}, {port});
        expect(view.find("[aria-label='More actions']").exists()).toBe(true);
        locale.value = "zh-CN";
        await nextTick();
        expect(view.find("[aria-label='更多操作']").exists()).toBe(true);
        view.unmount();
    });

    it("回复里的图片：连点两张时先点的那次被取消、晚到的地址立即归还；关掉预览归还当前这张，卸载时不再多还", async () => {
        const {requests, resolveMarkdownAsset} = controllableResolver();
        const view = mountView("zh-CN", {resolveMarkdownAsset});
        await view.get("[data-image='a.png']").trigger("click");
        await flushPromises();
        await view.get("[data-image='b.png']").trigger("click");
        await flushPromises();
        expect(requests.map((request) => [request.src, request.signal.aborted])).toEqual([["a.png", true], ["b.png", false]]);

        expect(view.emitted("action") ?? []).toEqual([]);

        requests[0]!.finish();
        await flushPromises();
        expect(requests[0]!.released).toBe(1);
        expect(document.querySelector("[role='dialog'] img")).toBeNull();

        requests[1]!.finish();
        await flushPromises();
        expect(document.querySelector("[role='dialog'] img")?.getAttribute("src")).toBe("blob:lab/b.png");
        expect(requests[1]!.released).toBe(0);

        (document.querySelector("[role='dialog'] [aria-label='关闭']") as HTMLElement).click();
        await flushPromises();
        expect(requests[1]!.released).toBe(1);
        view.unmount();
        expect(requests.map((request) => request.released)).toEqual([1, 1]);
    });

    it("换算被取消后以失败告终也不打开预览；同步抛错不从点击里逸出", async () => {
        const view = mountView("zh-CN", {
            resolveMarkdownAsset: (src) => {
                if (src === "a.png") throw new Error("坏地址");
                return Promise.reject(new DOMException("aborted", "AbortError"));
            },
        });
        await view.get("[data-image='a.png']").trigger("click");
        await view.get("[data-image='b.png']").trigger("click");
        await flushPromises();
        expect(document.querySelector("[role='dialog']")).toBeNull();
        view.unmount();
    });

    it("还没确认的消息：前面有别的话先跑时写“前面还有 N 条”，没有时写“发送中”", async () => {
        const ctx = context();
        const pending = (ahead?: number) => ({kind: "user" as const, id: "o1", timestamp: 3, intent: "normal" as const, blocks: [{kind: "text" as const, text: "合并的"}], contentOmitted: false, delivery: "pending" as const, ...(ahead === undefined ? {} : {ahead})});
        ctx.messages = [...ctx.messages, pending(2)];
        const view = mountView("zh-CN", {}, {ctx});
        await flushPromises();
        expect(view.get("[data-user-pending]").text()).toBe("前面还有 2 条");
        await view.setProps({ctx: {...ctx, messages: [...context().messages, pending(0)]}});
        expect(view.get("[data-user-pending]").text()).toBe("发送中");
        await view.setProps({ctx: {...ctx, messages: [...context().messages, pending()]}});
        expect(view.get("[data-user-pending]").text()).toBe("发送中");
        view.unmount();
    });
});

describe("宿主组件（验收 21）", () => {
    it("宿主登记的节点组件收到 ctx、服务与界面语言，它发出的 action 到达宿主", async () => {
        const seen: Array<{session: string | undefined; hasServices: boolean; locale: string}> = [];
        const Answer = defineComponent({
            props: {call: {type: Object, required: true}, ctx: {type: Object, required: true}, services: {type: Object, required: true}, locale: {type: String, required: true}},
            emits: ["action"],
            setup(props, {emit}) {
                return () => {
                    seen.push({session: (props.ctx as AgentConversationContext).session?.title, hasServices: typeof (props.services as AgentConversationServices).resolveAttachmentUrl === "function", locale: props.locale});
                    return h("button", {"data-source": "", onClick: () => emit("action", {type: "reference.open", target: "chapter://c3"})});
                };
            },
        });
        const plugin: AgentViewContribution = {
            source: "test:plugin",
            tools: [{id: "answer", toolNames: ["answer"], category: "interact", icon: "i-lucide-message-square-text", label: "作答", presentation: "node", node: Answer, summary: () => ""}],
        };
        const ctx = context();
        ctx.run = {status: "running", phase: ""};
        ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: "streaming", text: "", thinking: "", model: "m", toolCalls: [{id: "q1", name: "answer", status: "running", args: {}}], contentOmitted: false}];
        const view = mountView("en-US", {}, {ctx, registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, plugin]), plain: true});
        await view.get("[data-source]").trigger("click");
        expect(seen.at(-1)).toEqual({session: "第三章", hasServices: true, locale: "en-US"});
        expect(view.emitted("action")?.map((args) => args[0])).toEqual([{type: "reference.open", target: "chapter://c3"}]);
        view.unmount();
    });
});

describe("压缩的分隔线（t11）", () => {
    const divider = (id: string, patch: Partial<Extract<AgentConversationContext["messages"][number], {kind: "system"}>> = {}): AgentConversationContext["messages"][number] => ({
        kind: "system", id, timestamp: 3, source: "compaction", label: {key: "harness.compaction"} as never, text: "", ...patch,
    });
    const shaken = {method: "nbook.agent.shake", tokensBefore: 90_000, tokensAfter: 40_000, model: null, require: [], restored: [], omitted: 3, keptTurns: null} as const;
    const summarized = {method: "nbook.agent.summary", tokensBefore: 90_000, tokensAfter: 9_000, model: {name: "p/small", input: 2_000, output: 900, cacheRead: 6_000, cacheWrite: 0, cost: null}, require: ["保留人名"], restored: [{kind: "file", target: "project://a.md", tokens: 500, truncated: true}], omitted: 0, keptTurns: 2} as const;

    it("整理工具结果的压缩没有摘要也能点开：写“没有调用模型”与省略的条数，没有花费与放回", async () => {
        const ctx = context();
        ctx.messages = [...ctx.messages, divider("c1", {compaction: shaken})];
        const view = mountView("zh-CN", {}, {ctx});
        const toggle = view.get("[data-divider] button.acv-divider__toggle");
        expect(view.find("[data-compaction-detail]").exists()).toBe(false);
        await toggle.trigger("click");
        const text = view.get("[data-compaction-detail]").text();
        expect(text).toContain("精简工具结果");
        expect(text).toContain("没有调用模型");
        expect(text).toContain("省略了 3 条工具结果");
        expect(text).toContain("90.0k → 40.0k tokens");
        expect(text).not.toContain("用量");
        expect(text).not.toContain("放回");
        view.unmount();
    });

    it("摘要方法：模型、用量（单价未知）、要求、保留的轮数与放回的文件；摘要全文在详情下面", async () => {
        const ctx = context();
        ctx.messages = [...ctx.messages, divider("c1", {text: "摘要正文", compaction: summarized})];
        const view = mountView("zh-CN", {}, {ctx});
        await view.get("[data-divider] button.acv-divider__toggle").trigger("click");
        const text = view.get("[data-compaction-detail]").text();
        for (const expected of ["用压缩模型摘要", "p/small", "输入 8.0k（缓存读 6.0k），输出 900", "单价未知", "90.0k → 9.5k", "保留人名", "最近 2 轮的原文", "project://a.md", "只放回了前一部分"]) expect(text).toContain(expected);
        expect(view.find("[data-divider] .acv-divider__body").exists()).toBe(true);
        view.unmount();
    });

    it("一轮中途压缩过：整轮收起时分隔线仍在摘要行下面，点得开", async () => {
        const ctx = context();
        ctx.messages = [
            ctx.messages[0]!,
            {kind: "assistant", id: "a0", timestamp: 2, status: "done", text: "", thinking: "", model: "m", toolCalls: [{id: "t1", name: "read", status: "success", args: {path: "a.md"}}], contentOmitted: false},
            divider("c1", {compaction: summarized, text: "摘要"}),
            {kind: "assistant", id: "a1", timestamp: 4, status: "done", text: "写好了", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        ];
        const view = mountView("zh-CN", {}, {ctx});
        expect(view.find("[data-turn-summary]").attributes("aria-expanded")).toBe("false");
        expect(view.findAll("[data-divider]")).toHaveLength(1);
        await view.get("[data-divider] button.acv-divider__toggle").trigger("click");
        expect(view.find("[data-compaction-detail]").exists()).toBe(true);
        view.unmount();
    });

    it("一轮中途压缩过：整轮展开后分隔线只出现一次（在过程里），不再在摘要行下重复", async () => {
        const ctx = context();
        ctx.messages = [
            ctx.messages[0]!,
            {kind: "assistant", id: "a0", timestamp: 2, status: "done", text: "", thinking: "", model: "m", toolCalls: [{id: "t1", name: "read", status: "success", args: {path: "a.md"}}], contentOmitted: false},
            divider("c1", {compaction: summarized, text: "摘要"}),
            {kind: "assistant", id: "a1", timestamp: 4, status: "done", text: "写好了", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        ];
        const view = mountView("zh-CN", {}, {ctx});
        await view.get("[data-turn-summary]").trigger("click");
        expect(view.find("[data-turn-summary]").attributes("aria-expanded")).toBe("true");
        expect(view.findAll("[data-divider]")).toHaveLength(1);
        view.unmount();
    });
});

describe("重取开场与清空上下文的线（验收 48）", () => {
    const line = (id: string, source: "reloaded" | "context_cleared", timestamp: number, pinned = false): AgentConversationContext["messages"][number] => ({
        kind: "system", id, timestamp, source, label: agentRef(source === "context_cleared" ? "harness.contextCleared" : pinned ? "harness.reloadedPinned" : "harness.reloaded"), text: "",
    });
    /** 两档各自的文字：线的标签与 `/` 菜单里的说明（ui/agent-conversation-view.md 的“消息”“输入框与待处理区”）。 */
    const TEXTS = {
        "zh-CN": {reloaded: "已重新读取规则文件", reloadedPinned: "已重新读取人设与记忆", cleared: "已清空上下文", reload: "重新读取规则文件", reloadPinned: "重新读取人设与记忆", clear: "清空模型看到的上下文，旧消息留在这里"},
        "en-US": {reloaded: "Rule files reloaded", reloadedPinned: "Persona and memory reloaded", cleared: "Context cleared", reload: "Reload rule files", reloadPinned: "Reload persona and memory", clear: "Clear the context the model sees; earlier messages stay here"},
    } as const;
    type MenuResolver = (context: {trigger: string; atStart: boolean; query: string}) => {items: readonly {label: string; description?: string}[]};
    const menu = (view: ReturnType<typeof mountView>) => (view.getComponent(PlainPromptEditor).props("resolveMenu") as MenuResolver)({trigger: "/", atStart: true, query: ""}).items;

    it.each(["zh-CN", "en-US"] as const)("%s：两轮、清空、再一轮：第二轮的结果之后是清空的线，整轮收起时线仍在、结果仍露出；重取的线写规则文件；都不能展开；列了 reload、clear 时 / 菜单有这两条与新说明", async (locale) => {
        const texts = TEXTS[locale];
        const ctx = context();
        ctx.interaction = {...ctx.interaction, commands: ["compact", "plan", "mode", "reload", "clear"]};
        ctx.messages = [
            {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "第一问"}], contentOmitted: false},
            {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "第一答", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
            line("l1", "reloaded", 3),
            {kind: "user", id: "u2", timestamp: 4, intent: "normal", blocks: [{kind: "text", text: "第二问"}], contentOmitted: false},
            {kind: "assistant", id: "a2", timestamp: 5, status: "done", text: "", thinking: "", model: "m", toolCalls: [{id: "t1", name: "read", status: "success", args: {path: "a.md"}}], contentOmitted: false},
            {kind: "assistant", id: "a3", timestamp: 6, status: "done", text: "第二答", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
            line("l2", "context_cleared", 7),
            {kind: "user", id: "u3", timestamp: 8, intent: "normal", blocks: [{kind: "text", text: "第三问"}], contentOmitted: false},
            {kind: "assistant", id: "a4", timestamp: 9, status: "done", text: "第三答", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        ];
        ctx.now = 10;
        const view = mountView(locale, {}, {ctx, plain: true});

        // 第二轮有过程，跑完整轮收起；结果与清空线仍在。
        expect(view.findAll("[data-turn-summary]")).toHaveLength(1);
        expect(view.get("[data-turn-summary]").attributes("aria-expanded")).toBe("false");
        const lines = view.findAll("[data-divider]");
        expect(lines.map((item) => item.text())).toEqual([texts.reloaded, texts.cleared]);
        expect(view.find("[data-divider] button").exists()).toBe(false);
        const html = view.html();
        const replies = view.findAll("[data-final-reply]").map((item) => item.text());
        expect(replies).toEqual(["第一答", "第二答", "第三答"]);
        expect(html.indexOf("第二答")).toBeLessThan(html.indexOf(texts.cleared));
        expect(html.indexOf(texts.cleared)).toBeLessThan(html.indexOf("第三问"));
        expect(html.indexOf("第一答")).toBeLessThan(html.indexOf(texts.reloaded));
        expect(html.indexOf(texts.reloaded)).toBeLessThan(html.indexOf("第二问"));

        // / 菜单：只列宿主做了的命令，带新的说明。
        const items = menu(view);
        expect(items.map((item) => item.label)).toEqual(["/plan", "/mode", "/compact", "/reload", "/clear"]);
        expect(items.find((item) => item.label === "/reload")?.description).toBe(texts.reload);
        expect(items.find((item) => item.label === "/clear")?.description).toBe(texts.clear);
        view.unmount();
    });

    it.each(["zh-CN", "en-US"] as const)("%s，390 宽的 bot 档：空对话里先清空、再重取，两条线单独成行，不画助手的头像、角色名与“过程”；/reload 的说明写人设与记忆", async (locale) => {
        const texts = TEXTS[locale];
        const ctx = context();
        ctx.interaction = {...ctx.interaction, canMutateHistory: false, canArchive: false, canRestore: false, placement: "dock", canCreate: false, commands: ["compact", "plan", "mode", "reload", "clear"]};
        ctx.messages = [line("l1", "context_cleared", 1), line("l2", "reloaded", 2, true)];
        // happy-dom 不排版：这里只核对窄宽度下的结构与完整文字（线的标签不截断、不换成别的写法）；实际排版看 Lab 场景 bot-empty-context-lines。
        const host = document.body.appendChild(document.createElement("div"));
        host.style.width = "390px";
        const view = mountView(locale, {}, {ctx, plain: true, attachTo: host});

        expect(view.findAll("[data-divider]").map((item) => item.text())).toEqual([texts.cleared, texts.reloadedPinned]);
        expect(view.find("[data-role='assistant']").exists()).toBe(false);
        expect(view.find(".acv-avatar").exists()).toBe(false);
        expect(view.find("[data-turn-summary]").exists()).toBe(false);
        expect(view.find("[data-divider] button").exists()).toBe(false);

        const items = menu(view);
        expect(items.map((item) => item.label)).toEqual(["/plan", "/mode", "/compact", "/reload", "/clear"]);
        expect(items.find((item) => item.label === "/reload")?.description).toBe(texts.reloadPinned);
        view.unmount();
        host.remove();
    });

    it.each([
        {tier: "会话档", commands: ["compact", "new", "fork", "rename", "model", "plan", "mode", "reload"], expected: {type: "composer.submit", text: "/clear", delivery: "prompt"}},
        {tier: "bot 档", commands: ["compact", "plan", "mode", "reload", "clear"], expected: {type: "command.run", name: "clear", argsText: ""}},
    ])("$tier：发出 /clear（agent/conversation.md 输出 66：会话档不列它，按普通文字发出）", async ({commands, expected}) => {
        const ctx = context();
        ctx.interaction = {...ctx.interaction, commands};
        ctx.composer = {...ctx.composer, draft: {text: "/clear", version: 2}};
        const view = mountView("zh-CN", {}, {ctx, plain: true});
        view.getComponent(PlainPromptEditor).vm.$emit("submit", {mod: false});
        await nextTick();
        const sent = (view.emitted("action") ?? []).map(([action]) => action as AgentViewAction).filter((action) => action.type === "composer.submit" || action.type === "command.run");
        expect(sent).toEqual([expected]);
        view.unmount();
    });

    it("宿主给的插件命令列在内置命令之后、说明与参数提示照文字值翻译；与内置命令同名的不列；打出来发 command.run", async () => {
        const ctx = context();
        ctx.interaction = {...ctx.interaction, commands: ["compact", "reload"], slashCommands: [
            {name: "outline", description: {"zh-CN": "生成大纲", "en-US": "Make an outline"}, argsHint: "章节"},
            {name: "compact", description: "插件的同名命令"},
        ]};
        ctx.composer = {...ctx.composer, draft: {text: "/outline 第三章", version: 2}};
        const view = mountView("zh-CN", {}, {ctx, plain: true});
        const items = menu(view);
        expect(items.map((item) => item.label)).toEqual(["/compact", "/reload", "/outline"]);
        expect(items.at(-1)?.description).toBe("生成大纲 · 章节");
        view.getComponent(PlainPromptEditor).vm.$emit("submit", {mod: false});
        await nextTick();
        const sent = (view.emitted("action") ?? []).map(([action]) => action as AgentViewAction).filter((action) => action.type === "composer.submit" || action.type === "command.run");
        expect(sent).toEqual([{type: "command.run", name: "outline", argsText: "第三章"}]);
        view.unmount();
    });

    it("空对话里只有一条重取的线之后开始聊：线在第一轮的用户消息之前、自成一行，第一轮照常有用户与助手两侧", async () => {
        const ctx = context();
        ctx.messages = [
            line("l1", "reloaded", 1),
            {kind: "user", id: "u1", timestamp: 2, intent: "normal", blocks: [{kind: "text", text: "第一问"}], contentOmitted: false},
            {kind: "assistant", id: "a1", timestamp: 3, status: "done", text: "第一答", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        ];
        ctx.now = 4;
        const view = mountView("zh-CN", {}, {ctx, plain: true});
        expect(view.findAll("[data-role='assistant']")).toHaveLength(1);
        expect(view.findAll("[data-role='user']")).toHaveLength(1);
        const html = view.html();
        expect(html.indexOf("已重新读取规则文件")).toBeGreaterThanOrEqual(0);
        expect(html.indexOf("已重新读取规则文件")).toBeLessThan(html.indexOf("第一问"));
        expect(view.get("[data-role='assistant']").find("[data-divider]").exists()).toBe(false);
        view.unmount();
    });
});

describe("被退回的结果（验收 29）", () => {
    it("展开整轮后宿主的节点组件只画作数的那一次，被退回的那次是一行，行上是渲染器写的退回原因", async () => {
        const rendered: string[] = [];
        const Answer = defineComponent({
            props: {call: {type: Object, required: true}},
            setup(props) {
                return () => {
                    rendered.push((props.call as {id: string}).id);
                    return h("div", {"data-answer": ""}, "答案卡片");
                };
            },
        });
        const plugin: AgentViewContribution = {
            source: "test:story",
            tools: [{
                id: "answer", toolNames: ["answer"], category: "interact", icon: "i-lucide-message-square-text", label: "交卷", presentation: "node", node: Answer, outcome: true,
                summary: (call) => (call.status === "error" ? `退回：${call.error ?? ""}` : ""),
            }],
        };
        const ctx = context();
        ctx.messages = [
            ctx.messages[0]!,
            {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: "q1", name: "answer", status: "error", args: {}, error: "41.20 不是读过的段落"}]},
            {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: "q2", name: "answer", status: "success", args: {}}]},
        ];
        const view = mountView("zh-CN", {}, {ctx, plain: true, registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, plugin])});
        await view.get("[data-turn-summary]").trigger("click");
        await view.get("[data-chain-summary]").trigger("click");
        expect(view.findAll("[data-answer]")).toHaveLength(1);
        expect(new Set(rendered)).toEqual(new Set(["q2"]));
        expect(view.text()).toContain("退回：41.20 不是读过的段落");
        view.unmount();
    });
});

describe("附注与条目渲染器（验收 28）", () => {
    function setup(entryComponent: ReturnType<typeof defineComponent>) {
        const plugin: AgentViewContribution = {source: "test:story", entries: [{id: "refs", customType: "story.refs", component: entryComponent}]};
        const note = (refs: string[]) => ({customType: "story.refs", text: `没核实的出处：${refs.join("、")}`, details: {refs}});
        const ctx = context();
        ctx.messages = [
            ctx.messages[0]!,
            {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "先查目录", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: "r1", name: "read", status: "success", args: {path: "a.md"}}], annotations: [note(["1.1"])]},
            {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "第 37 章", thinking: "", model: "m", contentOmitted: false, toolCalls: [], annotations: [note(["41.20"]), {customType: "story.other", text: "没有登记的附注"}]},
        ];
        return mountView("en-US", {}, {ctx, plain: true, registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, plugin])});
    }

    it("最终回复的附注在气泡里由宿主组件画，整轮收起后也在；组件收到附注、消息、ctx 与界面语言，发出的 action 到达宿主", async () => {
        const seen: string[] = [];
        const Refs = defineComponent({
            props: {annotation: {type: Object, required: true}, message: {type: Object, required: true}, ctx: {type: Object, required: true}, services: {type: Object, required: true}, locale: {type: String, required: true}},
            emits: ["action"],
            setup(props, {emit}) {
                return () => {
                    const refs = ((props.annotation as {details: {refs: string[]}}).details.refs);
                    seen.push(`${(props.message as {id: string}).id}:${props.locale}:${(props.ctx as AgentConversationContext).session?.id}`);
                    return h("button", {"data-ref": refs[0], onClick: () => emit("action", {type: "reference.open", target: `paragraph://${refs[0]}`})}, refs.join("、"));
                };
            },
        });
        const view = setup(Refs);
        const bubble = view.get("[data-final-reply]");
        await bubble.get("[data-ref='41.20']").trigger("click");
        expect(view.emitted("action")?.map((args) => args[0])).toEqual([{type: "reference.open", target: "paragraph://41.20"}]);
        expect(seen).toContain("a2:en-US:s1");
        expect(bubble.text()).toContain("没有登记的附注");
        // 过程里的中间 content：思维链展开后，附注在那段文字下面。
        expect(view.find("[data-ref='1.1']").exists()).toBe(false);
        await view.get("[data-turn-summary]").trigger("click");
        await view.get("[data-chain-summary]").trigger("click");
        expect(view.find(".acv-narration [data-ref='1.1']").exists()).toBe(true);
        view.unmount();
    });

    it("宿主组件抛错时这条附注退回自己的那一句，不画错误卡片", async () => {
        const Broken = defineComponent({
            setup() {
                return () => {
                    throw new Error("条目坏了");
                };
            },
        });
        const errors: unknown[] = [];
        const original = console.error;
        console.error = (...args: unknown[]) => errors.push(args[0]);
        try {
            const view = setup(Broken);
            await flushPromises();
            const bubble = view.get("[data-final-reply]");
            expect(bubble.text()).toContain("没核实的出处：41.20");
            expect(bubble.find("[data-render-failed]").exists()).toBe(false);
            expect(errors.some((message) => String(message).includes("条目 refs 的组件"))).toBe(true);
            view.unmount();
        } finally {
            console.error = original;
        }
    });

    it("没有文字的消息（只交了答案）的附注单独成一行，排在回复之后、不在回复气泡里，整轮收起后仍在", () => {
        const Refs = defineComponent({
            props: {annotation: {type: Object, required: true}},
            setup(props) {
                return () => h("span", {"data-ref": (props.annotation as {details: {refs: string[]}}).details.refs[0]});
            },
        });
        const plugin: AgentViewContribution = {source: "test:story", entries: [{id: "refs", customType: "story.refs", component: Refs}]};
        const ctx = context();
        ctx.messages = [
            ctx.messages[0]!,
            {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "第 37 章", thinking: "", model: "m", contentOmitted: false, toolCalls: []},
            {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [], annotations: [
                {customType: "story.refs", text: "没核实的出处：41.20", details: {refs: ["41.20"]}},
                {customType: "story.other", text: "没有登记的附注"},
            ]},
        ];
        const view = mountView("zh-CN", {}, {ctx, plain: true, registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, plugin])});
        const block = view.get("[data-annotations]");
        expect(block.find("[data-ref='41.20']").exists()).toBe(true);
        expect(block.text()).toContain("没有登记的附注");
        expect(view.get("[data-final-reply]").find("[data-ref]").exists()).toBe(false);
        expect(view.find("[data-error]").exists()).toBe(false);
        view.unmount();
    });
});

describe("宿主的详情组件（验收 21）", () => {
    it("工具详情组件收到服务与界面语言，它发出的 action 到达宿主", async () => {
        const seen: string[] = [];
        const Detail = defineComponent({
            props: {call: {type: Object, required: true}, ctx: {type: Object, required: true}, services: {type: Object, required: true}, locale: {type: String, required: true}},
            emits: ["action"],
            setup(props, {emit}) {
                return () => {
                    seen.push(`${props.locale}:${typeof (props.services as AgentConversationServices).resolveAttachmentUrl}`);
                    return h("button", {"data-detail-link": "", onClick: () => emit("action", {type: "reference.open", target: "chapter://c1"})});
                };
            },
        });
        const plugin: AgentViewContribution = {
            source: "test:plugin",
            tools: [{id: "lookup", toolNames: ["lookup"], category: "other", icon: "i-lucide-search", label: "查", presentation: "card", detail: Detail, summary: () => "雨夜"}],
        };
        const ctx = context();
        ctx.run = {status: "running", phase: ""};
        ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: "streaming", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: "k1", name: "lookup", status: "success", args: {}}]}];
        const view = mountView("en-US", {}, {ctx, plain: true, processDisclosure: "live", registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, plugin])});
        await view.get(".acv-steps .nb-collapsible-card button").trigger("click");
        await view.get("[data-detail-link]").trigger("click");
        expect(seen.at(-1)).toBe("en-US:function");
        expect(view.emitted("action")?.map((args) => args[0])).toEqual([{type: "reference.open", target: "chapter://c1"}]);
        view.unmount();
    });
});

describe("有子调用的卡片（Spec“有子调用的调用”，验收场景 37）", () => {
    const code: AgentViewContribution = {
        source: "test:code",
        tools: [{id: "code", toolNames: ["eval"], category: "other", icon: "i-lucide-square-code", label: "运行代码", presentation: "card", summary: (call) => String((call.args as {title?: string}).title ?? "")}],
    };
    const codeRegistry = createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, code]);
    const children = [
        {id: "n1", name: "read", status: "success" as const, args: {path: "大纲.md"}},
        {id: "n2", name: "write", status: "success" as const, args: {path: "第一章.md", content: "一"}},
        {id: "n3", name: "write", status: "denied" as const, args: {path: "第二章.md", content: "二"}},
    ];
    function withEval(call: Record<string, unknown>, running = false): AgentConversationContext {
        const ctx = context();
        ctx.run = running ? {status: "running", phase: ""} : ctx.run;
        ctx.now = 65_000;
        ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: running ? "streaming" : "done", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: "e1", name: "eval", args: {title: "批量改"}, ...call} as never]}];
        return ctx;
    }
    const card = (view: ReturnType<typeof mountView>) => view.get(".acv-steps .nb-collapsible-card");

    it("收起的卡片副标题写计数；改了文件与被拒的子调用紧跟着露出，只读的不露；展开后列出全部，收起的那几行不再重复", async () => {
        const view = mountView("zh-CN", {}, {ctx: withEval({status: "error", children}, true), plain: true, processDisclosure: "live", registry: codeRegistry});
        expect(card(view).text()).toContain("批量改 · 3 次操作 · 读了 1 个文件，改了 1 个");
        expect(view.findAll("[data-card-child]").map((row) => row.text())).toEqual([expect.stringContaining("第一章.md"), expect.stringContaining("第二章.md")]);
        await card(view).get("button").trigger("click");
        expect(view.findAll("[data-card-children] .nb-collapsible-row").length).toBe(3);
        expect(view.find("[data-card-child]").exists()).toBe(false);
        view.unmount();
    });

    it("运行中：副标题写已用时、已做几次操作与正在调的那一个（几个同时在跑时是最近受理的）；结束后不写用时", () => {
        const twoRunning = [children[0], {id: "n4", name: "read", status: "running", args: {path: "第十一章.md"}}, {id: "n5", name: "read", status: "running", args: {path: "第十二章.md"}}];
        const running = mountView("zh-CN", {}, {ctx: withEval({status: "running", startedAt: 3_000, children: twoRunning}, true), plain: true, processDisclosure: "live", registry: codeRegistry});
        expect(card(running).text()).toContain("批量改 · 1:02 · 已做 3 次操作 · 读取 第十二章.md");
        running.unmount();
        const done = mountView("zh-CN", {}, {ctx: withEval({status: "success", startedAt: 3_000, children}, true), plain: true, processDisclosure: "live", registry: codeRegistry});
        expect(card(done).text()).toContain("批量改 · 3 次操作");
        expect(card(done).text()).not.toContain("1:02");
        done.unmount();
    });

    it("收起时出错、参数无效、结果未知的子调用也露出来", () => {
        const failing = [children[0], {id: "n6", name: "read", status: "error", args: {path: "番外.md"}, error: "文件不存在"}, {id: "n7", name: "read", status: "invalid", args: {}}, {id: "n8", name: "write", status: "unknown", args: {path: "第三章.md", content: "一"}}];
        const view = mountView("zh-CN", {}, {ctx: withEval({status: "error", children: failing}, true), plain: true, processDisclosure: "live", registry: codeRegistry});
        expect(view.findAll("[data-card-child]").length).toBe(3);
        view.unmount();
    });

    it("父调用与子调用的详情各画各的放行来源（ui/agent-conversation-view.md 验收 46）", async () => {
        const approved = [{...children[0], approvedBy: "放行：只读"}, {...children[1], approvedBy: "放行：你批准的"}, children[2]];
        const view = mountView("zh-CN", {}, {ctx: withEval({status: "success", approvedBy: "放行：审批模式“全部放行”", children: approved}, true), plain: true, processDisclosure: "live", registry: codeRegistry});
        await card(view).get("button").trigger("click");
        const rows = view.findAll("[data-card-children] .nb-collapsible-row");
        await rows[1]!.get("button").trigger("click");
        expect(view.get("[data-tool-call-id='e1'] [data-tool-approved-by]").text()).toBe("放行：审批模式“全部放行”");
        expect(view.get("[data-tool-call-id='n2'] [data-tool-approved-by]").text()).toBe("放行：你批准的");
        expect(view.findAll("[data-tool-approved-by]").length).toBe(2);
        view.unmount();
    });

    it("原始视图在这次调用下缩进列出全部子调用", () => {
        const view = mountView("zh-CN", {}, {ctx: withEval({status: "error", children}), plain: true, registry: codeRegistry, viewMode: "raw"});
        expect(view.findAll(".acv-raw__nested").map((row) => row.text())).toEqual([expect.stringContaining("大纲.md"), expect.stringContaining("第一章.md"), expect.stringContaining("第二章.md")]);
        view.unmount();
    });
});

describe("运行中的投递开关（验收 23）", () => {
    function composing(status: "running" | "waiting" | "stopping", text: string, deliveries: {canSteer: boolean; canQueue: boolean}): AgentConversationContext {
        const ctx = context();
        ctx.run = {status, phase: ""};
        ctx.interaction = {...ctx.interaction, ...deliveries};
        ctx.composer = {...ctx.composer, draft: {text, version: 2}};
        return ctx;
    }
    const send = (view: ReturnType<typeof mountView>) => view.get("[data-composer-action='send']");

    it("运行中、等待回答与停止中都不允许投递时：能写，发送键禁用，标题与占位说明要等运行结束", () => {
        for (const status of ["running", "waiting", "stopping"] as const) {
            const view = mountView("zh-CN", {}, {ctx: composing(status, "加快节奏", {canSteer: false, canQueue: false}), plain: true});
            expect(send(view).attributes("disabled")).toBeDefined();
            expect(send(view).attributes("title")).toBe("运行结束后发送");
            expect(view.getComponent(PlainPromptEditor).props("placeholder")).toBe("运行结束后才能发送消息");
            expect(view.getComponent(PlainPromptEditor).props("readonly")).toBe(false);
            view.unmount();
        }
    });

    it("登记的命令照常可发，标题写“发送”；只许稍后发送时标题写“稍后发送”", () => {
        const command = mountView("zh-CN", {}, {ctx: composing("running", "/compact", {canSteer: false, canQueue: false}), plain: true});
        expect(send(command).attributes("disabled")).toBeUndefined();
        expect(send(command).attributes("title")).toBe("发送");
        command.unmount();
        const queue = mountView("zh-CN", {}, {ctx: composing("running", "加快节奏", {canSteer: false, canQueue: true}), plain: true});
        expect(send(queue).attributes("title")).toBe("稍后发送");
        queue.unmount();
    });
});

describe("渲染器出错（验收 15）", () => {
    it("插件的节点组件与摘要回调抛错：只有这一项降级为“此内容无法显示”，其余消息照常显示", async () => {
        const Boom = defineComponent({
            setup() {
                return () => {
                    throw new Error("节点坏了");
                };
            },
        });
        const plugin: AgentViewContribution = {
            source: "test:plugin",
            tools: [{
                id: "boom", toolNames: ["boom"], category: "interact", icon: "i-lucide-bomb", label: "炸", presentation: "node", node: Boom,
                summary: () => {
                    throw new Error("摘要坏了");
                },
            }],
        };
        const ctx = context();
        ctx.messages = [
            ctx.messages[0]!,
            {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "前面的回复照常显示", thinking: "", model: "m", toolCalls: [{id: "b1", name: "boom", status: "success", args: {}}], contentOmitted: false},
            {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "后面的回复也照常显示", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
        ];
        const view = mountView("zh-CN", {}, {ctx, registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, plugin]), plain: true});
        // 已结束的轮次默认收起，节点在过程里：先展开整轮。
        await view.get("[data-turn-summary]").trigger("click");
        expect(view.findAll("[data-render-failed]")).toHaveLength(1);
        expect(view.text()).toContain("此内容无法显示");
        expect(view.text()).toContain("后面的回复也照常显示");
        view.unmount();
    });
});

describe("运行中逐步展开（验收 22）", () => {
    function runningCtx(): AgentConversationContext {
        const ctx = context();
        ctx.run = {status: "running", phase: ""};
        ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: "streaming", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [
            {id: "r1", name: "read", status: "success", args: {path: "第一章.md"}},
            {id: "r2", name: "read", status: "running", args: {path: "第二章.md"}},
        ]}];
        return ctx;
    }

    it("live 时运行中的思维链与工具组展开，逐项列出；缺省时折叠", () => {
        const live = mountView("zh-CN", {}, {ctx: runningCtx(), plain: true, processDisclosure: "live"});
        expect(live.find(".acv-steps").exists()).toBe(true);
        expect(live.text()).toContain("第一章.md");
        live.unmount();
        const collapsed = mountView("zh-CN", {}, {ctx: runningCtx(), plain: true});
        expect(collapsed.find(".acv-steps").exists()).toBe(false);
        collapsed.unmount();
    });

    it("用户点开的思考在思维链重新分组（下一次读取把它并进工具组）后仍是展开的", async () => {
        const ctx = runningCtx();
        const reading = (id: string, path: string, status: "success" | "running") => ({kind: "assistant" as const, id, timestamp: 2, status: "streaming" as const, text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: `${id}:r`, name: "read", status, args: {path}}]});
        const thinking = {kind: "assistant" as const, id: "t1", timestamp: 2, status: "streaming" as const, text: "", thinking: "先想第二步\n要读第二章", model: "m", contentOmitted: false, toolCalls: []};
        ctx.messages = [ctx.messages[0]!, reading("a1", "第一章.md", "success"), thinking];
        const view = mountView("zh-CN", {}, {ctx, plain: true, processDisclosure: "live"});
        const row = view.findAll(".acv-steps button").find((button) => button.text().includes("先想第二步"));
        await row!.trigger("click");
        expect(view.text()).toContain("要读第二章");
        await view.setProps({ctx: {...ctx, messages: [...ctx.messages, reading("a2", "第二章.md", "running")]}});
        expect(view.text()).toContain("要读第二章");
        view.unmount();
    });

    it("运行出错结束：最新一轮仍展开，但思维链回到默认折叠", async () => {
        const ctx = runningCtx();
        const view = mountView("zh-CN", {}, {ctx, plain: true, processDisclosure: "live"});
        expect(view.find(".acv-steps").exists()).toBe(true);
        const failed = context();
        failed.messages = [ctx.messages[0]!, {...ctx.messages[1]!, status: "error", error: "连接断了"} as AgentConversationContext["messages"][number]];
        await view.setProps({ctx: failed});
        expect(view.find("[data-chain-summary]").exists()).toBe(true);
        expect(view.find(".acv-steps").exists()).toBe(false);
        view.unmount();
    });

    it("运行结束后回到折叠", async () => {
        const ctx = runningCtx();
        const view = mountView("zh-CN", {}, {ctx, plain: true, processDisclosure: "live"});
        const done = context();
        done.messages = [ctx.messages[0]!, {...ctx.messages[1]!, status: "done", toolCalls: [{id: "r1", name: "read", status: "success", args: {path: "第一章.md"}}, {id: "r2", name: "read", status: "success", args: {path: "第二章.md"}}]} as AgentConversationContext["messages"][number], {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "读完了。", thinking: "", model: "m", toolCalls: [], contentOmitted: false}];
        await view.setProps({ctx: done});
        expect(view.find(".acv-steps").exists()).toBe(false);
        view.unmount();
    });
});

describe("思考预览（验收 30）", () => {
    // 真实模型的思考摘要：几段粗体小标题首尾相接写在一个思考块里。
    function thinkingCtx(): AgentConversationContext {
        const ctx = context();
        ctx.run = {status: "running", phase: ""};
        ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: "streaming", text: "", thinking: "**Gathering arcs****Checking summaries**\n\n先看目录", model: "m", contentOmitted: false, toolCalls: [{id: "r1", name: "read", status: "running", args: {path: "a.md"}}]}];
        return ctx;
    }
    const thinkingRow = (view: ReturnType<typeof mountView>) => view.findAll(".acv-steps .nb-collapsible-row__detail").map((detail) => detail.text());

    it("折叠的思考露出去掉 Markdown 标记的第一段", () => {
        const view = mountView("zh-CN", {}, {ctx: thinkingCtx(), plain: true, processDisclosure: "live"});
        expect(thinkingRow(view)).toContain("Gathering arcs");
        expect(view.text()).not.toContain("**");
        view.unmount();
    });

    function reminderCtx(): AgentConversationContext {
        const ctx = context();
        ctx.messages = [...ctx.messages, {kind: "system", id: "n1", timestamp: 9, source: "reminder", label: "提醒", text: "**注意**：先存盘\n\n细节"}];
        return ctx;
    }

    it("折叠的提醒同样去掉标记，宿主注入时用宿主的", () => {
        const view = mountView("zh-CN", {}, {ctx: reminderCtx(), plain: true});
        expect(view.get(".acv-notice__text").text()).toBe("注意：先存盘");
        view.unmount();
        const injected = mountView("zh-CN", {}, {ctx: reminderCtx(), plain: true, markdownPreview: (text) => `宿主：${text.length}`});
        expect(injected.get(".acv-notice__text").text()).toBe(`宿主：${"**注意**：先存盘\n\n细节".length}`);
        injected.unmount();
    });

    it("宿主的 markdownPreview 抛错时这一行按缺省写法，只报一次", () => {
        const errors: unknown[] = [];
        const original = console.error;
        console.error = (...args: unknown[]) => errors.push(args[0]);
        try {
            const ctx = reminderCtx();
            ctx.messages = [...ctx.messages, {kind: "system", id: "n2", timestamp: 10, source: "reminder", label: "提醒", text: "*再*提醒"}];
            const view = mountView("zh-CN", {}, {ctx, plain: true, markdownPreview: () => {
                throw new Error("方言坏了");
            }});
            expect(view.findAll(".acv-notice__text").map((line) => line.text())).toEqual(["注意：先存盘", "再提醒"]);
            expect(errors.filter((message) => String(message).includes("markdownPreview"))).toHaveLength(1);
            view.unmount();
        } finally {
            console.error = original;
        }
    });

    it("宿主注入了 markdownPreview 时用它", () => {
        const view = mountView("zh-CN", {}, {ctx: thinkingCtx(), plain: true, processDisclosure: "live", markdownPreview: (text) => `宿主：${text.length}`});
        expect(thinkingRow(view)).toContain(`宿主：${"**Gathering arcs****Checking summaries**\n\n先看目录".length}`);
        view.unmount();
    });
});

describe("没有数据的区域不显示（验收 24）", () => {
    it("header 为 false 时没有顶栏；没有模型与思考档位时没有模型下拉；会话加载中时消息流显示加载中", () => {
        const ctx = context();
        ctx.messages = [];
        ctx.availability = {status: "loading", message: "", actions: []};
        const view = mountView("zh-CN", {}, {ctx, plain: true, header: false});
        expect(view.find("[aria-label='更多操作']").exists()).toBe(false);
        expect(view.find(".acv-model-picker__trigger").exists()).toBe(false);
        expect(view.text()).toContain("正在加载会话");
        view.unmount();

        const withModels = context();
        withModels.composer = {...withModels.composer, models: [{key: "m", label: "模型甲", supportsImages: false}], modelKey: "m"};
        const shown = mountView("zh-CN", {}, {ctx: withModels, plain: true});
        expect(shown.find(".acv-model-picker__trigger").exists()).toBe(true);
        shown.unmount();
    });

    it("不提供附件地址与触发菜单两项服务：附件显示不可用占位，编辑器只拿到 / 触发字符", async () => {
        const ctx = context();
        ctx.messages = [{kind: "user", id: "u1", timestamp: 1, intent: "normal", contentOmitted: false, blocks: [
            {kind: "text", text: "看图"},
            {kind: "attachment", locator: "session://attachments/草图.png", name: "草图.png", mimeType: "image/png", bytes: 10},
        ]}];
        const view = mountView("zh-CN", {}, {ctx, plain: true, bareServices: true});
        expect(view.find(".acv-user-content__image--missing").exists()).toBe(true);
        expect(view.find(".acv-user-content__image-button").exists()).toBe(false);
        expect(view.getComponent(PlainPromptEditor).props("triggers")).toEqual(["/"]);
        view.unmount();
    });
});

describe("宿主每秒换 now", () => {
    it("整体替换 ctx 打节拍时，已结束的轮次不重新整理", async () => {
        let calls = 0;
        const counting: AgentViewContribution = {
            source: "test:count",
            tools: [{id: "count", toolNames: ["count"], category: "mutate", icon: "i-lucide-pen", label: "计数", presentation: "line", summary: () => "", effects: () => {
                calls += 1;
                return {read: [], changed: []};
            }}],
        };
        const ctx = context();
        ctx.messages = [ctx.messages[0]!, {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "", thinking: "", model: "m", contentOmitted: false, toolCalls: [{id: "c1", name: "count", status: "success", args: {}}]}, {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "改好了。", thinking: "", model: "m", toolCalls: [], contentOmitted: false}];
        const view = mountView("zh-CN", {}, {ctx, plain: true, registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, counting])});
        const afterMount = calls;
        for (const now of [10, 11, 12]) await view.setProps({ctx: {...ctx, now}});
        expect(calls).toBe(afterMount);
        view.unmount();
    });

    it("停靠的事项不替换输入框；同步向导只收阻塞的，它在时停靠区收成一条；读屏状态区写来源", async () => {
        const docked = {kind: "approval" as const, id: "d1", toolCallId: "c-d1", tool: "write", args: {path: "user://a.md"}, preview: {state: "ready" as const, files: []}, source: {sessionId: "child-1", name: "核对员", icon: "i-lucide-bot"}};
        const blocking = {kind: "question" as const, id: "q1", toolCallId: "c-q1", questions: [{question: "视角？", options: [{label: "第一人称"}, {label: "第三人称"}]}]};
        const view = mountView("zh-CN", {}, {ctx: {...context(), pendingInputs: [docked]}});
        expect(view.find("[data-agent-dock]").exists()).toBe(true);
        expect(view.find("[data-agent-wizard]").exists()).toBe(false);
        expect(view.get(".acv-composer").isVisible()).toBe(true);
        expect(view.get("[role='status']").text()).toContain("子代理「核对员」：写入《a》");

        await view.setProps({ctx: {...context(), pendingInputs: [docked, blocking]}});
        expect(view.get("[data-agent-wizard]").text()).toContain("视角？");
        expect(view.get("[data-agent-wizard]").text()).not.toContain("核对员");
        expect(view.find("[data-dock-collapsed]").exists()).toBe(true);
        view.unmount();
    });

    /** bot 档的会话：档位由 `ctx.interaction.placement` 给。 */
    const dockCtx = (pendingInputs: AgentConversationContext["pendingInputs"], session = context().session): AgentConversationContext => ({...context(), session, interaction: {...context().interaction, placement: "dock", canCreate: false}, pendingInputs});

    /** 打开头上的溢出菜单，交回菜单项的文字。 */
    async function overflowLabels(view: ReturnType<typeof mountView>): Promise<string[]> {
        const trigger = view.get("[aria-label='更多操作']");
        await trigger.trigger("pointerdown", {button: 0, ctrlKey: false, pointerType: "mouse"});
        await trigger.trigger("keydown", {key: "Enter"});
        await flushPromises();
        return [...document.querySelectorAll("[role='menuitem']")].map((item) => item.textContent?.trim() ?? "");
    }

    it("用法档的改写历史：canMutateHistory 为假时消息上没有编辑、重新生成、从此处新开分支；canOpenTree 为假时溢出菜单里没有分支树", async () => {
        const labels = (view: ReturnType<typeof mountView>) => view.findAll("button[aria-label]").map((button) => button.attributes("aria-label"));
        const open = mountView("zh-CN", {}, {ctx: {...context(), interaction: {...context().interaction, canMutateHistory: true, canOpenTree: true}}});
        expect(labels(open)).toEqual(expect.arrayContaining(["编辑", "重新生成", "从此处新开分支"]));
        expect(await overflowLabels(open)).toContain("分支树");
        open.unmount();
        const pinned = mountView("zh-CN", {}, {ctx: {...context(), interaction: {...context().interaction, canMutateHistory: false, canOpenTree: false, placement: "dock", canCreate: false}}});
        expect(labels(pinned).filter((label) => ["编辑", "重新生成", "从此处新开分支"].includes(label!))).toEqual([]);
        const items = await overflowLabels(pinned);
        expect(items).toContain("原始视图");
        expect(items).not.toContain("分支树");
        pinned.unmount();
    });

    it("placement 为 dock：阻塞的提问与审批也进停靠区，输入框不隐藏、照常可用；不给时照旧进向导", async () => {
        const blocking = {kind: "question" as const, id: "q1", toolCallId: "c-q1", questions: [{question: "视角？", options: [{label: "第一人称"}, {label: "第三人称"}]}]};
        const docked = mountView("zh-CN", {}, {ctx: dockCtx([blocking])});
        expect(docked.get("[data-agent-dock]").text()).toContain("视角？");
        expect(docked.find("[data-agent-wizard]").exists()).toBe(false);
        expect(docked.get(".acv-composer").isVisible()).toBe(true);
        // 可用：不在 inert 里、编辑器可写。
        expect(docked.get(".acv-composer").element.closest("[inert]")).toBeNull();
        expect(docked.get(".acv-composer [contenteditable], .acv-composer textarea").attributes("readonly")).toBeUndefined();
        docked.unmount();
        const wizard = mountView("zh-CN", {}, {ctx: {...context(), pendingInputs: [blocking]}});
        expect(wizard.find("[data-agent-wizard]").exists()).toBe(true);
        expect(wizard.find("[data-agent-dock]").exists()).toBe(false);
        wizard.unmount();
    });

    it("placement 为 dock：“本会话都批准”一并提交同一会话里同一记住范围的其余审批，别的工具、别的会话的不动", async () => {
        const approval = (id: string, tool: string, source?: {sessionId: string; name: string; icon: string}) => ({kind: "approval" as const, id, toolCallId: `c-${id}`, tool, args: {}, preview: {state: "ready" as const, files: []}, ...(source === undefined ? {} : {source})});
        const child = {sessionId: "child-1", name: "核对员", icon: "i-lucide-bot"};
        const view = mountView("zh-CN", {}, {ctx: dockCtx([approval("a1", "write"), approval("a2", "shell"), approval("a3", "write"), approval("a4", "write", child)])});
        // bot 档停靠区默认收成安静的一行，点开后就地答（fusion.md 规则 3）。
        await view.get("[data-dock-expand]").trigger("click");
        await view.get("[data-approval-decision='allow-session']").trigger("click");
        const submitted = (view.emitted("action") ?? []).map(([action]) => action as AgentViewAction).filter((action) => action.type === "input.submit");
        expect(submitted.map((action) => action.type === "input.submit" ? [action.batchKey, action.resolutions, action.sessionId ?? null] : null)).toEqual([
            ["a1", {kind: "approval", decision: "allow-session"}, null],
            ["a3", {kind: "approval", decision: "allow-session"}, null],
        ]);
        view.unmount();
    });

    it("placement 为 dock：显示名都是 write 的 canon 写入与内置 write，“本会话都批准”不带过去；读屏播报写宿主给的标题", async () => {
        const approval = (id: string, toolId: string, title?: string) => ({kind: "approval" as const, id, toolCallId: `c-${id}`, tool: "write", toolId, ...(title === undefined ? {} : {title}), args: {}, preview: {state: "ready" as const, files: []}});
        const view = mountView("zh-CN", {}, {ctx: dockCtx([approval("a1", "nbook.canon.write", "修改设定"), approval("a2", "nbook.agent.write"), approval("a3", "nbook.canon.write", "修改设定")])});
        expect(view.get("[role='status']").text()).toContain("修改设定");
        await view.get("[data-dock-expand]").trigger("click");
        await view.get("[data-approval-decision='allow-session']").trigger("click");
        const submitted = (view.emitted("action") ?? []).map(([action]) => action as AgentViewAction).filter((action) => action.type === "input.submit");
        expect(submitted.map((action) => action.type === "input.submit" ? action.batchKey : null)).toEqual(["a1", "a3"]);
        view.unmount();
    });

    it("placement 为 dock：答完一个，焦点到停靠区的容器（不落到按钮上）；都答完回到输入框；换了会话不算答完", async () => {
        const question = (id: string, text: string) => ({kind: "question" as const, id, toolCallId: `c-${id}`, questions: [{question: text, options: [{label: "是"}, {label: "否"}]}]});
        const view = mountView("zh-CN", {}, {ctx: dockCtx([question("q1", "第一问"), question("q2", "第二问")])});
        view.get<HTMLElement>("[data-agent-dock] button:not(:disabled)").element.focus();
        expect(view.get("[data-agent-dock]").element.contains(document.activeElement)).toBe(true);
        await view.setProps({ctx: dockCtx([question("q2", "第二问")])});
        await flushPromises();
        expect(document.activeElement).toBe(view.get("[data-agent-dock]").element);
        await view.setProps({ctx: dockCtx([])});
        await flushPromises();
        expect(view.get(".acv-composer").element.contains(document.activeElement)).toBe(true);
        // 换到另一个 bot 档的会话：前一个会话的事项不在了，不是答完，焦点不动。
        await view.setProps({ctx: dockCtx([question("q3", "第三问")])});
        view.get<HTMLElement>("[data-agent-dock] button:not(:disabled)").element.focus();
        const focused = document.activeElement;
        await view.setProps({ctx: dockCtx([question("q4", "第四问")], {...context().session!, id: "other-session"})});
        await flushPromises();
        // 焦点没被挪到停靠区的容器上：还在原来那个按钮上，或随按钮卸载落回页面。
        expect(document.activeElement).not.toBe(view.get("[data-agent-dock]").element);
        expect(document.activeElement === focused || document.activeElement === document.body).toBe(true);
        view.unmount();
    });


    it("会话给了头像：顶栏画头像图片，不画 Profile 图标；头像读不出来时换回图标，换了地址再取，换回取不出来过的那个地址时也重新取；不给时照旧画图标", async () => {
        const withAvatar = mountHeadView({ctx: {...context(), session: {...context().session!, title: "星璃", avatar: "/api/nbook.bots/avatar/lyra?v=p"}}});
        expect(withAvatar.get<HTMLImageElement>("[data-header-avatar]").attributes("src")).toBe("/api/nbook.bots/avatar/lyra?v=p");
        expect(withAvatar.find(".acv-head__icon").exists()).toBe(false);
        await withAvatar.get("[data-header-avatar]").trigger("error");
        expect(withAvatar.find("[data-header-avatar]").exists()).toBe(false);
        expect(withAvatar.find(".acv-head__icon").exists()).toBe(true);
        // 同一个挂着的顶栏：换成别的头像，再恢复成内容相同、地址也相同的那一个（内容寻址的地址会复用）。
        const avatarAt = (avatar: string) => ({ctx: {...context(), session: {...context().session!, title: "星璃", avatar}}});
        await withAvatar.setProps(avatarAt("/api/nbook.bots/avatar/lyra?v=u"));
        expect(withAvatar.get<HTMLImageElement>("[data-header-avatar]").attributes("src")).toBe("/api/nbook.bots/avatar/lyra?v=u");
        await withAvatar.setProps(avatarAt("/api/nbook.bots/avatar/lyra?v=p"));
        expect(withAvatar.get<HTMLImageElement>("[data-header-avatar]").attributes("src")).toBe("/api/nbook.bots/avatar/lyra?v=p");
        withAvatar.unmount();
        const plain = mountHeadView();
        expect(plain.find("[data-header-avatar]").exists()).toBe(false);
        expect(plain.find(".acv-head__icon").exists()).toBe(true);
        plain.unmount();
    });

    it("含进行中调用的轮次不自动收起：后台命令转了后台、这一轮回复完了，节点还在眼前", () => {
        const background = {id: "c1", name: "shell", status: "success" as const, args: {command: "bun run build", async: true}, invocation: "inv-1", result: {text: "已转到后台", truncated: false}};
        const ctx = (activeCalls?: string[]): AgentConversationContext => ({
            ...context(),
            messages: [
                {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "构建一下"}], contentOmitted: false},
                {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "", thinking: "", model: "m", toolCalls: [background], contentOmitted: false},
                {kind: "assistant", id: "a2", timestamp: 3, status: "done", text: "构建在后台跑。", thinking: "", model: "m", toolCalls: [], contentOmitted: false},
            ],
            ...(activeCalls === undefined ? {} : {activeCalls}),
        });
        const active = mountView("zh-CN", {}, {ctx: ctx(["inv-1"])});
        expect(active.find("[data-node]").exists()).toBe(true);
        active.unmount();
        const settled = mountView("zh-CN", {}, {ctx: ctx()});
        expect(settled.find("[data-node]").exists()).toBe(false);
        settled.unmount();
    });

    it("子会话的头左边只有返回，发 session.select 到直接的父会话（path 的最后一项）；没有面包屑", async () => {
        const session = {...context().session!, path: [{id: "root", title: "主创"}, {id: "child", title: "核对员"}]};
        const view = mountHeadView({ctx: {...context(), session}, newSession: true});
        expect(view.find("[data-header-new]").exists()).toBe(false);
        expect(view.find("nav").exists()).toBe(false);
        await view.get("[data-header-back]").trigger("click");
        expect(view.emitted("action")).toEqual([[{type: "session.select", sessionId: "child"}]]);
        view.unmount();
    });

    it("顶层会话左边是新建；没选会话时写“新对话”、图标用新会话的 Profile，左边空、没有“⋯”", async () => {
        const view = mountHeadView({newSession: true, draftProfile: {name: "主创", icon: "i-lucide-sparkles"}});
        await view.get("[data-header-new]").trigger("click");
        expect(view.emitted("action")).toEqual([[{type: "session.create"}]]);
        expect(view.get("[data-header-title]").text()).toBe("第三章");

        await view.setProps({ctx: {...context(), session: null}});
        expect(view.get("[data-header-title]").text()).toBe("新对话");
        expect(view.find(".i-lucide-sparkles").exists()).toBe(true);
        expect(view.find("[data-header-new]").exists()).toBe(false);
        expect(view.find("[data-header-more]").exists()).toBe(false);
        view.unmount();
    });

    it("有会话列表时点标题打开它，aria-expanded 跟着；插槽的 close 关掉它", async () => {
        const view = mountHeadView({sessions: true});
        const title = view.get("[data-header-sessions]");
        expect(title.attributes("aria-expanded")).toBe("false");
        await title.trigger("click");
        await flushPromises();
        expect(title.attributes("aria-expanded")).toBe("true");
        expect(document.querySelector("[data-probe-sessions]")).not.toBeNull();
        (document.querySelector("[data-probe-close]") as HTMLButtonElement).click();
        await flushPromises();
        expect(title.attributes("aria-expanded")).toBe("false");
        view.unmount();
    });

    it("给了 headTargets 时三列送到外面、内容里不画头；收回时回到内容里，开着的会话列表不关", async () => {
        const targets = headTargets();
        const view = mountHeadView({sessions: true, newSession: true, trailing: true, headTargets: targets});
        await flushPromises();
        expect(targets.start.querySelector("[data-header-new]")).not.toBeNull();
        expect(targets.title.textContent).toContain("第三章");
        expect(targets.end.querySelector("[data-probe-trailing]")).not.toBeNull();
        expect(targets.end.querySelector("[data-header-more]")).not.toBeNull();
        expect(view.get("[data-agent-head]").isVisible()).toBe(false);

        // 按下由宿主转来：改 sessionsOpen。
        await view.setProps({sessionsOpen: true});
        await flushPromises();
        expect(document.querySelector("[data-probe-sessions]")).not.toBeNull();
        await view.setProps({headTargets: null});
        await flushPromises();
        expect(targets.title.textContent).toBe("");
        expect(view.get("[data-agent-head] [data-header-title]").text()).toBe("第三章");
        expect(document.querySelector("[data-probe-sessions]")).not.toBeNull();
        view.unmount();
    });
});

describe("第一屏（Spec“消息”的空状态）", () => {
    const WELCOME: AgentWelcomeView = {
        title: "NeuroBook 创作工作区",
        recent: [{id: "s2", title: "第三章节奏调整", at: 3}, {id: "s3", title: "", at: 2}, {id: "s4", title: "查错别字", at: 1}, {id: "s5", title: "第四条不显示", at: 0}],
        total: 12,
        starters: [{text: "帮我润色一段环境描写", icon: "i-lucide-feather"}, {text: "规划第三幕的细纲"}, {text: "一致性体检"}, {text: "第四条不显示"}],
    };
    const empty = (): AgentConversationContext => ({...context(), session: null, messages: []});

    /** 像宿主那样处理输入框的动作：`composer.fill` 换草稿、加版本，视图跟着换编辑器里的文字。 */
    function mountWelcome(welcome: AgentWelcomeView | null, ctx = empty(), extra: {readonly newSession?: boolean} = {}) {
        const current = shallowRef<AgentConversationContext>(ctx);
        const actions: AgentViewAction[] = [];
        const Host = defineComponent({
            setup: () => () => h(AgentConversationView, {
                ctx: current.value,
                registry,
                locale: "zh-CN",
                services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})},
                welcome,
                ...extra,
                onAction: (action: AgentViewAction) => {
                    actions.push(action);
                    const composer = applyComposerAction(current.value.composer, action);
                    if (composer !== null) current.value = {...current.value, composer};
                },
            }, {sessions: ({close}: {close: () => void}) => h("div", {"data-probe-sessions": ""}, [h("button", {type: "button", onClick: close}, "关")])}),
        });
        const wrapper = mount(Host, {attachTo: document.body});
        return {wrapper, actions};
    }

    it("canCreate 为 false 且会话不带身份：给了 welcome 也不画第一屏，头上不画新建；为 true 时照画", () => {
        const bot = mountWelcome(WELCOME, {...empty(), session: context().session, interaction: {...context().interaction, canCreate: false}}, {newSession: true});
        expect(bot.wrapper.find("[data-agent-welcome]").exists()).toBe(false);
        expect(bot.wrapper.get(".acv-stream__empty").text()).toBe("还没有消息");
        expect(bot.wrapper.find("[data-header-new]").exists()).toBe(false);
        bot.wrapper.unmount();
        const plain = mountWelcome(WELCOME, {...empty(), session: context().session}, {newSession: true});
        expect(plain.wrapper.find("[data-agent-welcome]").exists()).toBe(true);
        expect(plain.wrapper.find("[data-header-new]").exists()).toBe(true);
        plain.wrapper.unmount();
    });

    describe("bot 档（会话带 identity，验收 57）", () => {
        const LYRA = {name: "星璃", avatar: "/api/nbook.bots/avatar/lyra?v=p"};
        const botCtx = (patch: Partial<AgentConversationContext> = {}): AgentConversationContext => ({
            ...empty(), session: {...context().session!, identity: LYRA}, interaction: {...context().interaction, canCreate: false, placement: "dock"}, ...patch,
        });

        it("画头像、名字与起手式，不画最近对话与“查看全部”；说明写“和星璃说点什么，或点一条试试”；点起手式填进输入框", async () => {
            const {wrapper, actions} = mountWelcome(WELCOME, botCtx(), {newSession: true});
            expect(wrapper.get("[data-agent-welcome] h2").text()).toBe("星璃");
            expect(wrapper.get<HTMLImageElement>("[data-welcome-avatar]").attributes("src")).toBe(LYRA.avatar);
            expect(wrapper.get("[data-agent-welcome]").text()).toContain("和星璃说点什么，或点一条试试");
            expect(wrapper.get("[data-agent-welcome]").text()).not.toContain("从最近对话继续");
            expect(["[data-welcome-recent]", "[data-welcome-session]", "[data-welcome-all]"].map((selector) => wrapper.find(selector).exists())).toEqual([false, false, false]);
            expect(wrapper.findAll("[data-welcome-starter]")).toHaveLength(3);
            await wrapper.findAll("[data-welcome-starter]")[0]!.trigger("click");
            await flushPromises();
            expect(actions).toContainEqual({type: "composer.fill", text: "帮我润色一段环境描写"});
            wrapper.unmount();
        });

        it("没有起手式时说明写“和星璃说点什么”、不画起手式一块；头像读不出来时退回星标徽章", async () => {
            const {wrapper} = mountWelcome({...WELCOME, starters: []}, botCtx());
            expect(wrapper.get("[data-agent-welcome]").text()).toContain("和星璃说点什么");
            expect(wrapper.get("[data-agent-welcome]").text()).not.toContain("点一条试试");
            expect(wrapper.find("[data-welcome-starters]").exists()).toBe(false);
            await wrapper.get("[data-welcome-avatar]").trigger("error");
            expect(wrapper.find("[data-welcome-avatar]").exists()).toBe(false);
            expect(wrapper.find(".acv-welcome__badge").exists()).toBe(true);
            wrapper.unmount();
        });

        it("起手式在第一屏出现之后才到：头像与名字原样留着，起手式补在下面", async () => {
            const welcome = shallowRef<AgentWelcomeView>({...WELCOME, starters: []});
            const view = mount(defineComponent({setup: () => () => h(AgentConversationView, {ctx: botCtx(), registry, locale: "zh-CN", services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})}, welcome: welcome.value})}), {attachTo: document.body});
            const avatar = view.get("[data-welcome-avatar]").element;
            expect(view.find("[data-welcome-starter]").exists()).toBe(false);
            welcome.value = WELCOME;
            await view.vm.$forceUpdate();
            await flushPromises();
            expect(view.findAll("[data-welcome-starter]")).toHaveLength(3);
            expect(view.get("[data-welcome-avatar]").element).toBe(avatar);
            expect(view.get("[data-agent-welcome] h2").text()).toBe("星璃");
            view.unmount();
        });

        it("会话档的第一屏不受 identity 的写法影响：canCreate 为真、没有 identity 时与改动前相同", () => {
            const {wrapper} = mountWelcome(WELCOME);
            expect(wrapper.find("[data-welcome-avatar]").exists()).toBe(false);
            expect(wrapper.get("[data-agent-welcome]").text()).toContain("从最近对话继续写，或试试下面的指令");
            expect(wrapper.find("[data-welcome-all]").exists()).toBe(true);
            wrapper.unmount();
        });

        it("没有指令可点时，说明不提“下面的指令”", () => {
            const {wrapper} = mountWelcome({...WELCOME, starters: []});
            expect(wrapper.get(".acv-welcome__subtitle").text()).toBe("从最近对话继续写，或在下面输入");
            wrapper.unmount();
        });
    });

    describe("岗位不可用或已归档（验收 58）", () => {
        const unavailable = {status: "profile-unavailable" as const, title: "还没有可用的模型", message: "星璃要用模型才能回话", icon: "i-lucide-triangle-alert", actions: [{id: "bind", label: "去绑定"}]};
        const archived = {status: "archived" as const, message: "这个会话已归档", actions: [{id: "restore", label: "恢复"}]};

        for (const [name, availability, action] of [["profile-unavailable", unavailable, "bind"], ["archived", archived, "restore"]] as const) {
            it(`${name}：起手式不可点、点了不填输入框；标题行右边是恢复动作，点了发 availability.act；输入框上方的按钮仍只有一份`, async () => {
                for (const mode of ["bot", "session"] as const) {
                    const base = mode === "bot" ? {...empty(), session: {...context().session!, identity: {name: "星璃"}}, interaction: {...context().interaction, canCreate: false}} : {...empty(), session: context().session};
                    const {wrapper, actions} = mountWelcome(WELCOME, {...base, availability});
                    const starter = wrapper.findAll("[data-welcome-starter]")[0]!;
                    expect(starter.attributes("aria-disabled")).toBe("true");
                    // 聚焦时提示即时显示：写 availability 的标题，没有标题时写说明。
                    (starter.element as HTMLElement).focus();
                    await flushPromises();
                    expect(document.querySelector("[role='tooltip']")?.textContent).toBe(availability.status === "profile-unavailable" ? availability.title : availability.message);
                    await starter.trigger("click");
                    await flushPromises();
                    expect(actions.some((item) => item.type === "composer.fill")).toBe(false);
                    expect(wrapper.find(".acv-welcome__hint").exists()).toBe(false);
                    await wrapper.get(`[data-welcome-action='${action}']`).trigger("click");
                    expect(actions).toContainEqual({type: "availability.act", action});
                    expect(wrapper.findAll(`[data-availability-action='${action}']`)).toHaveLength(1);
                    wrapper.unmount();
                }
            });
        }

        it("bot 档点不了时说明不再邀请“点一条试试”；会话档的说明照旧", async () => {
            const botBase = {...empty(), session: {...context().session!, identity: {name: "星璃"}}, interaction: {...context().interaction, canCreate: false}};
            const bot = mountWelcome(WELCOME, {...botBase, availability: unavailable});
            expect(bot.wrapper.get(".acv-welcome__subtitle").text()).toBe("和星璃说点什么");
            bot.wrapper.unmount();
            const plain = mountWelcome(WELCOME, {...empty(), session: context().session, availability: unavailable});
            expect(plain.wrapper.get(".acv-welcome__subtitle").text()).toBe("从最近对话继续写，或试试下面的指令");
            plain.wrapper.unmount();
        });

        it("load-error：起手式不可点，但不换按钮、不留“点击填入”，重试只在输入框上方有一份；没有原因文字时悬停写指令全文", async () => {
            const loadError = {status: "load-error" as const, message: "打不开这个会话", actions: [{id: "retry", label: "重试"}]};
            const {wrapper, actions} = mountWelcome(WELCOME, {...empty(), session: context().session, availability: loadError});
            const starter = wrapper.findAll("[data-welcome-starter]")[0]!;
            expect(starter.attributes("aria-disabled")).toBe("true");
            expect(wrapper.find("[data-welcome-action]").exists()).toBe(false);
            expect(wrapper.find(".acv-welcome__hint").exists()).toBe(false);
            expect(wrapper.findAll("[data-availability-action='retry']")).toHaveLength(1);
            await starter.trigger("click");
            expect(actions.some((item) => item.type === "composer.fill")).toBe(false);
            wrapper.unmount();

            const silent = mountWelcome(WELCOME, {...empty(), session: context().session, availability: {status: "archived", message: "", actions: [{id: "restore", label: "恢复"}]}});
            (silent.wrapper.findAll("[data-welcome-starter]")[0]!.element as HTMLElement).focus();
            await flushPromises();
            expect(document.querySelector("[role='tooltip']")?.textContent).toBe("帮我润色一段环境描写");
            silent.wrapper.unmount();
        });

        it("unselected 与 empty（没有会话可发言的宿主，例如 Lab 样张）：第一屏与改动前相同，起手式照常可点", async () => {
            for (const status of ["unselected", "empty"] as const) {
                const {wrapper, actions} = mountWelcome(WELCOME, {...empty(), availability: {status, message: "", actions: []}});
                const starter = wrapper.findAll("[data-welcome-starter]")[0]!;
                expect(starter.attributes("aria-disabled")).toBeUndefined();
                expect(wrapper.find(".acv-welcome__hint").exists()).toBe(true);
                await starter.trigger("click");
                expect(actions).toContainEqual({type: "composer.fill", text: "帮我润色一段环境描写"});
                wrapper.unmount();
            }
        });

        it("ready 时起手式可点、没有恢复动作", async () => {
            const {wrapper, actions} = mountWelcome(WELCOME);
            const starter = wrapper.findAll("[data-welcome-starter]")[0]!;
            expect(starter.attributes("aria-disabled")).toBeUndefined();
            expect(wrapper.find("[data-welcome-action]").exists()).toBe(false);
            await starter.trigger("click");
            expect(actions).toContainEqual({type: "composer.fill", text: "帮我润色一段环境描写"});
            wrapper.unmount();
        });
    });

    it("三块各只显示前 3 条；标题由宿主给，空标题写未命名会话；没有最近对话与指令时两块都不画；没给 welcome 时写还没有消息", async () => {
        const {wrapper} = mountWelcome(WELCOME);
        expect(wrapper.get("[data-agent-welcome] h2").text()).toBe("NeuroBook 创作工作区");
        expect(wrapper.findAll("[data-welcome-session]").map((card) => card.text())).toEqual([expect.stringContaining("第三章节奏调整"), expect.stringContaining("未命名会话"), expect.stringContaining("查错别字")]);
        expect(wrapper.get("[data-welcome-all]").text()).toContain("查看全部（12）");
        expect(wrapper.findAll("[data-welcome-starter]")).toHaveLength(3);
        wrapper.unmount();

        const bare = mountWelcome({recent: [], total: 0, starters: []});
        expect(bare.wrapper.find("[data-welcome-recent]").exists()).toBe(false);
        expect(bare.wrapper.find("[data-welcome-starters]").exists()).toBe(false);
        expect(bare.wrapper.get("[data-agent-welcome]").text()).toContain("开始一段对话");
        bare.wrapper.unmount();

        const none = mountWelcome(null);
        expect(none.wrapper.find("[data-agent-welcome]").exists()).toBe(false);
        expect(none.wrapper.get(".acv-stream__empty").text()).toBe("还没有消息");
        none.wrapper.unmount();
    });

    it("点卡片切到那个会话；查看全部打开会话列表；点指令后输入框里是这段文字，焦点在输入框", async () => {
        const {wrapper, actions} = mountWelcome(WELCOME);
        await wrapper.get("[data-welcome-session='s2']").trigger("click");
        expect(actions).toContainEqual({type: "session.select", sessionId: "s2"});

        await wrapper.get("[data-welcome-all]").trigger("click");
        await flushPromises();
        expect(document.querySelector("[data-probe-sessions]")).not.toBeNull();

        await wrapper.findAll("[data-welcome-starter]")[1]!.trigger("click");
        await flushPromises();
        await nextTick();
        expect((wrapper.getComponent(PlainPromptEditor).get("textarea").element as HTMLTextAreaElement).value).toBe("规划第三幕的细纲");
        expect(document.activeElement?.closest(".acv-composer")).not.toBeNull();
        wrapper.unmount();
    });
});

describe("登记的顶栏动作（验收 36）", () => {
    it("允许常驻的按 order 取前两个放在顶栏，其余进溢出菜单、排在原始视图之前；点了发出它的 action", async () => {
        const action = (id: string) => ({type: `lab:${id}` as const});
        const headers: AgentViewContribution = {source: "lab:header", headerActions: [
            {id: "c", order: 30, icon: "i-lucide-activity", label: "第三个", target: {kind: "action", action: action("c")}, pinnable: true},
            {id: "a", order: 10, icon: "i-lucide-activity", label: "第一个", target: {kind: "action", action: action("a")}, pinnable: true, badge: () => 2},
            {id: "b", order: 20, icon: "i-lucide-activity", label: "第二个", target: {kind: "action", action: action("b")}, pinnable: true},
            {id: "d", order: 5, icon: "i-lucide-activity", label: "不常驻的", target: {kind: "action", action: action("d")}, pinnable: false},
            {id: "hidden", icon: "i-lucide-activity", label: "看不见的", target: {kind: "action", action: action("hidden")}, pinnable: true, when: () => false},
        ]};
        const view = mountView("zh-CN", {}, {registry: createAgentViewRegistry([builtinRolesContribution, builtinToolsContribution, builtinMessageActionsContribution, builtinComposerContribution, headers])});
        expect(view.findAll("[data-header-action]").map((button) => [button.attributes("data-header-action"), button.attributes("aria-label")])).toEqual([["a", "第一个 (2)"], ["b", "第二个"]]);
        const menu = view.findAllComponents({name: "DropdownMenu"}).find((item) => (item.props("items") as {id: string}[]).some((entry) => entry.id === "toggle-view-mode"))!;
        expect((menu.props("items") as {id: string; label: string}[]).map((entry) => entry.id).slice(-3)).toEqual(["header:d", "header:c", "toggle-view-mode"]);
        await view.get("[data-header-action='a']").trigger("click");
        menu.vm.$emit("select", "header:c");
        expect(view.emitted("action")).toEqual([[{type: "lab:a"}], [{type: "lab:c"}]]);
        view.unmount();
    });
});

describe("头上的视图切换（Spec“顶栏”）", () => {
    it("viewSwitch 才画；一按就换并发出 update:viewMode；盖着一页时不画，“⋯”里的切换照旧在", async () => {
        const plain = mountView("zh-CN");
        expect(plain.find("[data-header-views]").exists()).toBe(false);
        plain.unmount();

        const view = mountView("zh-CN", {}, {viewSwitch: true});
        const chosen = () => view.get("[data-header-views] [aria-checked='true']").attributes("data-value");
        expect(chosen()).toBe("turns");
        expect(view.find("[data-raw-view]").exists()).toBe(false);
        await view.get("[data-header-views] [data-value='raw']").trigger("click");
        expect(chosen()).toBe("raw");
        expect(view.find("[data-raw-view]").exists()).toBe(true);
        expect(view.emitted("update:viewMode")).toEqual([["raw"]]);
        await view.setProps({covered: true});
        expect(view.find("[data-header-views]").exists()).toBe(false);
        const menu = view.findAllComponents({name: "DropdownMenu"}).find((item) => (item.props("items") as {id: string}[]).some((entry) => entry.id === "toggle-view-mode"))!;
        await view.setProps({covered: false});
        menu.vm.$emit("select", "toggle-view-mode");
        await nextTick();
        expect(chosen()).toBe("turns");
        view.unmount();
    });
});

describe("模型铭牌、轮末汇总与出错气泡", () => {
    const reply = (over: Partial<AssistantMessageView> = {}): AssistantMessageView => ({kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "好的", thinking: "", model: "deepseek/v4", toolCalls: [], contentOmitted: false, ...over});
    const composerOf = (over: Partial<AgentConversationContext["composer"]> = {}): AgentConversationContext["composer"] => ({
        ...context().composer,
        models: [{key: "deepseek/v4", label: "DeepSeek V4", supportsImages: false}],
        ...over,
    });

    it("铭牌写显示名与这条回复自己的思考档，星标随档；没记档时没有右格，表里没有的模型去掉服务商前缀写原名", () => {
        const plate = (message: AssistantMessageView) => {
            const view = mountView("zh-CN", {}, {ctx: {...context(), composer: composerOf({thinking: "low"}), messages: [context().messages[0]!, message]}});
            const element = view.get("[data-model-plate]");
            const result = {name: element.get("[data-model-plate-name]").text(), level: element.find("[data-model-plate-level]").exists() ? element.get("[data-model-plate-level]").text() : null, mark: element.find("[data-thinking-mark]").exists() ? element.get("[data-thinking-mark]").attributes("data-thinking-mark") : null};
            view.unmount();
            return result;
        };
        // 输入框此刻选着“低”，铭牌仍写当时的“高”。
        expect(plate(reply({effort: "high"}))).toEqual({name: "DeepSeek V4", level: "高", mark: "high"});
        expect(plate(reply({model: "gone/old-model"}))).toEqual({name: "old-model", level: null, mark: null});
    });

    it("轮末用量常驻，点开写输入、输出、缓存命中率与精确费用，再点收起", async () => {
        const view = mountView("zh-CN", {}, {ctx: {...context(), messages: [context().messages[0]!, reply({usage: {input: 19_600, output: 500, cacheRead: 11_800, cacheWrite: 0, cost: 0.012345}})]}});
        const trigger = view.get("button[data-turn-usage]");
        expect(trigger.text()).toContain("31.9k tok");
        expect(trigger.text()).toContain("$0.01");
        expect(trigger.findAll("[class*='i-lucide']").map((icon) => icon.classes()[0])).toEqual(["i-lucide-chevron-down"]);
        await trigger.trigger("click");
        const cell = (id: string) => view.get(`[data-usage-cell='${id}'] dd`).text();
        expect([cell("input"), cell("output"), cell("cacheRead"), cell("cost")]).toEqual(["19.6k", "500", "11.8k", "$0.012345"]);
        expect(view.get("[data-usage-hit]").text()).toBe("缓存命中 38%");
        await trigger.trigger("click");
        expect(trigger.attributes("aria-expanded")).toBe("false");
        view.unmount();
    });

    it("最新一轮出错：重试发 run.continue，换模型打开选模型，详情写状态码与原文；有故障浮签时只留文字与详情，历史里的出错也一样", async () => {
        const error: MessageView = {kind: "error", id: "e1", timestamp: 3, message: "模型服务出错（400）。", retryable: true, detail: {status: 400, message: "invalid argument"}};
        const base = {...context(), composer: composerOf({resume: "error", roles: [{key: "role:main", name: "主力", axis: "gradient", modelLabel: "M"}]}), messages: [context().messages[0]!, error]};
        const view = mountView("zh-CN", {}, {ctx: base});
        await view.get("[data-error-retry]").trigger("click");
        expect(view.emitted("action")).toContainEqual([{type: "run.continue"}]);
        await view.get("[data-error-switch]").trigger("click");
        expect(view.get("[data-model-picker]").attributes("aria-expanded")).toBe("true");
        expect(view.emitted("action")!.flat()).not.toContainEqual({type: "model.pick"});
        await view.get("[data-error-detail]").trigger("click");
        expect(view.get("[data-error] dl").text()).toContain("invalid argument");

        await view.setProps({ctx: {...base, composer: {...base.composer, fault: {title: "额度用完了", message: "", actions: []}}}});
        expect([view.find("[data-error-retry]").exists(), view.find("[data-error-switch]").exists(), view.find("[data-error-detail]").exists()]).toEqual([false, false, true]);

        await view.setProps({ctx: {...base, composer: composerOf({resume: null}), messages: [...base.messages, {...context().messages[0]!, id: "u9"}, reply()]}});
        expect([view.find("[data-error-retry]").exists(), view.find("[data-error-switch]").exists(), view.find("[data-error-detail]").exists()]).toEqual([false, false, true]);
        view.unmount();
    });
});

describe("宿主放进“⋯”的菜单项", () => {
    const hostMenu = [{id: "float", label: "在独立窗口打开"}];
    const menuOf = (view: ReturnType<typeof mountView>) => view.findAllComponents({name: "DropdownMenu"}).find((item) => (item.props("items") as {id: string; label: string}[]).some((entry) => entry.label === "在独立窗口打开"));

    it("排在内置项后面、隔一条线，选了发 hostMenu；没选会话时只有宿主的几项", async () => {
        const view = mountView("zh-CN");
        expect(menuOf(view)).toBeUndefined();
        await view.setProps({hostMenu});
        const items = menuOf(view)!.props("items") as {id: string; separator?: boolean}[];
        expect(items.at(-2)?.separator).toBe(true);
        expect(items.some((item) => item.id === "toggle-view-mode")).toBe(true);
        menuOf(view)!.vm.$emit("select", items.at(-1)!.id);
        expect(view.emitted("hostMenu")).toEqual([["float"]]);

        await view.setProps({ctx: {...context(), session: null}});
        expect(view.find("[data-header-more]").exists()).toBe(true);
        expect((menuOf(view)!.props("items") as unknown[])).toHaveLength(1);
        view.unmount();
    });
});

describe("只有表情的用户消息不画气泡（Spec“消息”）", () => {
    // 宿主的判断：拼起来去掉空白后恰好是一个表情写法。
    const promptBareness = (texts: readonly string[]): boolean => texts.join("").trim() === ":lyra/开心:";
    function bareCtx(): AgentConversationContext {
        const ctx = context();
        ctx.messages = [
            {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: " :lyra/开心: "}], contentOmitted: false},
            {kind: "user", id: "u2", timestamp: 2, intent: "normal", blocks: [{kind: "text", text: "写完啦:lyra/开心:"}], contentOmitted: false},
            {kind: "user", id: "u3", timestamp: 3, intent: "normal", blocks: [{kind: "text", text: ":lyra/开心:"}, {kind: "attachment", locator: "session://attachments/a.png", name: "a.png", mimeType: "image/png", bytes: 3}], contentOmitted: false},
            {kind: "user", id: "u4", timestamp: 4, intent: "normal", blocks: [{kind: "text", text: ":lyra/开心:"}], contentOmitted: true},
        ];
        return ctx;
    }
    const shapes = (view: ReturnType<typeof mountView>): string[] => view.findAll(".acv-user-bubble, .acv-user-bare").map((element) => (element.classes().includes("acv-user-bare") ? "bare" : "bubble"));

    it("宿主判为只有表情、没有附件、正文没被省略的不画气泡；其余照常", () => {
        const view = mountView("zh-CN", {}, {ctx: bareCtx(), promptBareness});
        expect(shapes(view)).toEqual(["bare", "bubble", "bubble", "bubble"]);
        view.unmount();
    });

    it("宿主没给判断时都画气泡", () => {
        const view = mountView("zh-CN", {}, {ctx: bareCtx()});
        expect(shapes(view)).toEqual(["bubble", "bubble", "bubble", "bubble"]);
        view.unmount();
    });
});

describe("放在可关的面板里（closable、close、escape）", () => {
    it("头的右列最后是“关闭”，点了发 close；不给 closable 时没有它", async () => {
        const plain = mountHeadView({trailing: true});
        expect(plain.find("[data-header-close]").exists()).toBe(false);
        plain.unmount();
        const wrapper = mount(AgentConversationView, {
            props: {ctx: context(), registry, locale: "zh-CN", services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})}, closable: true},
            slots: {"head-trailing": () => h("button", {type: "button", "data-probe-trailing": ""}, "子代理")},
            attachTo: document.body,
        });
        const end = [...wrapper.get(".acv-head__end").element.querySelectorAll("button")];
        expect(end.at(0)?.hasAttribute("data-probe-trailing")).toBe(true);
        expect(end.at(-1)?.hasAttribute("data-header-close")).toBe(true);
        expect(end.at(-1)?.getAttribute("aria-label")).toBe("关闭");
        await wrapper.get("[data-header-close]").trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(1);
        wrapper.unmount();
    });

    it("输入框里按 Esc 发 escape；输入法组字时不发", async () => {
        const wrapper = mountView("zh-CN", {}, {plain: true});
        const input = wrapper.get("textarea");
        await input.trigger("keydown", {key: "Escape", isComposing: true});
        expect(wrapper.emitted("escape")).toBeUndefined();
        await input.trigger("keydown", {key: "Escape"});
        expect(wrapper.emitted("escape")).toHaveLength(1);
        wrapper.unmount();
    });
});

describe("focusComposer", () => {
    it("输入框还是只读时（会话在加载）先记下，变成可写之后焦点进输入框", async () => {
        const loading = {...context(), availability: {status: "loading" as const, message: "", actions: []}};
        const wrapper = mountView("zh-CN", {}, {plain: true, ctx: loading});
        await flushPromises();
        (wrapper.vm as unknown as {focusComposer(): void}).focusComposer();
        await flushPromises();
        const input = wrapper.get("textarea").element;
        expect(document.activeElement).not.toBe(input);
        await wrapper.setProps({ctx: context()});
        await flushPromises();
        expect(document.activeElement).toBe(input);
        wrapper.unmount();
    });

    it("等可写的期间用户点了别处：变成可写后不再抢焦点", async () => {
        const loading = {...context(), availability: {status: "loading" as const, message: "", actions: []}};
        const wrapper = mountView("zh-CN", {}, {plain: true, ctx: loading});
        const elsewhere = document.body.appendChild(document.createElement("button"));
        await flushPromises();
        (wrapper.vm as unknown as {focusComposer(): void}).focusComposer();
        elsewhere.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        elsewhere.focus();
        await wrapper.setProps({ctx: context()});
        await flushPromises();
        expect(document.activeElement).toBe(elsewhere);
        wrapper.unmount();
        elsewhere.remove();
    });
});

describe("insertIntoComposer", () => {
    type Insert = {insertIntoComposer(text: string): boolean};
    it("焦点不在输入框里：插在末尾，之后焦点在输入框", async () => {
        const wrapper = mountView("zh-CN", {}, {plain: true});
        await flushPromises();
        const input = wrapper.get("textarea");
        await input.setValue("看一下");
        (input.element as HTMLTextAreaElement).blur();
        expect((wrapper.vm as unknown as Insert).insertIntoComposer("[plan.md](sessions://s1/home/plan.md) ")).toBe(true);
        await flushPromises();
        expect((input.element as HTMLTextAreaElement).value).toBe("看一下[plan.md](sessions://s1/home/plan.md) ");
        expect(document.activeElement).toBe(input.element);
        expect(wrapper.get("[data-agent-composer]").attributes("data-readonly")).toBeUndefined();
        wrapper.unmount();
    });

    it("不能发送时不插，交回 false；根上带 data-readonly", async () => {
        const blocked = {...context(), interaction: {...context().interaction, canSend: false}};
        const wrapper = mountView("zh-CN", {}, {plain: true, ctx: blocked});
        await flushPromises();
        expect((wrapper.vm as unknown as Insert).insertIntoComposer("[a](project://a.md) ")).toBe(false);
        await flushPromises();
        expect((wrapper.get("textarea").element as HTMLTextAreaElement).value).toBe("");
        expect(wrapper.get("[data-agent-composer]").attributes("data-readonly")).toBe("");
        wrapper.unmount();
    });

    it("会话还在加载：先记下，变成可写后按先后插在末尾、焦点进输入框", async () => {
        const loading = {...context(), availability: {status: "loading" as const, message: "", actions: []}};
        const wrapper = mountView("zh-CN", {}, {plain: true, ctx: loading});
        await flushPromises();
        const view = wrapper.vm as unknown as Insert;
        expect(view.insertIntoComposer("[a](project://a.md) ")).toBe(true);
        expect(view.insertIntoComposer("[b](project://b.md) ")).toBe(true);
        await flushPromises();
        const input = wrapper.get("textarea").element as HTMLTextAreaElement;
        expect(input.value).toBe("");
        await wrapper.setProps({ctx: context()});
        await flushPromises();
        expect(input.value).toBe("[a](project://a.md) [b](project://b.md) ");
        expect(document.activeElement).toBe(input);
        wrapper.unmount();
    });
});

describe("轮与轮之间的分隔线（docs/specs/ui/agent-conversation-view.md 的“分轮视图”、验收 43）", () => {
    /** 本地时区的时刻：线按本地的日历日分。 */
    const local = (month: number, day: number, hour: number, year = 2026) => new Date(year, month - 1, day, hour).getTime();
    const turn = (n: number, at: number): AgentConversationContext["messages"] => [
        {kind: "user", id: `u${String(n)}`, timestamp: at, intent: "normal", blocks: [{kind: "text", text: `问 ${String(n)}`}], contentOmitted: false},
        {kind: "assistant", id: `a${String(n)}`, timestamp: at + 60_000, status: "done", text: `答 ${String(n)}`, thinking: "", model: "m", toolCalls: [], contentOmitted: false},
    ];
    const stream = (dividers?: AgentConversationContext["dividers"]): AgentConversationContext => ({
        ...context(),
        messages: [...turn(1, local(11, 18, 9)), ...turn(2, local(11, 21, 20)), ...turn(3, local(11, 22, 8)), ...turn(4, local(11, 22, 10))],
        now: local(11, 22, 12),
        ...(dividers === undefined ? {} : {dividers}),
    });
    /** 内容列里线与轮次的先后：线写它的字，轮次写它的第一句话。 */
    const order = (view: ReturnType<typeof mountView>) => view.findAll(".acv-stream__content > [data-day-divider], .acv-stream__content > [data-unread-divider], .acv-stream__content > .acv-turn")
        .map((node) => (node.classes("acv-turn") ? `轮:${node.text().match(/问 \d/u)![0]}` : `线:${node.text()}`));

    it("按天与未读：日子在轮前、同一天不重复，未读线在含起点的那一轮之前、日子之下", () => {
        const view = mountView("zh-CN", {}, {ctx: stream({day: true, unreadFrom: "a3"})});
        expect(order(view)).toEqual(["线:11月18日", "轮:问 1", "线:昨天", "轮:问 2", "线:今天", "线:以下是新消息", "轮:问 3", "轮:问 4"]);
        view.unmount();
    });

    it("英文界面：Today、Yesterday、月日与 New messages", () => {
        const view = mountView("en-US", {}, {ctx: stream({day: true, unreadFrom: "a4"})});
        expect(order(view)).toEqual(["线:Nov 18", "轮:问 1", "线:Yesterday", "轮:问 2", "线:Today", "轮:问 3", "线:New messages", "轮:问 4"]);
        view.unmount();
    });

    it("未读起点不在已加载的消息里时没有未读线；原始视图两种线都没有", () => {
        const missing = mountView("zh-CN", {}, {ctx: stream({day: true, unreadFrom: "older"})});
        expect(missing.find("[data-unread-divider]").exists()).toBe(false);
        missing.unmount();
        const raw = mountView("zh-CN", {}, {ctx: stream({day: true, unreadFrom: "a3"}), viewMode: "raw"});
        expect(raw.find("[data-day-divider]").exists()).toBe(false);
        expect(raw.find("[data-unread-divider]").exists()).toBe(false);
        raw.unmount();
    });

    it("缺省回归：不给 dividers 时没有线，内容列里只有轮次", () => {
        const view = mountView("zh-CN", {}, {ctx: stream()});
        expect(order(view)).toEqual(["轮:问 1", "轮:问 2", "轮:问 3", "轮:问 4"]);
        view.unmount();
    });

    it("未读线出现时视图不滚动：不把线滚进视口，滚动位置不变（打开时照旧在最新，t03 决定 1）", async () => {
        // happy-dom 没有布局：记下视图对滚动接口的调用。
        const scrolled: string[] = [];
        const original = {into: Element.prototype.scrollIntoView, to: Element.prototype.scrollTo};
        Element.prototype.scrollIntoView = function () {
            scrolled.push("into");
        };
        Element.prototype.scrollTo = function () {
            scrolled.push("to");
        } as typeof Element.prototype.scrollTo;
        try {
            const view = mountView("zh-CN", {}, {ctx: stream({day: true})});
            await flushPromises();
            const stream_ = view.get(".acv-stream").element as HTMLElement;
            stream_.scrollTop = 40;
            scrolled.length = 0;
            await view.setProps({ctx: stream({day: true, unreadFrom: "a3"})});
            await flushPromises();
            expect(view.find("[data-unread-divider]").exists()).toBe(true);
            expect(scrolled).toEqual([]);
            expect(stream_.scrollTop).toBe(40);
            view.unmount();
        } finally {
            Element.prototype.scrollIntoView = original.into;
            Element.prototype.scrollTo = original.to;
        }
    });

    it("线后来才出现（宿主算出未读起点）时轮次不重新挂载；now 过了零点，“今天”变“昨天”", async () => {
        const view = mountView("zh-CN", {}, {ctx: stream({day: true})});
        const third = view.findAll(".acv-turn")[2]!.element;
        await view.setProps({ctx: stream({day: true, unreadFrom: "a3"})});
        expect(view.findAll(".acv-turn")[2]!.element).toBe(third);
        expect(view.find("[data-unread-divider]").exists()).toBe(true);
        await view.setProps({ctx: {...stream({day: true, unreadFrom: "a3"}), now: local(11, 23, 0) + 60_000}});
        expect(order(view).filter((item) => item.startsWith("线:"))).toEqual(["线:11月18日", "线:11月21日", "线:昨天", "线:以下是新消息"]);
        view.unmount();
    });
});

describe("插进来的消息（t49 切片 3）", () => {
    const assistant = (id: string, timestamp: number, text: string): AgentConversationContext["messages"][number] => ({kind: "assistant", id, timestamp, status: "done", text, thinking: "", model: "m", toolCalls: [], contentOmitted: false});
    const custom = (patch: Record<string, unknown> = {}): AgentConversationContext["messages"][number] => ({kind: "system", id: "c1", timestamp: 3, source: "custom", label: "字数统计", text: "全书 12.4 万字\n\n比昨天多 3,210 字。", ...patch}) as AgentConversationContext["messages"][number];
    const withMessages = (...messages: AgentConversationContext["messages"]): AgentConversationContext => ({...context(), messages});
    const user = (id: string, timestamp: number): AgentConversationContext["messages"][number] => ({kind: "user", id, timestamp, intent: "normal", blocks: [{kind: "text", text: "问"}], contentOmitted: false});

    it("两轮之间：单独一项、没有助手角色行；点开看到全文，不影响前后两轮", async () => {
        const view = mountView("zh-CN", {}, {plain: true, ctx: withMessages(user("u1", 1), assistant("a1", 2, "答一"), custom(), user("u2", 4), assistant("a2", 5, "答二"))});
        const entry = view.get("[data-inserted]");
        expect(entry.element.closest(".acv-turn")!.querySelector("[data-role]")).toBeNull();
        expect(view.findAll(".acv-turn")).toHaveLength(3);
        expect(view.findAll("[data-role='assistant']")).toHaveLength(2);
        expect(entry.text()).not.toContain("比昨天多");
        await entry.get("button").trigger("click");
        await flushPromises();
        expect(entry.text()).toContain("比昨天多 3,210 字。");
        view.unmount();
    });

    it("一轮中间拆开：后一组（续接组）有内容时重新出助手的角色行；没内容（空回复、只有分隔线）不出，普通的空回复同样不出", () => {
        const split = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), assistant("a1", 2, "先答"), custom(), assistant("a2", 4, "接着答"))});
        expect(split.findAll(".acv-turn")).toHaveLength(3);
        expect(split.findAll("[data-role='assistant']")).toHaveLength(2);
        split.unmount();
        const empty = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), assistant("a1", 2, "先答"), custom(), assistant("a2", 4, ""))});
        expect(empty.findAll(".acv-turn")).toHaveLength(3);
        expect(empty.findAll("[data-role='assistant']")).toHaveLength(1);
        empty.unmount();
        const dividerOnly = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), assistant("a1", 2, "先答"), custom(), {kind: "system", id: "c2", timestamp: 4, source: "compaction", label: "上下文已压缩", text: ""} as AgentConversationContext["messages"][number])});
        expect(dividerOnly.findAll(".acv-turn")).toHaveLength(3);
        expect(dividerOnly.findAll("[data-role='assistant']")).toHaveLength(1);
        dividerOnly.unmount();
        const plain = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), assistant("a1", 2, ""))});
        expect(plain.findAll("[data-role='assistant']")).toHaveLength(0);
        plain.unmount();
    });

    it("运行中最新一项是插进来的消息：它下面有带转圈的“正在回复”角色行，它自己不进整轮收起", () => {
        // 前一组有一次操作：它已结束，收成一行摘要；插进来的那一组没有摘要。
        const process = {...assistant("a1", 2, "先答"), toolCalls: [{id: "t1", name: "read", status: "success" as const, args: {path: "a.md"}}]};
        const ctx = {...withMessages(user("u1", 1), process, custom()), run: {status: "running" as const, phase: ""}};
        const view = mountView("zh-CN", {}, {ctx});
        const turns = view.findAll(".acv-turn");
        expect(turns).toHaveLength(2);
        expect(turns[0]!.find("[data-turn-summary]").exists()).toBe(true);
        expect(turns[1]!.find("[data-inserted]").exists()).toBe(true);
        expect(turns[1]!.find("[data-role='assistant'][data-status='running']").exists()).toBe(true);
        expect(turns[1]!.find("[data-turn-summary]").exists()).toBe(false);
        view.unmount();
    });

    it("刚到的（消息时间离 now 不超过 5 秒）带入场标记，打开历史会话挂上来的不带", () => {
        const fresh = mountView("zh-CN", {}, {ctx: {...withMessages(user("u1", 1), assistant("a1", 2, "答"), custom({timestamp: 8_000})), now: 10_000}});
        expect(fresh.get("[data-inserted]").attributes("data-entering")).toBeDefined();
        fresh.unmount();
        const old = mountView("zh-CN", {}, {ctx: {...withMessages(user("u1", 1), assistant("a1", 2, "答"), custom({timestamp: 8_000})), now: 3_600_000}});
        expect(old.get("[data-inserted]").attributes("data-entering")).toBeUndefined();
        old.unmount();
        // 消息时间比宿主时钟晚得多（两处时钟对不上）：不当成刚到的。
        const future = mountView("zh-CN", {}, {ctx: {...withMessages(user("u1", 1), assistant("a1", 2, "答"), custom({timestamp: 100_000})), now: 10_000}});
        expect(future.get("[data-inserted]").attributes("data-entering")).toBeUndefined();
        future.unmount();
    });

    it("出错或被停止的一轮之后来一条插进来的消息：这一轮仍算最新一轮，默认展开；之后有了新一轮才收起", () => {
        const process = {...assistant("a1", 2, ""), toolCalls: [{id: "t1", name: "read", status: "success" as const, args: {path: "a.md"}}]};
        const stopped = {...assistant("a2", 3, "写到一半"), status: "stopped" as const};
        const summaryOf = (ctx: AgentConversationContext) => {
            const view = mountView("zh-CN", {}, {ctx});
            const summary = view.get("[data-turn-summary]").attributes("aria-expanded");
            view.unmount();
            return summary;
        };
        expect(summaryOf(withMessages(user("u1", 1), process, stopped))).toBe("true");
        expect(summaryOf(withMessages(user("u1", 1), process, stopped, custom({timestamp: 4})))).toBe("true");
        expect(summaryOf(withMessages(user("u1", 1), process, stopped, custom({timestamp: 4}), user("u2", 5), assistant("a3", 6, "好")))).toBe("false");
    });

    // ui/agent-conversation-view 验收 54：被停止的一轮“已停止”只在末尾写一次。
    it("被停止的一轮：“已停止”只在末尾写一处，角色行没有同样的标签；出错的一轮角色行仍写“出错”", () => {
        const stopped = {...assistant("a2", 3, "写到一半"), status: "stopped" as const};
        const view = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), stopped)});
        expect(view.text().split("已停止")).toHaveLength(2);
        expect(view.get(".acv-stopped").text()).toBe("已停止");
        expect(view.find(".acv-badge--state").exists()).toBe(false);
        view.unmount();

        const failed = {...assistant("a2", 3, "写到一半"), status: "error" as const};
        const errored = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), failed)});
        expect(errored.get(".acv-badge--state").text()).toBe("出错");
        errored.unmount();
    });

    // ui/agent-conversation-view 验收 54 末句：整轮收起时末尾那一处“已停止”仍露出。
    it("被停止的一轮有过程、后面又来了新一轮而整轮收起：末尾仍只有一处“已停止”，且不在收起的内容里", () => {
        const process = {...assistant("a1", 2, ""), toolCalls: [{id: "t1", name: "read", status: "success" as const, args: {path: "a.md"}}]};
        const stopped = {...assistant("a2", 3, "写到一半"), status: "stopped" as const};
        const view = mountView("zh-CN", {}, {ctx: withMessages(user("u1", 1), process, stopped, user("u2", 5), assistant("a3", 6, "好"))});
        const first = view.findAll(".acv-turn")[0]!;
        // 前提：这一轮确实是收起的，过程那一步没有画出来。
        expect(first.get("[data-turn-summary]").attributes("aria-expanded")).toBe("false");
        expect(first.find("[data-tool-call-id='t1']").exists()).toBe(false);
        expect(view.text().split("已停止")).toHaveLength(2);
        const mark = first.get(".acv-stopped");
        expect(mark.text()).toBe("已停止");
        // 没有布局引擎，可见性看它自己和祖先有没有被藏起来：hidden、aria-hidden、display:none 都不应出现。
        for (let node: Element | null = mark.element; node !== null && node !== first.element.parentElement; node = node.parentElement) {
            expect(node.hasAttribute("hidden")).toBe(false);
            expect(node.getAttribute("aria-hidden")).toBeNull();
            expect((node as HTMLElement).style.display).not.toBe("none");
        }
        view.unmount();
    });

    // ui/agent-conversation-view 验收 56 的显示接线：宿主放进 ctx 的 runSpans 要一路交到轮末用时的计算。
    it("轮末用时只算各次运行在跑的时间：两次运行之间的空档不计；宿主不给区间时才是首尾之差", () => {
        // 第一次运行 0:01 到 1:01，空档 4 分钟，第二次运行 5:01 前一分钟到 5:01：在跑 2:00，首尾相差 5:00。
        const messages = [user("u1", 1_000), assistant("a1", 61_000, "先写一段"), assistant("a2", 301_000, "接着写完")];
        const spans = [{from: 1_000, to: 61_000}, {from: 241_000, to: 301_000}];
        const usageText = (ctx: AgentConversationContext) => {
            const view = mountView("zh-CN", {}, {ctx});
            const text = view.get("[data-turn-usage]").text();
            view.unmount();
            return text;
        };
        expect(usageText({...withMessages(...messages), runSpans: spans})).toContain("2:00");
        expect(usageText({...withMessages(...messages), runSpans: spans})).not.toContain("5:00");
        expect(usageText(withMessages(...messages))).toContain("5:00");
    });

    it("F5：轮次结束自动收起或手动切换过程时，批活条保持同一实例不重挂，展开状态与内部焦点不丢", async () => {
        let mounts = 0;
        const BatchStub = defineComponent({
            props: {calls: {type: Array, required: true}, ctx: {type: Object, required: true}},
            setup() {
                mounts += 1;
                const open = ref(false);
                return () => h("div", {"data-batch-probe": ""}, [
                    h("button", {type: "button", "data-batch-toggle": "", "aria-expanded": String(open.value), onClick: () => { open.value = !open.value; }}, "批活"),
                    open.value ? h("button", {type: "button", "data-batch-item": ""}, "明细") : null,
                ]);
            },
        });
        const customRegistry = createAgentViewRegistry([
            builtinRolesContribution,
            builtinToolsContribution,
            builtinMessageActionsContribution,
            builtinComposerContribution,
            {
                source: "test.batch",
                tools: [{
                    id: "test.spawn",
                    toolNames: ["agent_spawn"],
                    label: "派活",
                    icon: "i-lucide-bot",
                    category: "other",
                    presentation: "node",
                    node: BatchStub,
                    groupOf: (_call, {placement}) => (placement === "dock" ? "batch" : null),
                    groupNode: BatchStub,
                    summary: () => "",
                }],
            },
        ]);
        const runningCtx: AgentConversationContext = {
            ...context(),
            interaction: {...context().interaction, placement: "dock"},
            run: {status: "running", phase: ""},
            messages: [
                user("u1", 1),
                {
                    kind: "assistant",
                    id: "a1",
                    timestamp: 2,
                    status: "streaming",
                    text: "",
                    thinking: "",
                    model: "m",
                    contentOmitted: false,
                    toolCalls: [
                        {id: "t-read", name: "read", status: "success", args: {path: "a.md"}},
                        {id: "t-sub", name: "agent_spawn", status: "success", args: {name: "查旧俗"}},
                    ],
                },
            ],
        };
        const view = mountView("zh-CN", {}, {ctx: runningCtx, registry: customRegistry});
        await view.get("[data-batch-toggle]").trigger("click");
        const itemBtn = view.get("[data-batch-item]").element as HTMLButtonElement;
        itemBtn.focus();
        expect(document.activeElement).toBe(itemBtn);
        expect(mounts).toBe(1);

        // 轮次结束：过程收起成摘要，批活条不得卸载重挂，展开状态与焦点必须原样保留。
        await view.setProps({
            ctx: {
                ...runningCtx,
                run: {status: "idle", phase: ""},
                messages: [
                    user("u1", 1),
                    {...runningCtx.messages[1] as Extract<AgentConversationContext["messages"][number], {kind: "assistant"}>, status: "done"},
                    assistant("a2", 3, "派出去查了。"),
                ],
            },
        });
        await nextTick();
        expect(view.get("[data-turn-summary]").attributes("aria-expanded")).toBe("false");
        expect(mounts).toBe(1);
        expect(view.get("[data-batch-toggle]").attributes("aria-expanded")).toBe("true");
        expect(document.activeElement).toBe(itemBtn);

        // 手动展开再收起过程摘要，同样不重挂批活条。
        await view.get("[data-turn-summary]").trigger("click");
        await nextTick();
        await view.get("[data-turn-summary]").trigger("click");
        await nextTick();
        expect(mounts).toBe(1);
        expect(view.get("[data-batch-toggle]").attributes("aria-expanded")).toBe("true");
        view.unmount();
    });

    it("助手消息头依次是名字、模型铭牌、时间、状态徽章（等你处理）", () => {
        const waitingCtx: AgentConversationContext = {
            ...context(),
            run: {status: "waiting", phase: ""},
            messages: [
                user("u1", 1),
                {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "准备修改。", thinking: "", model: "claude-sonnet-4-6", toolCalls: [], contentOmitted: false},
            ],
        };
        const view = mountView("zh-CN", {}, {ctx: waitingCtx});
        const head = view.get("[data-role='assistant'] .acv-message__head").element;
        const timeEl = head.querySelector(".acv-meta--reply-time")!;
        const stateEl = head.querySelector(".acv-badge--state")!;
        const modelEl = head.querySelector("[data-model-plate]")!;
        expect(timeEl).not.toBeNull();
        expect(stateEl).not.toBeNull();
        expect(modelEl).not.toBeNull();
        expect(Boolean(timeEl.compareDocumentPosition(stateEl) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
        expect(Boolean(modelEl.compareDocumentPosition(timeEl) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
        view.unmount();
    });

    it("S3：工具详情 diff 代码块与运行中思维链摘要在 title 保留未剥离前缀的原始 URI", async () => {
        const rawUri = "projects://starflaw/正文/第42章_残炉.md";
        const ctx: AgentConversationContext = {
            ...context(),
            run: {status: "running", phase: ""},
            messages: [
                user("u1", 1),
                {
                    kind: "assistant",
                    id: "a1",
                    timestamp: 2,
                    status: "streaming",
                    text: "",
                    thinking: "",
                    model: "m",
                    contentOmitted: false,
                    toolCalls: [
                        {id: "t-edit", name: "edit", toolId: "nbook.agent.edit", status: "running", args: {path: rawUri, old_string: "霜渡", new_string: "断霜津"}},
                    ],
                },
            ],
        };
        const view = mountView("zh-CN", {}, {ctx});
        // 思维链摘要显示可读路径，title 保留完整原始 URI
        const summary = view.get("[data-chain-summary]");
        expect(summary.text()).toContain("正文 / 第42章_残炉.md");
        expect(summary.text()).not.toContain("projects://");
        expect(summary.attributes("title")).toContain(rawUri);

        // 展开思维链与步骤详情，代码块 label 显示可读路径，title 保留完整原始 URI
        await summary.trigger("click");
        await nextTick();
        const stepBtn = view.find(".acv-steps button");
        await stepBtn.trigger("click");
        await nextTick();
        const codeLabel = view.get(".nb-code-block__label");
        expect(codeLabel.text()).toBe("正文 / 第42章_残炉.md");
        expect(codeLabel.attributes("title")).toBe(rawUri);
        view.unmount();
    });

    it("covered 为真时主聊天区保留 DOM 但加 is-covered 与 inert，避免内层 sticky 吸顶条穿透盖层", async () => {
        const view = mount(AgentConversationView, {
            props: {
                ctx: context(),
                registry,
                locale: "zh-CN",
                renderers: {markdown: FakeMarkdown},
                services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})},
                covered: false,
            },
            attachTo: document.body,
        });
        expect(view.get(".acv-main").classes()).not.toContain("is-covered");
        expect(view.get(".acv-main").attributes("inert")).toBeUndefined();

        await view.setProps({covered: true});
        await nextTick();
        expect(view.get(".acv-main").classes()).toContain("is-covered");
        expect(view.get(".acv-main").attributes("inert")).toBeDefined();

        await view.setProps({covered: false});
        await nextTick();
        expect(view.get(".acv-main").classes()).not.toContain("is-covered");
        view.unmount();
    });
});
