<script setup lang="ts">
/**
 * 底栏上面那一条（同名 .md）：粗纲里不再提的几条节拍留不留，与拆完点开的清单（多了、改了哪几条，设定的变化能单独去掉）。两样各画各的，
 * 要问的在上面。
 */
import {computed} from "vue";

import type {ChapterPatch} from "../../../core/author/chapter-changes";
import type {SplitDone, SplitPlan} from "../../beats/chapter-split";
import {patchLook} from "../../beats/item-patch";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSplitPanel"});

const props = withDefaults(defineProps<{
    /** 展开着的清单；没展开为 null。 */
    done: SplitDone | null;
    gone: SplitPlan["gone"];
    /** 一条节拍的那句话；已经不在了为 null。 */
    textOf: (beat: string) => string | null;
    nameOf: (entry: string) => string | null;
    failure?: string | null;
    working?: boolean;
    blocked?: string | null;
}>(), {failure: null, working: false, blocked: null});
const emit = defineEmits<{drop: [beat: string, patch: ChapterPatch]; settle: [choice: "keep" | "remove"]}>();

const text = usePlotText();
const groups = computed(() => {
    const {done} = props;
    if (done === null) return [];
    const rows = (beats: readonly string[]) => beats.flatMap((beat) => {
        const said = props.textOf(beat);
        if (said === null) return [];
        const settings = (done.settings ?? []).filter((item) => item.beat === beat).map(({patch}) => {
            const look = patchLook(patch, props.nameOf, text);
            const value = look.before !== null && look.after !== null ? text("cheat.fromTo", {before: look.before, after: look.after}) : look.after ?? "";
            return {patch, who: look.who, field: look.field, value};
        });
        return [{beat, text: said, settings}];
    });
    return [
        {id: "added", label: text("cheat.split.listAdded"), rows: rows(done.added)},
        {id: "changed", label: text("cheat.split.listChanged"), rows: rows(done.changed)},
    ].filter((group) => group.rows.length > 0);
});
const goneWords = computed(() => (props.gone.length === 1 ? "cheat.split.goneOne" : "cheat.split.goneMany"));
const inert = computed(() => props.working || props.blocked !== null);
</script>

<template>
    <div class="csp cp-scope" role="group" :aria-label="text(props.gone.length > 0 ? goneWords : 'cheat.split.listLabel')" data-cheat-split-panel>
        <div v-if="props.gone.length > 0" class="csp-gone cp-card" data-cheat-split-gone>
            <p class="csp-head"><span>{{ text(goneWords) }}</span><button type="button" class="cp-dock__act nb-ui-focus-ring" :disabled="inert" data-cheat-split-keep @click="emit('settle', 'keep')">{{ text("cheat.split.goneKeep") }}</button><button type="button" class="cp-dock__act nb-ui-focus-ring" :disabled="inert" data-cheat-split-remove @click="emit('settle', 'remove')">{{ text("cheat.setAside") }}</button></p>
            <ul class="csp-list cp-scroll"><li v-for="beat in props.gone" :key="beat.id">{{ beat.text }}</li></ul>
        </div>
        <div v-if="groups.length > 0" class="cp-card"><div class="csp-list cp-scroll" data-cheat-split-list>
            <template v-for="group in groups" :key="group.id">
                <p class="csp-label">{{ group.label }}</p>
                <div v-for="row in group.rows" :key="row.beat" class="csp-row" :data-cheat-split-row="row.beat">
                    <p>{{ row.text }}</p>
                    <p v-for="(item, at) in row.settings" :key="at" class="csp-setting" data-cheat-split-setting>
                        <span><b>{{ item.who }}</b>{{ item.value === "" ? item.field : `${item.field} ${item.value}` }}</span>
                        <button type="button" class="csp-drop nb-ui-focus-ring" :disabled="inert" :aria-label="text('cheat.split.dropLabel', {who: item.who, field: item.field})" data-cheat-split-drop @click="emit('drop', row.beat, item.patch)">{{ text("cheat.split.drop") }}</button>
                    </p>
                </div>
            </template>
        </div></div>
        <p v-if="props.failure !== null" class="csp-failure" role="status">{{ props.failure }}</p>
    </div>
</template>

<style scoped>
.csp {
    padding: 4px 12px 6px;
    font-size: 12.5px;
    line-height: 1.55;
}

.csp-gone + .cp-card {
    margin-top: 8px;
}

.csp-gone {
    padding: 8px 8px 9px 13px;
}

.csp-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
}

.csp-head span {
    min-width: 0;
    flex: 1;
}

/* 首尾留出渐隐盖到的那一截，只有一两行时字不被淡掉。 */
.csp-list {
    max-height: 216px;
    padding: 8px 13px 10px;
    overflow: hidden auto;
    overscroll-behavior: contain;
}

.csp-gone .csp-list {
    max-height: 120px;
    margin: -3px 0 -9px;
    padding: 7px 0 10px;
    color: var(--text-secondary);
    list-style: none;
}

.csp-label {
    color: var(--text-muted);
    font-size: 11.5px;
}

.csp-row + .csp-label {
    margin-top: 8px;
}

.csp-row {
    padding-block: 3px;
}

.csp-setting {
    display: flex;
    align-items: baseline;
    gap: 8px;
    color: var(--text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}

.csp-setting > span {
    min-width: 0;
    flex: 1;
    overflow-wrap: anywhere;
}

.csp-setting b {
    margin-inline-end: 5px;
    color: var(--text-secondary);
    font-weight: 500;
}

.csp-drop {
    flex: none;
    padding: 0 6px;
    border-radius: 5px;
    color: var(--text-secondary);
    font-size: 11.5px;
    line-height: 20px;
    transition: background-color var(--motion-fast);
}

.csp-drop:hover:not(:disabled) {
    background: var(--cp-wash-2);
    color: var(--text-main);
}

.csp-failure {
    padding: 5px 2px 0;
    color: var(--status-warning);
}
</style>
