/**
 * 条目页的双章对比（docs/specs/canon/author-ui.md 的“双章对比”）：对照就是这一页自己的位置（它的读取、来历、抽屉照旧），这里只为
 * 基准另读一份 `entry`，再把两份的差别写成行。基准、只看变动记在标签状态里。
 */

import {computed} from "vue";
import type {ComputedRef} from "vue";

import type {ReadPosition} from "@notnotype/nb-canon";

import type {CanonOutputs} from "../shared/contracts";
import {diffEntryBetweenChapters} from "../shared/entry-diff";
import type {BandNode} from "./components/entry-page/timeline-band";
import {chooseAnchors, compareGroups, defaultBase, moveAnchor, positionOrder} from "./entry-compare";
import type {CompareAnchors, CompareGroup} from "./entry-compare";
import type {EntryPageState} from "./entry-page";
import {INITIAL_POSITION, positionExists, positionFromValue, positionValue} from "./positions";
import type {CanonBoundText, ChapterRef} from "./positions";
import {useWorldRead} from "./use-reads";
import type {CanonWorld} from "./world";

export interface EntryCompareOptions {
    readonly world: CanonWorld;
    readonly id: string;
    readonly state: EntryPageState;
    /** 对照：这一页的位置与读到的条目。 */
    readonly position: () => ReadPosition;
    readonly mode: () => "actual" | "planned";
    readonly entry: () => CanonOutputs["entry"] | undefined;
    /** 窗口选着的线；空串是按章节自动。 */
    readonly line: () => string;
    readonly chapters: () => readonly ChapterRef[];
    /** 时光带上的节点：缺省的基准从里面取。 */
    readonly nodes: () => readonly BandNode[];
    readonly moduleName: (type: string) => string;
    readonly text: CanonBoundText;
    /** 换这一页的位置。 */
    readonly setPosition: (value: string) => void;
}

export interface EntryCompareState {
    /** 正在对比。 */
    readonly on: ComputedRef<boolean>;
    readonly anchors: ComputedRef<CompareAnchors>;
    readonly onlyChanged: ComputedRef<boolean>;
    /** 差别；基准还没读到时为 null。 */
    readonly result: ComputedRef<{readonly groups: readonly CompareGroup[]; readonly changed: number; readonly total: number; readonly textChanged: boolean} | null>;
    readonly failed: ComputedRef<boolean>;
    /** 基准那一侧读到的条目；不在对比、还没读到时没有。 */
    readonly before: ComputedRef<CanonOutputs["entry"] | undefined>;
    toggle(on: boolean): void;
    /** 在时光带上点了一处。 */
    pick(value: string): void;
    choose(next: Partial<CompareAnchors>): void;
    setOnlyChanged(value: boolean): void;
}

export function useEntryCompare(options: EntryCompareOptions): EntryCompareState {
    const {state} = options;
    const on = computed(() => state.compare !== null && options.chapters().length > 0);
    const anchors = computed((): CompareAnchors => {
        const target = positionValue(options.position());
        const chapters = options.chapters();
        const kept = state.compare?.base ?? null;
        const picked = kept === null ? null : positionFromValue(kept);
        // 记着的基准那一章被删了、或已经不在对照之前：回到缺省。
        const usable = picked !== null && positionExists(picked, chapters) && positionOrder(kept!, chapters) < positionOrder(target, chapters);
        return {base: usable ? kept! : defaultBase(target, options.nodes(), chapters), target};
    });
    const basePosition = computed((): ReadPosition => {
        const base = positionFromValue(anchors.value.base) ?? {kind: "initial" as const};
        return options.line() === "" ? base : {...base, line: options.line()};
    });
    const baseRead = useWorldRead(options.world, "entry", () => (on.value ? {id: options.id, position: basePosition.value, mode: options.mode(), withChangedAt: true} : null));
    const result = computed(() => {
        const before = baseRead.value?.data;
        const after = options.entry();
        if (!on.value || before === undefined || after === undefined) return null;
        const sideOf = (read: CanonOutputs["entry"]) => ({view: read.view, ...(read.declarations === undefined ? {} : {declarations: read.declarations})});
        const diff = diffEntryBetweenChapters(sideOf(before), sideOf(after));
        return {
            groups: compareGroups(diff, {module: options.moduleName, before: before.refNames ?? {}, after: after.refNames ?? {}}, options.text),
            changed: diff.changed,
            total: diff.total,
            textChanged: diff.textChanged,
        };
    });
    const apply = (next: CompareAnchors): void => {
        const now = anchors.value;
        if (next === now || state.compare === null) return;
        state.compare = {...state.compare, base: next.base};
        if (next.target !== now.target) options.setPosition(next.target);
    };
    return {
        on,
        anchors,
        onlyChanged: computed(() => state.compare?.onlyChanged ?? true),
        result,
        before: computed(() => (on.value ? baseRead.value?.data : undefined)),
        failed: computed(() => baseRead.value?.data === undefined && (baseRead.value?.error ?? null) !== null),
        toggle: (next) => {
            if (!next) {
                state.compare = null;
                return;
            }
            state.compare = {base: null, onlyChanged: true};
            // 停在“最初”时前面没有可比的：对照换到最新的一处。
            const last = options.nodes().at(-1)?.value;
            if (anchors.value.target === INITIAL_POSITION && last !== undefined) options.setPosition(last);
        },
        pick: (value) => apply(moveAnchor(anchors.value, value, options.chapters())),
        choose: (next) => apply(chooseAnchors(anchors.value, next, options.chapters())),
        setOnlyChanged: (value) => {
            if (state.compare !== null) state.compare = {...state.compare, onlyChanged: value};
        },
    };
}
