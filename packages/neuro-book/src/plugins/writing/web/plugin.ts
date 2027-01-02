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
import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import {chapterWordCountsKey} from "nbook/plugins/canon/shared/contracts";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {documentCoordinatorKey, editorFileTitlesKey} from "nbook/plugins/editor/shared/contracts";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";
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
import {chapterMatchContract} from "../shared/match";
import {createChapterDrafts, followFinished} from "./chapter-drafts";
import {bestOf, chapterTarget, matchedChapterOf, WRITING_FLOWS} from "./chapters";
import type {ChapterTarget} from "./chapters";
import {createChapterMatches, failedNotice, followMatches, matchedText, worthSaying} from "./matches";
import {createWritingSession, readRunInput} from "./session";
import type {WritingSession} from "./session";

const OPEN_COMMAND = "nbook.editor.open";
const OPEN_RECEIPT_COMMAND = "nbook.canon.open-receipt";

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

            const newId = (): string => crypto.randomUUID();
            const plainName = (address: string): string | null => {
                const title = titles.status === "resolved" ? titles.instance.of(address)?.title : undefined;
                return title === undefined || windowText.status !== "resolved" ? null : windowText.instance.port.t(title);
            };
            const session = createWritingSession({
                project: project.id,
                remote: context.remote.use(writingPipelineContract),
                runsUi,
                documents: documents.status === "resolved" ? documents.instance : null,
                files,
                locate: async (chapterId) => (chapters.status === "resolved" ? await chapters.instance.addressOf(chapterId) : null),
                newId,
                nameOf: plainName,
                adopted: (label) => notifications.notify({tone: "success", message: writingText("adopt.done", {label})}),
                report,
                signal: context.signal,
            });
            const matching = context.remote.use(chapterMatchContract);
            /** 撤成了节拍自己就变回去，不另说；没撤成的说为什么。 */
            const undoMatch = async (run: string, revision: string): Promise<void> => {
                const undone = await matching.undo({project: project.id, run});
                if (undone.ok) return;
                if (undone.code !== "has-dependents") {
                    report(`writing: undoing match ${run} failed: ${undone.code}`);
                    return void notifications.notify({tone: "warning", message: writingText("match.undoFailed"), action: {label: writingText("match.undo"), run: () => void undoMatch(run, revision)}});
                }
                notifications.notify({
                    tone: "warning", message: writingText("match.changed"),
                    ...(commands.status === "resolved" ? {action: {label: writingText("match.open"), run: () => void commands.instance.execute(OPEN_RECEIPT_COMMAND, {revision}, {source: "user"})}} : {}),
                });
            };
            const matches = createChapterMatches({project: project.id, remote: matching, runs: runsUi.runs, clock: systemClock, newId, nameOf: plainName, undo: undoMatch, report, signal: context.signal});
            const drafts = createChapterDrafts({session, runsUi, files, matches, history: () => (inlineAi.status === "resolved" ? inlineAi.instance.history.value : null), now: () => Date.now(), report});
            if (inlineAi.status === "resolved") context.onStop(inlineAi.instance.registerChapterDrafts(drafts));
            context.onStop(runsUi.contribute(Object.values(WRITING_FLOWS), {
                artifact: part("WritingDraftArtifact", session, () => import("./components/DraftArtifact.vue")),
                actions: part("WritingDraftActions", session, () => import("./components/DraftActions.vue")),
            }));

            /** 章名用标签上的写法；不认得时用文件名。 */
            const nameOf = (address: string): DisplayText => (titles.status === "resolved" ? titles.instance.of(address)?.title : undefined) ?? address.slice(address.lastIndexOf("/") + 1).replace(/\.md$/u, "");
            /** 弹着的几条，按运行；还在读是哪一章时为 null。 */
            const notices = new Map<string, NotificationHandle | null>();
            /** 这一章写的时候删掉了：稿纸打不开，稿还在运行图里，能看、能复制。一个字没留下的不说。 */
            const tellGone = (run: FlowRunSummary, chapter: ChapterTarget): void => {
                notices.delete(run.run);
                if (bestOf(run) === null) return;
                notices.set(run.run, notifications.notify({
                    tone: "warning", title: run.note ?? nameOf(chapter.address), message: writingText("finished.gone"),
                    action: {label: writingText("finished.read"), run: () => void runsUi.open(run.run)},
                }));
            };
            /** 弹出来以后才删的也认：点的时候再找一遍。 */
            const look = async (run: FlowRunSummary, chapter: ChapterTarget): Promise<void> => {
                const here = await session.whereIs(run.run, chapter);
                if (here === null) tellGone(run, chapter);
                else if (commands.status === "resolved") await commands.instance.execute(OPEN_COMMAND, {address: here.address, mode: "permanent"}, {source: "user"});
            };
            const finished = async (run: FlowRunSummary, failure: Parameters<Parameters<typeof followFinished>[0]["finished"]>[1]): Promise<void> => {
                notices.set(run.run, null);
                const handle = runsUi.track(run.run);
                const input = await readRunInput(handle);
                handle.release();
                if (input === null || context.signal.aborted || !notices.has(run.run)) return;
                const here = await session.whereIs(run.run, input.chapter);
                if (context.signal.aborted || !notices.has(run.run)) return;
                if (here === null) return tellGone(run, input.chapter);
                const {address} = here;
                notices.set(run.run, notifications.notify({
                    tone: failure === null ? "success" : "warning",
                    title: nameOf(address),
                    message: failure ?? writingText("finished.ready"),
                    ...(commands.status === "resolved" ? {action: {label: writingText("finished.open"), run: () => void look(run, input.chapter)}} : {}),
                }));
            };
            const moot = (run: string): void => {
                notices.get(run)?.dismiss();
                notices.delete(run);
            };
            context.onStop(followFinished({runs: runsUi.runs, onPaper: drafts.onPaper, finished: (run, failure) => void finished(run, failure), moot}));

            const matched = async (run: FlowRunSummary): Promise<void> => {
                const chapter = matchedChapterOf(run)!;
                const found = await matching.result({project: project.id, run: run.run});
                if (!found.ok) return report(`writing: reading match ${run.run} failed: ${found.code}`);
                if (found.value === null || context.signal.aborted || !worthSaying(found.value) || drafts.onDock(chapter)) return;
                const {revision, matched: count, stuck} = found.value;
                // 不用作者做什么，过一会儿自己收起；回到这一章，底栏里还撤得了。
                notifications.notify({
                    tone: stuck.length > 0 ? "warning" : "success", title: run.note ?? "", message: matchedText(found.value), sticky: false, background: true,
                    ...(revision === null || count === 0 ? {} : {action: {label: writingText("match.undo"), run: () => void undoMatch(run.run, revision)}}),
                });
            };
            const again = async (run: string): Promise<void> => {
                const handle = runsUi.track(run);
                const input = await handle.input();
                handle.release();
                const path = input.ok ? (input.value as {readonly path?: unknown} | null)?.path : undefined;
                const target = typeof path === "string" ? chapterTarget(`project://${path}`) : null;
                if (target !== null) await matches.start(target);
            };
            /** 各章没对成的那条通知：后来对成了、又没对成时，旧的那条不再是真的，收掉。 */
            const broken = new Map<string, NotificationHandle>();
            const settle = (run: FlowRunSummary): string => {
                const chapter = matchedChapterOf(run)!;
                broken.get(chapter)?.dismiss();
                broken.delete(chapter);
                return chapter;
            };
            context.onStop(followMatches({
                runs: runsUi.runs,
                since: Date.now(),
                done: (run) => {
                    settle(run);
                    void matched(run);
                },
                failed: (run, failure) => {
                    const chapter = settle(run);
                    const next = failedNotice(failure, drafts.onDock(chapter));
                    if (next === null) return;
                    broken.set(chapter, notifications.notify({
                        tone: "warning", title: writingText("match.failed", {chapter: run.note ?? ""}), message: failure.text, background: true,
                        action: next === "again" || commands.status !== "resolved"
                            ? {label: writingText("match.again"), run: () => void again(run.run)}
                            : {label: writingText("match.settings"), run: () => void commands.instance.execute(OPEN_SETTINGS_COMMAND, next === "roles" ? {section: ROLES_SECTION, ...(failure.focus ? {focus: failure.focus} : {})} : {section: PROVIDERS_SECTION}, {source: "user"})},
                    }));
                },
            }));
            return {};
        },
    })],
};
