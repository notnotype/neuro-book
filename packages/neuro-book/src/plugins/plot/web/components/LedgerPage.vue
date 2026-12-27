<script setup lang="ts">
/**
 * 伏笔脉络轴一页（docs/specs/plot/author-ui.md 输出 10–11；foreshadowing.md 输出 9）：把读取层接到 `ForeshadowBoard` 上。
 *
 * 数据的读取与写入器在 `foreshadow-ledger.ts`。工具条放进 canon 交的页头（`fluid`，与下面的画布同宽），和标题、“在看”合成一块。
 * 所有写入经 `foreshadow-writes.ts`，走窗口 `world.write` 协调层；写入返回前本窗口已重读，脉络轴随之更新。
 */
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../author";
import {useForeshadowLedger} from "../foreshadow-ledger";
import {useHubActive} from "../hub-pane";
import type {LedgerPageState} from "../pages";
import {usePlotText} from "../text";
import ForeshadowBoard from "./ForeshadowBoard.vue";
import ForeshadowToolbar from "./ForeshadowToolbar.vue";
import HubBar from "./HubBar.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: LedgerPageState;
    open: (id: string) => void;
    /** 打开某一章（章节编排里定位到它）。 */
    openChapter: (chapter: string) => void;
    /** 在因果景的枢纽里：工具条在岛头，“在看”跟在后面，不画页头。 */
    hub?: boolean;
}>();

const text = usePlotText();
const state = props.state;
// 旧版本存下的标签状态没有这几项（当时是分段表），补上缺省。
state.lens ??= "volume";
state.attention ??= false;
state.query ??= "";
state.volume ??= null;
const PageHead = props.reads.PageHead;
const active = useHubActive("ledger");

const ledger = useForeshadowLedger({reads: props.reads, client: props.client, position: () => state.position, planned: () => state.planned, active: () => active.value});
</script>

<template>
    <div class="flex h-full min-h-0 flex-col" data-plot-page="ledger">
        <template v-if="props.reads.connection.value === 'no-project'">
            <PageHead :title="text('editorPages.ledger.title')" fluid />
            <p class="px-8 py-5 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
        </template>
        <ForeshadowBoard
            v-else
            :rows="ledger.rows.value"
            :names="ledger.names.value"
            :chapters="ledger.chapters.value"
            :binder="ledger.binder.value"
            :now="ledger.now.value"
            :loading="ledger.loading.value"
            :failure="ledger.failure.value"
            :snapshot="ledger.snapshot.value"
            :blocked-reason="ledger.blockedReason.value"
            :lens="state.lens ?? 'volume'"
            :attention="state.attention === true"
            :query="state.query ?? ''"
            :volume="state.volume ?? null"
            :writer="ledger.writer"
            :load-entries="ledger.loadEntries"
            @update:lens="(value) => (state.lens = value)"
            @update:attention="(value: boolean) => (state.attention = value)"
            @update:query="(value: string) => (state.query = value)"
            @update:volume="(value: number | null) => (state.volume = value)"
            @open-entry="props.open"
            @open-chapter="props.openChapter"
            @retry="props.reads.retry()"
        >
            <template #head="{toolbar}">
                <HubBar v-if="props.hub" :label="text('hub.tabs.ledger')">
                    <template #toolbar>
                        <ForeshadowToolbar class="min-w-0 grow basis-[26rem]" v-bind="toolbar" />
                        <PageHead bare :title="text('hub.tabs.ledger')" :position="state.position" :planned="state.planned" @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
                    </template>
                </HubBar>
                <PageHead
                    v-else :title="text('editorPages.ledger.title')" :position="state.position" :planned="state.planned" fluid @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)">
                    <template #toolbar>
                        <ForeshadowToolbar v-bind="toolbar" />
                    </template>
                </PageHead>
            </template>
        </ForeshadowBoard>
    </div>
</template>
