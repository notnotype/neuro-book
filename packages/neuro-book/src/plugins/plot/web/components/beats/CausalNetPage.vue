<script setup lang="ts">
/**
 * 因果网图编辑页壳组件（docs/specs/plot/causal-net.md）：
 * 承接工作台编辑器页的生命周期、未开作品/初次读取失败/断线降级只读态与页签状态持久化，
 * 内部渲染真实数据驱动的 `StoryBeatNet` 并共用窗口级 `PlotBeatsSharedStore`。
 */
import {computed, onMounted, shallowRef, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {Button, DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../../author";
import {leadingMark, useActorLens} from "../../beats/actor-lens";
import type {ActorSecret, BeatActorNote} from "../../beats/actor-lens";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {useHubActive} from "../../hub-pane";
import {degreeLabel} from "../../labels";
import type {CausalNetPageState} from "../../pages";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import StoryBeatNet from "./StoryBeatNet.vue";
import {bt} from "../../beats/beat-text";

const props = defineProps<{
    reads: CanonReads;
    beatsStore: PlotBeatsSharedStore;
    state: CausalNetPageState;
    openArrange?: (chapterId?: string) => void;
    /** 在因果景的枢纽里：岛头换成带页签留位的那一种，并给出演员视角。 */
    hub?: boolean;
    client?: PlotAuthorClient;
}>();

const text = usePlotText();
const port = useText();
const hubActive = useHubActive("net");

onMounted(() => {
    if (props.reads.connection.value !== "no-project") {
        void props.beatsStore.ensureLoaded();
    }
});

watch(
    () => props.reads.connection.value,
    (conn) => {
        if (conn === "online" && props.beatsStore.snapshot.value === null) {
            void props.beatsStore.ensureLoaded();
        }
    },
);

/**
 * 世界线与窗口（顶栏的胶囊）是同一条：胶囊换了，图跟着换（`line`）；图上自己换了（回溯节点、跨世界线的引用），写回窗口。
 * 窗口“跟着当前章”时图看主线。初次打开以窗口的线为准，窗口没选线时才用这个标签上次停的那条。
 */
const windowLine = computed(() => props.reads.line.value || MAIN_LINE);
const initialWorld = computed(() => props.reads.line.value || props.state.worldId || MAIN_LINE);
const onWorld = (world: string): void => {
    props.state.worldId = world;
    if (world !== windowLine.value && props.reads.lineOptions.value.some((option) => option.id === world)) props.reads.setLine(world);
};

/* ---------- 演员视角 ---------- */
const person = computed(() => props.state.actor ?? null);
const lens = props.client === undefined ? null : useActorLens({
    client: props.client,
    reads: props.reads,
    line: () => windowLine.value,
    person,
    chapters: () => props.beatsStore.snapshot.value?.chapters ?? [],
    active: () => props.hub === true && hubActive.value && props.beatsStore.snapshot.value !== null,
});
const NOBODY = "none";
const lensOpen = shallowRef(false);
watch(hubActive, (now) => {
    if (!now) lensOpen.value = false;
});
const personName = computed(() => (person.value === null ? null : (lens?.candidates.value.find((item) => item.id === person.value)?.name ?? null)));
const lensItems = computed<DropdownMenuItemData[]>(() => [
    {id: NOBODY, type: "radio", group: "actor", label: text("hub.actor.nobody"), checked: personName.value === null},
    {id: "sep", label: "", separator: true},
    ...(lens?.candidates.value ?? []).map((item): DropdownMenuItemData => ({id: `p:${item.id}`, type: "radio", group: "actor", label: item.name, checked: item.id === person.value})),
]);
const chooseActor = (id: string): void => {
    props.state.actor = id === NOBODY ? null : id.slice(2);
};
const describe = (mark: ActorSecret): {readonly name: string; readonly label: string} => ({
    name: lens?.names.value[mark.point]?.name ?? mark.point,
    label: degreeLabel(mark.degree, true, text),
});
const note = (marks: readonly ActorSecret[]): BeatActorNote | null => {
    const lead = leadingMark(marks);
    if (lead === null) return null;
    const {name, label} = describe(lead);
    const all = marks.map((mark) => text("fmt.labeled", {label: describe(mark).label, value: describe(mark).name}));
    return {degree: lead.degree, label: text("hub.actor.mark", {degree: label, secret: name}), title: [personName.value ?? "", ...all].join("\n")};
};
const actor = computed(() => (lens === null || personName.value === null ? null : {name: personName.value, marks: lens.marks.value, note, describe}));

const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    if (props.reads.connection.value !== "online") return bt("theWorldServiceIsUnavailableRead");
    return null;
});

const isReadonly = computed(() => readonlyReason.value !== null);
</script>

<template>
    <div class="cnp-root" data-plot-page="causal-net">
        <div v-if="props.reads.connection.value === 'no-project'" class="cnp-center">
            <p class="cnp-muted">{{ text("page.unbound") }}</p>
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null && props.beatsStore.error.value !== null" class="cnp-center">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null" class="cnp-center">
            <p role="status" aria-busy="true" class="cnp-muted">{{ text("page.loading") }}</p>
        </div>

        <template v-else>
            <div v-if="props.beatsStore.error.value !== null || readonlyReason !== null" class="cnp-banner" role="status" data-cnp-banner>
                <span class="i-lucide-info cnp-banner-ico" aria-hidden="true" />
                <span class="cnp-banner-text">
                    {{ props.beatsStore.error.value !== null ? bt("couldntReadTheLatestWorldData") : readonlyReason }}
                </span>
                <Button v-if="props.beatsStore.error.value !== null" size="xs" variant="secondary" @click="props.beatsStore.retry()">{{ text("page.retry") }}</Button>
            </div>
            <div class="cnp-canvas">
                <StoryBeatNet
                    :store="props.beatsStore"
                    :initial-world="initialWorld"
                    :initial-direction="props.state.direction"
                    :readonly="isReadonly"
                    :readonly-reason="readonlyReason"
                    :hub="props.hub"
                    :active="hubActive"
                    :line="windowLine"
                    :actor="actor"
                    @update:world="onWorld"
                    @update:direction="(d) => (props.state.direction = d)"
                    @open-arrange="(ch) => props.openArrange?.(ch)"
                >
                    <template #hub-tools="{compact}">
                        <DropdownMenu v-model:open="lensOpen" :items="lensItems" align="end" @select="chooseActor">
                            <Button
                                size="sm"
                                :variant="personName === null ? 'ghost' : 'secondary'"
                                focus-ring="inset"
                                icon-class="i-lucide-eye"
                                :disabled="(lens?.candidates.value.length ?? 0) === 0"
                                :title="(lens?.candidates.value.length ?? 0) === 0 ? text('hub.actor.empty') : text('hub.actor.label')"
                                :aria-label="text('hub.actor.label')"
                                :data-causal-actor="person ?? ''"
                            ><span v-if="personName !== null || !compact" class="cnp-actor">{{ personName ?? text("hub.actor.short") }}</span></Button>
                        </DropdownMenu>
                    </template>
                </StoryBeatNet>
            </div>
        </template>
    </div>
</template>

<style scoped>
.cnp-root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--panel-surface);
    color: var(--text-main);
}

.cnp-center {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    padding: 32px;
}

.cnp-muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.cnp-actor {
    max-width: 7em;
    overflow: hidden;
    text-overflow: ellipsis;
}

.cnp-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.cnp-banner-ico {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--status-warning);
}

.cnp-banner-text {
    flex: 1 1 auto;
    min-width: 0;
}

.cnp-canvas {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}
</style>
