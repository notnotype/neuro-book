/**
 * 展示台里扮演对话宿主：一场聊天的输入框、运行状态与刚发出去的话。真机由 `session-host.ts` 与内核做同样的事；这里没有模型，
 * 发出去之后停在“正在思考”，不编回复，用来试停止、插话与排队。
 *
 * 只改状态的 action 交给 `applyComposerAction`，与真机走同一份规则。
 */

import {onScopeDispose, shallowRef} from "vue";
import type {ShallowRef} from "vue";

import {acceptSubmission, applyComposerAction, nextMode} from "@notnotype/nb-agent-ui";
import type {AgentViewAction, ComposerAttachmentView, ComposerView, MessageView, RunView} from "@notnotype/nb-agent-ui";

export interface ShowcaseConversation {
    readonly composer: ShallowRef<ComposerView>;
    readonly run: ShallowRef<RunView>;
    /** 用户在展示台里发出去的话，接在样本消息后面。 */
    readonly sent: ShallowRef<readonly MessageView[]>;
    /** 认得的 action 处理掉并交回 true。 */
    handle(action: AgentViewAction): boolean;
    attachmentUrl(target: string): string | null;
    reset(run: RunView): void;
}

const IDLE: RunView = {status: "idle", phase: ""};
const UPLOAD_MS = 600;

export function useShowcaseConversation(options: {readonly initial: () => ComposerView; readonly now: () => number; readonly phase: string; readonly held: string}): ShowcaseConversation {
    const composer = shallowRef(options.initial());
    const run = shallowRef<RunView>(IDLE);
    const sent = shallowRef<readonly MessageView[]>([]);
    const uploads = new Map<string, {readonly url: string; readonly target: string}>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let serial = 0;

    const patch = (next: Partial<ComposerView>): void => {
        composer.value = {...composer.value, ...next};
    };
    const say = (text: string): void => {
        serial += 1;
        sent.value = [...sent.value, {kind: "user", id: `u-live-${String(serial)}`, timestamp: options.now(), intent: "normal", blocks: [{kind: "text", text}], contentOmitted: false}];
        run.value = {status: "running", phase: options.phase, startedAt: options.now()};
    };
    /** 停下时留着的话与新写的合成一条发出。 */
    const sendWithHeld = (text: string | null): void => {
        const held = composer.value.queued.map((item) => item.text);
        patch({queued: []});
        const all = [...held, ...(text === null ? [] : [text])];
        if (all.length > 0) say(all.join("\n\n"));
    };
    const attach = (localId: string, next: ComposerAttachmentView | null): void => {
        const rest = composer.value.attachments.filter((item) => item.localId !== localId);
        patch({attachments: next === null ? rest : [...rest, next]});
    };
    const drop = (localId: string): void => {
        clearTimeout(timers.get(localId));
        timers.delete(localId);
        const upload = uploads.get(localId);
        if (upload !== undefined) URL.revokeObjectURL(upload.url);
        uploads.delete(localId);
    };
    const clear = (): void => {
        for (const localId of new Set([...timers.keys(), ...uploads.keys()])) drop(localId);
    };
    onScopeDispose(clear);

    function handle(action: AgentViewAction): boolean {
        const applied = applyComposerAction(composer.value, action);
        if (applied !== null) {
            const model = action.type === "model.set" ? applied.roles?.find((role) => role.key === action.modelKey)?.modelLabel ?? applied.models.find((item) => item.key === action.modelKey)?.label : undefined;
            composer.value = model === undefined ? applied : {...applied, effectiveModel: model};
            return true;
        }
        switch (action.type) {
            case "approval.set":
                patch(composer.value.approval === undefined ? {} : {approval: {...composer.value.approval, value: action.mode}});
                return true;
            case "composer.submit":
                composer.value = acceptSubmission(composer.value, action.text);
                if (action.delivery === "prompt") sendWithHeld(action.text);
                else {
                    serial += 1;
                    patch({queued: [...composer.value.queued, {id: `q-${String(serial)}`, text: action.text, delivery: action.delivery}]});
                }
                return true;
            case "composer.stop":
                run.value = IDLE;
                patch({queued: action.clearQueue === true ? [] : composer.value.queued.map((item) => ({...item, held: {reason: options.held}}))});
                return true;
            case "run.continue":
                sendWithHeld(null);
                return true;
            case "queued.remove":
                patch({queued: composer.value.queued.filter((item) => item.id !== action.id)});
                return true;
            case "queued.edit": {
                const item = composer.value.queued.find((entry) => entry.id === action.id);
                if (item !== undefined) patch({queued: composer.value.queued.filter((entry) => entry !== item), draft: {text: item.text, version: composer.value.draft.version + 1}});
                return true;
            }
            case "composer.attachmentAdded": {
                serial += 1;
                const target = `session://attachments/${String(serial)}-${action.file.name.replace(/[\s()]+/gu, "-")}`;
                uploads.set(action.localId, {url: URL.createObjectURL(action.file), target});
                attach(action.localId, {localId: action.localId, state: "uploading"});
                timers.set(action.localId, setTimeout(() => {
                    timers.delete(action.localId);
                    attach(action.localId, {localId: action.localId, state: "ready", target});
                }, UPLOAD_MS));
                return true;
            }
            case "composer.attachmentRemoved":
                drop(action.localId);
                attach(action.localId, null);
                return true;
            case "command.run": {
                const done = acceptSubmission(composer.value, `/${action.name} ${action.argsText}`);
                const mode = action.name === "plan" ? "plan" : action.name === "mode" ? nextMode(done.modes, done.mode) : null;
                composer.value = mode === null ? done : {...done, mode};
                return true;
            }
            case "composer.commandHandled":
                patch({draft: {text: "", version: composer.value.draft.version + 1}});
                return true;
            default:
                return false;
        }
    }

    return {
        composer,
        run,
        sent,
        handle,
        attachmentUrl: (target) => [...uploads.values()].find((item) => item.target === target)?.url ?? null,
        reset: (next) => {
            clear();
            composer.value = {...options.initial(), draft: {text: "", version: composer.value.draft.version + 1}};
            run.value = next;
            sent.value = [];
        },
    };
}
