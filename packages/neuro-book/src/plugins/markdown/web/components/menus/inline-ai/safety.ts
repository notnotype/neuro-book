/**
 * 纸顶的撤回标记（docs/specs/workbench/inline-ai.md 输出 15）：这一章最近一次由写作助手改过、已经存进作品的那一轮，能整轮撤回，撤回后能重做。
 * 三方合并、先存后撤都在 `nbook.history`；这里只管读哪一轮与按下以后的几种结果。
 */

import type {Editor} from "@tiptap/core";
import type {Transaction} from "@tiptap/pm/state";
import {onScopeDispose, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {ChangeGroup, HistoryRevert, RevertOutcome} from "nbook/plugins/history/shared/contracts";

/** 助手的写入落盘后编辑器才重载；一轮里接连写几次时合成一次读。 */
export const REFRESH_DELAY_MS = 400;

/** 没撤成的原因：`documents` 是编辑器里有存不下去的字，`conflict` 是作者改过同一处，其余归 `failed`。 */
export type SafetyProblem = "documents" | "conflict" | "failed";

export interface SafetyChange {
    readonly title: string;
    /** ISO 8601。 */
    readonly at: string;
    /** 这一轮还改了几个别的文件：它们一起撤。 */
    readonly others: number;
}

function problemOf(outcome: RevertOutcome): SafetyProblem | null {
    switch (outcome.status) {
        case "reverted":
        case "nothing":
            return null;
        case "documents-blocked":
            return "documents";
        case "blocked":
            return outcome.files.some((file) => file.result === "conflict") ? "conflict" : "failed";
        default:
            return "failed";
    }
}

export function useAiSafety(options: {
    /** 历史插件比编辑器晚激活：登记进来以前为 null。 */
    readonly history: () => HistoryRevert | null;
    readonly editor: () => Editor | null;
    /** 正在编辑的文件；不看的时候（控件藏着、只读）为 null。 */
    readonly address: Readonly<Ref<string | null>>;
}) {
    const {address} = options;
    const change = shallowRef<SafetyChange | null>(null);
    /** `reverted` 是刚撤回，还能重做；换一章或助手又改了就过去了。 */
    const reverted = ref(false);
    const busy = ref(false);
    const problem = ref<SafetyProblem | null>(null);
    /** 按下时要撤的组：没撤时是助手那一轮，撤回后是撤回自成的那一组（撤它就是重做）。 */
    let target: string | null = null;
    /** 撤回之前那一轮的时刻：之后读到更晚的一轮才换掉“已撤回”。 */
    let at = "";
    let epoch = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function show(group: ChangeGroup | null): void {
        reverted.value = false;
        problem.value = null;
        target = group?.id ?? null;
        at = group?.at ?? "";
        change.value = group === null ? null : {title: group.title, at: group.at, others: new Set(group.entries.map((entry) => entry.path)).size - 1};
    }
    async function refresh(): Promise<void> {
        const history = options.history();
        const mine = ++epoch;
        const wanted = address.value;
        const group = wanted === null || history === null ? null : await history.latest(wanted);
        if (mine !== epoch || busy.value) return;
        // 撤回以后读到的是更早的一轮：先留着“重做”。
        if (reverted.value && (group === null || group.at <= at)) return;
        if (group?.id !== target || reverted.value) show(group);
    }
    function schedule(): void {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            void refresh();
        }, REFRESH_DELAY_MS);
    }

    // 程序改的文档（磁盘变了重载）才可能是助手写的；作者打字不用读。
    const onTransaction = ({transaction}: {transaction: Transaction}): void => {
        if (transaction.docChanged && transaction.getMeta("addToHistory") === false) schedule();
    };
    let watched: Editor | null = null;
    const follow = (editor: Editor | null): void => {
        watched?.off("transaction", onTransaction);
        watched = editor;
        editor?.on("transaction", onTransaction);
    };
    watch(options.editor, follow, {immediate: true});
    watch([address, options.history], () => {
        show(null);
        void refresh();
    }, {immediate: true});
    onScopeDispose(() => {
        epoch += 1;
        if (timer !== null) clearTimeout(timer);
        follow(null);
    });

    /** 撤回这一轮；已经撤回时是重做。 */
    async function toggle(): Promise<void> {
        const history = options.history();
        if (history === null || target === null || busy.value) return;
        busy.value = true;
        problem.value = null;
        const mine = epoch;
        const outcome = await history.revert({groups: [target]});
        busy.value = false;
        // 等的时候换了一章：结果属于上一章，不画在这里。
        if (mine !== epoch) return;
        problem.value = problemOf(outcome);
        if (problem.value !== null) return;
        if (outcome.status !== "reverted" || outcome.group === undefined) {
            show(null);
            void refresh();
            return;
        }
        target = outcome.group;
        reverted.value = !reverted.value;
    }

    return {change, reverted, busy, problem, toggle, refresh};
}
