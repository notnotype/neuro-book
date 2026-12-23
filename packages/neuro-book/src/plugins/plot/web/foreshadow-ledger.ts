/**
 * 伏笔账本的读取（docs/specs/plot/author-ui.md 输出 10）：一次 `nbook.plot/author` 的 `ledger`（分段取“全部”，读完所有页）与 canon 的
 * 章表（含活页夹分组），连同写入器与打开编辑窗口要的快照。账本页与章节编排的跨章伏笔共用。
 *
 * 要在组件的 `setup` 里调：读取登记跟着组件走。
 */

import {computed, watch} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorOutputs, PlotAuthorClient} from "./author";
import {foreshadowWrites} from "./foreshadow-writes";
import type {EntryOption} from "./foreshadow-writes";
import {chapterIndex} from "./labels";
import {pagedNames} from "./page-shell";
import {usePlotText} from "./text";
import type {PopoverSnapshot} from "./write-queue";

export interface ForeshadowLedgerOptions {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    /** 位置选择的值；空串是缺省位置（写到哪一章）。 */
    readonly position: () => string;
    /** 按计划读：只读。 */
    readonly planned: () => boolean;
}

export function useForeshadowLedger(options: ForeshadowLedgerOptions) {
    const {reads, client} = options;
    const text = usePlotText();
    const port = useText();

    const position = reads.usePosition(options.position);
    const chaptersRead = reads.useRead("chapters", () => ({}));
    const chapters = computed(() => chaptersRead.value?.data?.items ?? []);
    const binder = computed(() => chaptersRead.value?.data?.groups ?? []);
    /** 所选位置所在章的序号；0 是还没到第一章。 */
    const now = computed(() => {
        const at = position.value?.position;
        return at === undefined || at.kind !== "chapter" ? 0 : (chapterIndex(chapters.value).get(at.chapter) ?? 0);
    });
    const mode = computed(() => (options.planned() ? "planned" as const : "actual" as const));

    type Page = AuthorOutputs["ledger"];
    const list = reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly segment: "all"}, Page>(
        "ledger",
        () => (position.value === null ? null : {position: position.value.position, mode: mode.value, segment: "all"}),
        (input, cursor, limit) => client.call("ledger", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
        200,
    );
    // 要一次看全：有下一页就接着读。
    watch(
        [() => list.state.value?.more === true, () => list.state.value?.loading === true],
        ([more, loading]) => {
            if (more && !loading) list.more();
        },
        {immediate: true},
    );
    const names = computed(() => pagedNames(list.state.value));

    const snapshot = computed<PopoverSnapshot | null>(() => {
        const stamp = list.state.value?.data;
        if (stamp === undefined || position.value === null) return null;
        return {version: stamp.version, inputDigest: stamp.inputDigest, line: stamp.line, position: options.position(), mode: mode.value};
    });
    const blockedReason = computed(() => {
        if (options.planned()) return text("ledger.plannedReadOnly");
        const reason = reads.writeBlocked.value;
        return reason === null ? "" : port.t(reason);
    });
    const writer = foreshadowWrites({
        reads,
        client,
        text,
        position: () => position.value?.position ?? {kind: "initial"},
        line: () => position.value?.line ?? MAIN_LINE,
        nameOf: (id) => names.value[id]?.name ?? id,
    });
    const loadEntries = async (): Promise<readonly EntryOption[]> => {
        const res = await client.canonRead("findEntries", {query: "", limit: 200, ...(position.value === null ? {} : {position: position.value.position})});
        return res.ok ? res.value.items.map((item) => ({id: item.id, name: item.name, kind: item.kind})) : [];
    };

    return {
        chapters,
        binder,
        now,
        rows: computed(() => list.state.value?.items ?? []),
        names,
        loading: computed(() => list.state.value === null || list.state.value.loading),
        failure: computed(() => list.state.value?.error ?? null),
        snapshot,
        blockedReason,
        writer,
        loadEntries,
    };
}
