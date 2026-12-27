/**
 * `nbook.writing` 的浏览器入口（docs/specs/writing/pipeline.md 的“窗口里的写作”）：标题菜单里的“写这一章”、稿面上缘的胶囊，以及运行视图里
 * 候选稿的对照与采用。
 *
 * 和 `nbook.inline-ai` 按范围分工：选中的一段、接着写一段归它，在正文里就地改；整章起草与整章审修归这里，写好的稿子先放着，作者采用才进正文。
 * AI 辅助程度选“纯手搓”时这里的入口也不出现。
 */

import {computed} from "@vue/reactivity";
import {defineAsyncComponent, defineComponent, h} from "vue";
import type {Component} from "vue";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {Type} from "typebox";
import type {Static} from "typebox";

import {COMMANDS_POINT, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {CommandImplementation, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, EDITOR_ACTIVE_DOCUMENT_KEY, EDITOR_TITLE_POINT, editorFileTitlesKey} from "nbook/plugins/editor/shared/contracts";
import type {EditorTitleItemDeclaration} from "nbook/plugins/editor/shared/contracts";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";
import {markdownKey} from "nbook/plugins/markdown/shared/contracts";
import {PUBLIC_STATE_POINT, publicStateKey} from "nbook/plugins/state/shared/contracts";
import {notificationsKey, WORKBENCH_OVERLAYS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import {workflowRunsUiKey} from "nbook/plugins/workflow/shared/contracts";
import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";
import {windowProjectKey} from "nbook/shared/projects";
import {bindingsOf, definePublicState} from "nbook/shared/store/public";
import {windowTextKey} from "nbook/shared/window-text";

import {descriptor} from "../plugin";
import {writingPipelineContract} from "../shared/contracts";
import {writingText} from "../shared/text";
import {chapterTarget, WRITING_FLOWS} from "./chapters";
import {createWritingSession} from "./session";
import type {WritingSession} from "./session";

export const DRAFT_COMMAND = "nbook.writing.draft";
const START_OVERLAY = "nbook.writing.start";

export const writingState = definePublicState("nbook.writing", {
    /** 窗口绑定了作品、作者没选“纯手搓”：“写这一章”的 `when`。 */
    canDraft: {type: "boolean", unready: false, reason: writingText("state.canDraft.reason")},
});

const DRAFT_ARGS = Type.Object({address: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false});
const DRAFT_DECLARATION: WrittenCommandDeclaration = {
    category: writingText("commands.draft.title"),
    description: "Open the whole-chapter drafting window for the active chapter, or its progress when that chapter is already being written.",
    args: DRAFT_ARGS,
    effect: "write",
    // Agent 用 workflow_run 起草；这个窗口是给作者的。
    expose: {agent: "never"},
    when: {requires: [writingState.key("canDraft")]},
};

const TITLE_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: EditorTitleItemDeclaration}> = [{
    id: "nbook.writing.title.draft",
    declaration: {section: "ai", order: 10, command: DRAFT_COMMAND, icon: "i-lucide-feather", label: writingText("titleItems.draft"), placement: "menu", context: "resource", extensions: [".md"], when: {requires: [writingState.key("canDraft")]}},
}];

/** 运行视图只给 `handle`，写作这边要的会话在这里补上。 */
const part = (name: string, session: WritingSession, load: () => Promise<Component | {readonly default: Component}>): Component => {
    const inner = defineAsyncComponent(load as () => Promise<Component>);
    return defineComponent({
        name,
        props: {handle: {type: Object, required: true}},
        setup: (props) => () => h(inner, {session, handle: props.handle as WorkflowRunHandle}),
    });
};

export const writingBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        // 启动即激活：恢复的标签一打开，那一章没采用的稿子就要提醒。
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: filesKey}, {key: markdownKey}, {key: notificationsKey}, {key: windowProjectKey}, {key: workflowRunsUiKey}, {key: documentCoordinatorKey, required: false}, {key: editorFileTitlesKey, required: false}, {key: inlineAiKey, required: false}, {key: publicStateKey, required: false}, {key: windowTextKey, required: false}],
        contributions: [
            {capability: COMMANDS_POINT, id: DRAFT_COMMAND, declaration: DRAFT_DECLARATION},
            {capability: WORKBENCH_OVERLAYS_POINT, id: START_OVERLAY, declaration: {}},
            ...TITLE_ITEMS.map(({id, declaration}) => ({capability: EDITOR_TITLE_POINT, id, declaration})),
            ...writingState.contributions,
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const notifications = context.services.require(notificationsKey);
            const project = context.services.require(windowProjectKey).project;
            const runsUi = context.services.require(workflowRunsUiKey);
            const [documents, titles, inlineAi, stateService, windowText] = await Promise.all([
                context.services.resolve(documentCoordinatorKey), context.services.resolve(editorFileTitlesKey), context.services.resolve(inlineAiKey), context.services.resolve(publicStateKey), context.services.resolve(windowTextKey),
            ]);
            const assist = inlineAi.status === "resolved" ? inlineAi.instance : null;
            const canDraft = computed(() => project !== null && assist?.assist.value !== "manual");

            const session = createWritingSession({
                project: project?.id ?? "",
                remote: context.remote.use(writingPipelineContract),
                runsUi,
                documents: documents.status === "resolved" ? documents.instance : null,
                files: context.services.require(filesKey),
                newId: () => crypto.randomUUID(),
                now: () => Date.now(),
                adopted: (label) => notifications.notify({tone: "success", message: writingText("adopt.done", {label})}),
                report: (message) => diagnostics.record({level: "warn", event: "writing.window", message, source: {plugin: descriptor.id}}),
                signal: context.signal,
            });

            if (project !== null && !context.signal.aborted) {
                const Capsule = defineAsyncComponent(async () => (await import("./components/DraftCapsule.vue")).default);
                const release = context.services.require(markdownKey).registerPaperEdge(defineComponent({
                    name: "WritingPaperEdge",
                    props: {address: {type: String, default: null}},
                    setup: (props) => () => h(Capsule, {session, address: props.address}),
                }));
                context.signal.addEventListener("abort", release, {once: true});
                const withdraw = runsUi.contribute(Object.values(WRITING_FLOWS), {
                    artifact: part("WritingDraftArtifact", session, () => import("./components/DraftArtifact.vue")),
                    actions: part("WritingDraftActions", session, () => import("./components/DraftActions.vue")),
                });
                context.signal.addEventListener("abort", withdraw, {once: true});
            }

            const activeDocument = (): string => {
                const value = stateService.status === "resolved" ? stateService.instance.read(EDITOR_ACTIVE_DOCUMENT_KEY) : null;
                return value?.status === "ready" && typeof value.value === "string" ? value.value : "";
            };
            /** 章名用标签上的写法；不认得时用文件名。 */
            const nameOf = (address: string): string => {
                const title = titles.status === "resolved" ? titles.instance.of(address)?.title : undefined;
                if (typeof title === "string") return title;
                const file = address.slice(address.lastIndexOf("/") + 1).replace(/\.md$/u, "");
                return title !== undefined && windowText.status === "resolved" ? windowText.instance.port.t(title) : file;
            };
            const draft: CommandImplementation = {run: (args: unknown) => {
                const address = (args as Static<typeof DRAFT_ARGS>).address ?? activeDocument();
                if (chapterTarget(address) === null) return {ok: false, code: "unavailable", reason: writingText("commands.draft.noChapter")};
                session.enter(address, nameOf(address));
                return {ok: true, value: null};
            }};
            const overlay: WorkbenchOverlayImplementation = {load: async () => {
                const StartDraftDialog = (await import("./components/StartDraftDialog.vue")).default;
                return defineComponent({name: "WritingStartOverlay", setup: () => () => {
                    // 剧情的来源可能比浮层晚登记：换了来源就重建，打开着的监听跟着旧的一起停。
                    const source = assist?.chapterSource.value ?? null;
                    return h(StartDraftDialog, {key: source === null ? "bare" : "sourced", session, source});
                }});
            }};
            const state = bindingsOf(writingState, {canDraft});
            return {contributions: {
                [COMMANDS_POINT]: {[DRAFT_COMMAND]: draft},
                [EDITOR_TITLE_POINT]: menuImplementations(TITLE_ITEMS),
                [WORKBENCH_OVERLAYS_POINT]: {[START_OVERLAY]: overlay},
                [PUBLIC_STATE_POINT]: Object.fromEntries(state.bindings),
            }};
        },
    })],
};
