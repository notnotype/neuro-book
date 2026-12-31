/**
 * `nbook.writing` 的浏览器入口（docs/specs/writing/pipeline.md 的“窗口里的写作”）：把“这一章的稿”登记给稿纸与细纲页，在运行图里放候选稿的
 * 对照与动作，一章写完时留一条能点回去的通知。
 *
 * 和 `nbook.inline-ai` 按范围分工：选中的一段、接着写一段归它；整章起草与审修归这里。稿子先画在稿纸上，作者收下才进正文。
 */

import {defineAsyncComponent, defineComponent, h} from "vue";
import type {Component} from "vue";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";

import {chapterWordCountsKey} from "nbook/plugins/canon/shared/contracts";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, editorFileTitlesKey} from "nbook/plugins/editor/shared/contracts";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";
import {notificationsKey} from "nbook/plugins/workbench/shared/contracts";
import type {NotificationHandle} from "nbook/plugins/workbench/shared/contracts";
import {workflowRunsUiKey} from "nbook/plugins/workflow/shared/contracts";
import type {FlowRunSummary, WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";
import {windowProjectKey} from "nbook/shared/projects";
import {windowTextKey} from "nbook/shared/window-text-key";
import type {DisplayText} from "nbook/shared/localized-text";

import {descriptor} from "../plugin";
import {writingPipelineContract} from "../shared/contracts";
import {writingText} from "../shared/text";
import {createChapterDrafts, followFinished} from "./chapter-drafts";
import {WRITING_FLOWS} from "./chapters";
import {createWritingSession, readRunInput} from "./session";
import type {WritingSession} from "./session";

const OPEN_COMMAND = "nbook.editor.open";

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
        // 启动即激活：恢复的标签一打开，那一章没决定的稿子就要画出来。
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: filesKey}, {key: notificationsKey}, {key: windowProjectKey}, {key: workflowRunsUiKey}, {key: commandServiceKey, required: false}, {key: documentCoordinatorKey, required: false}, {key: editorFileTitlesKey, required: false}, {key: inlineAiKey, required: false}, {key: windowTextKey, required: false}, {key: chapterWordCountsKey, required: false}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const notifications = context.services.require(notificationsKey);
            const files = context.services.require(filesKey);
            const {project} = context.services.require(windowProjectKey);
            const runsUi = context.services.require(workflowRunsUiKey);
            const [commands, documents, titles, inlineAi, windowText, chapters] = await Promise.all([
                context.services.resolve(commandServiceKey), context.services.resolve(documentCoordinatorKey), context.services.resolve(editorFileTitlesKey), context.services.resolve(inlineAiKey), context.services.resolve(windowTextKey), context.services.resolve(chapterWordCountsKey),
            ]);
            if (project === null || context.signal.aborted) return {};
            const report = (message: string): void => void diagnostics.record({level: "warn", event: "writing.window", message, source: {plugin: descriptor.id}});

            const session = createWritingSession({
                project: project.id,
                remote: context.remote.use(writingPipelineContract),
                runsUi,
                documents: documents.status === "resolved" ? documents.instance : null,
                files,
                locate: async (chapterId) => (chapters.status === "resolved" ? await chapters.instance.addressOf(chapterId) : null),
                newId: () => crypto.randomUUID(),
                nameOf: (address) => {
                    const title = titles.status === "resolved" ? titles.instance.of(address)?.title : undefined;
                    return title === undefined || windowText.status !== "resolved" ? null : windowText.instance.port.t(title);
                },
                adopted: (label) => notifications.notify({tone: "success", message: writingText("adopt.done", {label})}),
                report,
                signal: context.signal,
            });
            const drafts = createChapterDrafts({session, runsUi, files, now: () => Date.now(), report});
            if (inlineAi.status === "resolved") context.onStop(inlineAi.instance.registerChapterDrafts(drafts));
            context.onStop(runsUi.contribute(Object.values(WRITING_FLOWS), {
                artifact: part("WritingDraftArtifact", session, () => import("./components/DraftArtifact.vue")),
                actions: part("WritingDraftActions", session, () => import("./components/DraftActions.vue")),
            }));

            /** 章名用标签上的写法；不认得时用文件名。 */
            const nameOf = (address: string): DisplayText => (titles.status === "resolved" ? titles.instance.of(address)?.title : undefined) ?? address.slice(address.lastIndexOf("/") + 1).replace(/\.md$/u, "");
            /** 弹着的几条，按运行；还在读是哪一章时为 null。 */
            const notices = new Map<string, NotificationHandle | null>();
            const finished = async (run: FlowRunSummary, failure: Parameters<Parameters<typeof followFinished>[0]["finished"]>[1]): Promise<void> => {
                notices.set(run.run, null);
                const handle = runsUi.track(run.run);
                const input = await readRunInput(handle);
                handle.release();
                if (input === null || context.signal.aborted || !notices.has(run.run)) return;
                const {address} = await session.whereIs(input.chapter);
                if (context.signal.aborted || !notices.has(run.run)) return;
                notices.set(run.run, notifications.notify({
                    tone: failure === null ? "success" : "warning",
                    title: nameOf(address),
                    message: failure ?? writingText("finished.ready"),
                    ...(commands.status === "resolved" ? {action: {label: writingText("finished.open"), run: () => void commands.instance.execute(OPEN_COMMAND, {address, mode: "permanent"}, {source: "user"})}} : {}),
                }));
            };
            const moot = (run: string): void => {
                notices.get(run)?.dismiss();
                notices.delete(run);
            };
            context.onStop(followFinished({runs: runsUi.runs, onPaper: drafts.onPaper, finished: (run, failure) => void finished(run, failure), moot}));
            return {};
        },
    })],
};
