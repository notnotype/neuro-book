/**
 * 正在拆的时候节拍那张与底栏要画的（docs/specs/plot/split.md 输出 8 到 12）。`useSplitLive` 是哪儿都一样的一份，随 `use-chapter-plot.ts` 走；
 * `useSplitPanel` 只归“本章剧情”面板：底栏说不说拆分的事、跟着冒出来的几条滚。
 */

import {computed, onBeforeUnmount, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import {motionMs} from "@notnotype/nb-ui/composables";

import type {ChapterItem} from "./chapter-items";
import type {ChapterPlot} from "./use-chapter-plot";
import type {ChapterSplitUi} from "./use-chapter-split";

/** 末尾离看得见的地方这么近（像素），算正看着末尾。 */
const NEAR = 48;

export interface SplitLive {
    /** 模型在拆，或正往节拍里写。 */
    readonly working: ComputedRef<boolean>;
    /** 拆到一半、没拆成的，看着节拍时底栏也说。收起了“还没接模型”的不算：那时底栏说节拍的事。 */
    readonly splitting: ComputedRef<boolean>;
    /** 冒出来的几条；已经有这一条的（只改了说法、照旧的）不再画一遍。 */
    readonly incoming: ComputedRef<readonly string[]>;
    /** 已经拆出几条：含照旧的，和模型写到第几条一致。 */
    readonly count: ComputedRef<number>;
}

export function useSplitLive(split: ChapterSplitUi, items: Readonly<Ref<readonly ChapterItem[]>>): SplitLive {
    const lines = computed(() => ("lines" in split.state.value ? split.state.value.lines : []));
    return {
        working: computed(() => split.state.value.kind === "running" || split.state.value.kind === "writing"),
        splitting: computed(() => !["idle", "done", "stopped"].includes(split.state.value.kind) && !(split.state.value.kind === "failed" && split.state.value.folded === true)),
        incoming: computed(() => {
            const have = new Set(items.value.map((item) => item.text));
            return lines.value.filter((line) => line !== "" && !have.has(line));
        }),
        count: computed(() => lines.value.length),
    };
}

export interface SplitPanelOptions {
    readonly plot: ChapterPlot;
    /** 正看着“粗纲”那一页，前面是哪张；别的页为 null。 */
    readonly front: Readonly<Ref<"items" | "draft" | null>>;
    /** 粗纲单独摆着：拆分的事由它那边说。 */
    readonly detached: Readonly<Ref<boolean>>;
    readonly root: Readonly<Ref<HTMLElement | null>>;
    readonly scroller: Readonly<Ref<HTMLElement | null>>;
}

export interface SplitPanel {
    /** 纸卡标题下面那块说明：没拆成、没接模型。 */
    readonly strip: ComputedRef<string | null>;
    /** 看着节拍时粗纲又有了新内容：底栏给“更新节拍”，不用先翻回去。 */
    readonly outdated: ComputedRef<boolean>;
    /** 底栏该说粗纲与拆分（`draft`）、该说拆完了（`split:` 加修订号）；都不是为 null，照面板自己的。 */
    readonly says: ComputedRef<string | null>;
    /** 底栏右边那一步由 `ChapterDraftDock` 自己给，面板不再给。 */
    readonly leads: ComputedRef<boolean>;
    /** 回话画在左边。粗纲开着时按钮照旧在：“已撤销”那句会一直留着，不能把“拆出节拍”挡掉。 */
    readonly replied: ComputedRef<boolean>;
    readonly onScroll: () => void;
}

/** 在面板的 `setup` 里调用。 */
export function useSplitPanel({plot, front, detached, root, scroller}: SplitPanelOptions): SplitPanel {
    const {split, live, slot} = plot;
    const {reply} = plot.writes;
    const strip = computed(() => (!detached.value && split.state.value.kind === "failed" && split.state.value.folded !== true ? split.state.value.code : null));
    const outdated = computed(() => !detached.value && split.available && front.value === "items" && split.plan.value.before && split.behind.value);
    const says = computed(() => {
        if (detached.value) return null;
        if (live.splitting.value) return "draft";
        if (reply.value !== null) return front.value === "draft" ? "draft" : null;
        if (split.done.value !== null) return `split:${split.done.value.revision ?? ""}`;
        return outdated.value ? "draft" : null;
    });
    const written = computed(() => (slot.value?.draft.text.trim() ?? "") !== "");
    const leads = computed(() => split.available && (live.splitting.value || (front.value === "draft" ? (written.value || split.behind.value) && says.value?.startsWith("split:") !== true : outdated.value && says.value === "draft")));

    // 新节拍按原话插在中间或末尾，多半不在眼前：拆完滚到第一条。翻面时卡的高度还在长（`useHeightFollow`），
    // 先滚会被截在旧的高度上，所以等它走完。
    let seeking: ReturnType<typeof setTimeout> | undefined;
    /** 这次拆分里还跟着新的几条滚：作者自己往上滚过就不抢。 */
    let following = true;
    watch(() => split.done.value?.revision ?? null, (revision) => {
        clearTimeout(seeking);
        const first = split.done.value?.added[0];
        if (revision === null || first === undefined || root.value === null || !following) return;
        const wait = motionMs(root.value, "--motion-move");
        seeking = setTimeout(() => {
            if (front.value !== null) root.value?.querySelector(`[data-cheat-beat="${CSS.escape(first)}"]`)?.scrollIntoView({block: "center", behavior: wait > 0 ? "smooth" : "auto"});
        }, wait);
    }, {flush: "post"});
    onBeforeUnmount(() => clearTimeout(seeking));
    // 冒出来的几条接在末尾，跟着往下滚。滚的途中又来一条时位置还没到底，所以记着“跟着”，不按此刻看不看得到末尾算。
    const newest = (): Element | null => root.value?.querySelector(".ccv-leaf:not(.cp-swap-leave-active) [data-cheat-split-lines]")?.lastElementChild ?? null;
    const growing = computed(() => live.working.value && front.value === "items");
    watch([() => live.incoming.value.length, growing], ([, on]) => {
        if (!on || !following || scroller.value === null) return;
        const wait = motionMs(scroller.value, "--motion-move");
        // 新的一条从零高长出来：等它长完再滚，先滚会差一截。每来一条各等各的，不取消前一次：模型写得快时一条接一条，取消了就一直轮不到滚。
        setTimeout(() => live.working.value && following && newest()?.scrollIntoView({block: "nearest", behavior: wait > 0 ? "smooth" : "auto"}), wait);
    });
    let scrolledTo = 0;
    /** 跟着滚只会往下，往上的就是作者自己滚的：不再跟；他又滚回末尾才接着跟。内容变短被夹住的不算。 */
    function onScroll(): void {
        const box = scroller.value;
        if (box === null) return;
        const left = box.scrollHeight - box.clientHeight - box.scrollTop;
        if (growing.value) {
            if (left <= NEAR) following = true;
            else if (box.scrollTop < scrolledTo) following = false;
        }
        scrolledTo = box.scrollTop;
    }
    watch(() => split.state.value.kind === "running", (running) => {
        if (running) following = true;
    }, {flush: "sync"});
    return {strip, outdated, says, leads, replied: computed(() => reply.value !== null && !(says.value === "draft" && live.splitting.value)), onScroll};
}
