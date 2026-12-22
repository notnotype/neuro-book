<script setup lang="ts">
/**
 * 伏笔脉络轴一页（docs/specs/plot/author-ui.md 输出 10–11；foreshadowing.md 输出 9）：把读取层接到 `ForeshadowBoard` 上。
 *
 * 数据：一次 `nbook.plot/author` 的 `ledger`（分段取“全部”，读完所有页）与 canon 的章表（含活页夹分组，画卷的范围）。工具条放进
 * canon 交的页头（`fluid`，与下面的画布同宽），和标题、“在看”合成一块。所有写入经 `foreshadow-writes.ts`，走窗口 `world.write`
 * 协调层；写入返回前本窗口已重读，脉络轴随之更新。
 */
import {computed, watch} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {foreshadowWrites} from "../foreshadow-writes";
import type {EntryOption} from "../foreshadow-writes";
import {chapterIndex} from "../labels";
import {pagedNames} from "../page-shell";
import type {LedgerPageState} from "../pages";
import {usePlotText} from "../text";
import type {PopoverSnapshot} from "../write-queue";
import ForeshadowBoard from "./ForeshadowBoard.vue";
import ForeshadowToolbar from "./ForeshadowToolbar.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: LedgerPageState;
    open: (id: string) => void;
    /** 打开某一章（章节编排里定位到它）。 */
    openChapter: (chapter: string) => void;
}>();

const text = usePlotText();
const port = useText();
const state = props.state;
// 旧版本存下的标签状态没有这几项（当时是分段表），补上缺省。
state.lens ??= "volume";
state.attention ??= false;
state.query ??= "";
state.volume ??= null;
const PageHead = props.reads.PageHead;

const position = props.reads.usePosition(() => state.position);
const chaptersRead = props.reads.useRead("chapters", () => ({}));
const chapterItems = computed(() => chaptersRead.value?.data?.items ?? []);
const now = computed(() => {
    const at = position.value?.position;
    return at === undefined || at.kind !== "chapter" ? 0 : (chapterIndex(chapterItems.value).get(at.chapter) ?? 0);
});
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["ledger"];
const list = props.reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly segment: "all"}, Page>(
    "ledger",
    () => (position.value === null ? null : {position: position.value.position, mode: mode.value, segment: "all"}),
    (input, cursor, limit) => props.client.call("ledger", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    200,
);
// 脉络轴要一次看全：有下一页就接着读。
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
    return {version: stamp.version, inputDigest: stamp.inputDigest, line: stamp.line, position: state.position, mode: mode.value};
});
const blockedReason = computed(() => {
    if (state.planned) return text("ledger.plannedReadOnly");
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const writer = foreshadowWrites({
    reads: props.reads,
    client: props.client,
    text,
    position: () => position.value?.position ?? {kind: "initial"},
    line: () => position.value?.line ?? MAIN_LINE,
    nameOf: (id) => names.value[id]?.name ?? id,
});
const loadEntries = async (): Promise<readonly EntryOption[]> => {
    const res = await props.client.canonRead("findEntries", {query: "", limit: 200, ...(position.value === null ? {} : {position: position.value.position})});
    return res.ok ? res.value.items.map((item) => ({id: item.id, name: item.name, kind: item.kind})) : [];
};
</script>

<template>
    <div class="flex h-full min-h-0 flex-col" data-plot-page="ledger">
        <template v-if="props.reads.connection.value === 'no-project'">
            <PageHead :title="text('editorPages.ledger.title')" fluid />
            <p class="px-8 py-5 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
        </template>
        <ForeshadowBoard
            v-else
            :rows="list.state.value?.items ?? []"
            :names="names"
            :chapters="chapterItems"
            :binder="chaptersRead?.data?.groups ?? []"
            :now="now"
            :loading="list.state.value === null || list.state.value.loading"
            :failure="list.state.value?.error ?? null"
            :snapshot="snapshot"
            :blocked-reason="blockedReason"
            :lens="state.lens ?? 'volume'"
            :attention="state.attention === true"
            :query="state.query ?? ''"
            :volume="state.volume ?? null"
            :writer="writer"
            :load-entries="loadEntries"
            @update:lens="(value) => (state.lens = value)"
            @update:attention="(value: boolean) => (state.attention = value)"
            @update:query="(value: string) => (state.query = value)"
            @update:volume="(value: number | null) => (state.volume = value)"
            @open-entry="props.open"
            @open-chapter="props.openChapter"
            @retry="props.reads.retry()"
        >
            <template #head="{toolbar}">
                <PageHead :title="text('editorPages.ledger.title')" :position="state.position" :planned="state.planned" fluid @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)">
                    <template #toolbar>
                        <ForeshadowToolbar v-bind="toolbar" />
                    </template>
                </PageHead>
            </template>
        </ForeshadowBoard>
    </div>
</template>
