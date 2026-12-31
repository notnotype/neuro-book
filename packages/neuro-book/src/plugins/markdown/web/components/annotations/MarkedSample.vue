<script lang="ts">
/** 一行样例，画成正文里标记的样子（同名 .md）。 */
import {computed, defineComponent, h} from "vue";
import type {PropType, VNode} from "vue";

import type {MarkSlot} from "../../../shared/mark-look";
import {sampleRuns} from "../../parts/annotations/sample";
import type {SampleRun} from "../../parts/annotations/sample";
import "../../parts/annotations/annotations.css";

export default defineComponent({
    name: "MarkedSample",
    props: {
        text: {type: String, required: true},
        /** 给了它，有颜色可改的那几截点了交出这一截（设置页的样张）；返回 null 的不能点。 */
        slotOf: {type: Function as PropType<(run: SampleRun) => MarkSlot | null>, default: undefined},
    },
    emits: {pick: (_slot: MarkSlot, _target: HTMLElement) => true},
    setup(props, {emit}) {
        const runs = computed(() => sampleRuns(props.text));
        return () => h("span", {class: "marked-sample"}, runs.value.map((run, index) => {
            const marked = run.layers.reduceRight<Array<VNode | string>>((inner, layer) => [h("span", {class: layer}, inner)], [run.text]);
            const note = run.note === undefined ? [] : [h("span", {class: "marked-sample__note", style: {color: `var(--nb-mark-${run.tone ?? "quiet"})`}}, run.note)];
            const slot = props.slotOf?.(run) ?? null;
            // 键盘走下面“颜色”那一组，这里只是给指针的近路。
            return h("span", {
                key: index,
                class: [note.length > 0 && "marked-sample__noted", slot !== null && "marked-sample__pick"],
                ...(slot === null ? {} : {"data-mark-pick": slot, "onClick": (event: MouseEvent) => emit("pick", slot, event.currentTarget as HTMLElement)}),
            }, [...marked, ...note]);
        }));
    },
});
</script>

<style scoped>
/* 以全角引号开头的一行，不空出引号前面那半格：对话的底才和别的行对齐。 */
.marked-sample { text-spacing-trim: trim-start; }
/* 划线的几个字不拆行：小字按这个框定位，拆成两行时会落到别的字下面。 */
.marked-sample__noted {
    position: relative;
    white-space: nowrap;
}
.marked-sample__note {
    position: absolute;
    top: calc(100% - 0.35em);
    left: 0;
    font-size: 0.64em;
    line-height: 1.4;
    opacity: 0.76;
    white-space: nowrap;
}
.marked-sample__pick { cursor: pointer; }
.marked-sample__pick:hover {
    text-decoration: underline 1px color-mix(in srgb, currentColor 45%, transparent);
    text-underline-offset: 0.3em;
}
</style>
