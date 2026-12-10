<script setup lang="ts">
/**
 * SessionsFrame 的 Lab 夹具：外框的状态按场景输入给，里面的树用真实的会话行投影。时间固定，截图不随当天变化。
 */
import {computed} from "vue";

import ExplorerTree from "nbook/plugins/explorer/web/components/ExplorerTree.vue";
import SessionsFrame from "nbook/plugins/explorer/web/components/SessionsFrame.vue";
import type {SessionsViewState} from "nbook/plugins/explorer/web/sessions/view-state";
import {projectSessionRows} from "nbook/plugins/explorer/web/tree/rows";
import type {RootState} from "nbook/plugins/explorer/web/tree/model";
import {type LabFixtureProps, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import {provideExplorerText} from "./explorer-text";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const MINUTE = 60_000;

const props = defineProps<LabFixtureProps>();
provideExplorerText(props.scene);
const subject = useLabSubject<typeof SessionsFrame>(() => props.input, ["search", "retry", "new-conversation", "view-all"]);
const state = computed(() => subject.bindings.value.state as SessionsViewState);

const root = (scheme: string, focus: string | null): RootState => ({scheme, address: `${scheme}://`, kind: "mounted", group: "agent", readOnly: false, focus, mounts: "session", status: {kind: "live"}});

const rows = computed(() => {
    const titles = ["第三章的节奏调整", "人物小传：沈星璃与她很长很长的一段经历整理", null, "世界观问答", "标题候选", "伏笔回收清单"];
    const ages = [2, 40, 3 * 60, 26 * 60, 6 * 24 * 60, 40 * 24 * 60];
    return projectSessionRows({
        roots: [root("sessions", "home"), root("temps", null)],
        slots: new Map(),
        expanded: new Set(),
        showManifests: false,
        showLog: false,
        query: state.value.query.trim(),
        sessions: titles.slice(0, state.value.count).map((title, index) => ({id: `s${String(index + 1)}`, title, updatedAt: NOW - ages[index]! * MINUTE, hasTemps: false, open: index < 2, current: index === 0})),
    });
});
</script>

<template>
    <div class="grid h-full w-full grid-rows-[minmax(0,1fr)]" data-lab-subject>
        <SessionsFrame v-bind="subject.bindings.value">
            <ExplorerTree :rows="rows" :selected="[]" :focus="null" label="会话" :handle-key="() => 'none'" :now="NOW" />
        </SessionsFrame>
    </div>
</template>
