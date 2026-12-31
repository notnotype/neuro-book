<script setup lang="ts">
/** 移出一条之前核对（同名 .md）：它改过的设定会变回什么。画在那一条里面，不是要移它时不画。 */
import {computed} from "vue";

import {motionMs} from "@notnotype/nb-ui/composables";

import {UNKNOWN_TINT} from "../../beats/chapter-people";
import {changesNothing, patchLook} from "../../beats/item-patch";
import type {PatchLook} from "../../beats/item-patch";
import type {ChapterPlot} from "../../beats/use-chapter-plot";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterAside"});

const props = defineProps<{plot: ChapterPlot; beat: string}>();
const text = usePlotText();
const {writes, people, entryName} = props.plot;
const {aside} = writes;
const asked = computed(() => aside.value?.change === props.beat);
/** 移出以后变回去的每一处：这一拍改后的值写在前面。收起的那一下照旧写着，不先空掉。 */
const lines = computed<readonly {readonly entry: string; readonly look: PatchLook}[]>((before) => (asked.value ? aside.value!.patches.filter((patch) => !changesNothing(patch)).map((patch) => ({entry: patch.entry, look: patchLook(patch, entryName, text)})) : (before ?? [])));
/** 展开完才知道有多高：靠近底边的一条，按钮会落在看不见的地方。 */
const show = (element: Element): void => element.scrollIntoView({block: "nearest", behavior: motionMs(element as HTMLElement, "--motion-move") > 0 ? "smooth" : "auto"});
</script>

<template>
    <Transition name="nb-ui-expand" @after-enter="show">
        <div v-if="asked" class="nb-ui-expand" data-sortable-ignore><div>
            <div class="cas" role="group" :aria-label="text('cheat.asideHeading')" data-cheat-aside>
                <p class="cas__head"><span>{{ text("cheat.asideHeading") }}</span><button type="button" class="cas__cancel nb-ui-focus-ring" data-cheat-aside-cancel @click="writes.cancelAside()">{{ text("cheat.asideCancel") }}</button><button type="button" class="cas__go nb-ui-focus-ring" data-cheat-aside-confirm @click="writes.confirmAside()">{{ text("cheat.asideConfirm") }}</button></p>
                <p v-for="(line, at) in lines" :key="at" class="cas__line" data-cheat-aside-line><i :style="{background: people.get(line.entry)?.hue ?? `var(--cp-tint-${people.get(line.entry)?.tint ?? UNKNOWN_TINT})`}" aria-hidden="true" /><span><b>{{ line.look.who }}</b>{{ text("cheat.asideField", {field: line.look.field}) }}<template v-if="line.look.before !== null && line.look.after !== null">{{ " " }}{{ line.look.after }} → {{ line.look.before }}</template><template v-else> {{ text("cheat.asideGone", {value: line.look.after ?? line.look.field}) }}</template></span></p>
            </div>
        </div></div>
    </Transition>
</template>

<style scoped>
.cas {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 7px 2px 2px 18px;
    padding: 7px 10px 8px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--status-warning) 7%, transparent);
}

.cas__head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 2px;
    font-size: 11.5px;
    font-weight: 600;
}

.cas__head button {
    padding: 2px 8px;
    border-radius: 5px;
    font-size: 11.5px;
    font-weight: 400;
}

.cas__cancel {
    margin-inline-start: auto;
    color: var(--text-muted);
}

.cas__cancel:hover {
    background: var(--cp-wash-2);
    color: var(--text-main);
}

.cas__go {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.cas__line {
    display: flex;
    align-items: baseline;
    gap: 7px;
    padding: 5px 0;
    border-top: 1px solid var(--cp-line);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
}

.cas__line i {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
}

.cas__line b {
    font-weight: 600;
}
</style>
