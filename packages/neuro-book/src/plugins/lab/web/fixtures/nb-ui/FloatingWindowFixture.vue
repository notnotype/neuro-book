<script setup lang="ts">
import {ref} from "vue";
import {Button, Checkbox, Field, FloatingWindow, Input, SegmentedControl, Textarea} from "@notnotype/nb-ui/components";
import ColorSwatches from "nbook/ui/color/ColorSwatches.vue";

import LabFixtureControls from "../../LabFixtureControls.vue";
import {useLabSubject} from "../../lab-subject";
import type {LabFixtureProps} from "../../lab-subject";

const props = defineProps<LabFixtureProps>();
// 关闭与缩放由组件自己发 `update:open`、`update:width`、`update:height`，model 层回写；重新打开靠控制区的按钮。
const subject = useLabSubject<typeof FloatingWindow>(() => props.input, ["confirm", "request-close", "closed"]);
/** 没有标题栏的窗口：正文自己画标题行、标成拖动区域，右端给角上的关闭按钮让位（FloatingWindow.md 的“布局”）。 */
const headerless = (): boolean => props.scene === "headerless";
/** flush 的窗口：正文贴满窗宽，属性带铺底色贴到两边，下面的内容自己留内边距（ModalDialog.md 的“布局”）。 */
const flush = (): boolean => props.scene === "flush";
/** 对象窗口的抬头（FloatingWindow.md 的“对象窗口的抬头”）：名字、一句话与“日常”都是窗口自己的状态，正文的属性带读同一条左边线。 */
const objectWindow = (): boolean => props.scene === "object" || props.scene === "object-narrow";
const name = ref("兄妹的心结");
const intent = ref("哥哥替妹妹扛下了那件事，妹妹一直不知道");
const routine = ref(false);
const tier = ref("side");
const hue = ref("oklch(0.51 0.12 252)");
const HUES = [
    {color: "oklch(0.51 0.12 252)", label: "青黛"},
    {color: "oklch(0.55 0.1 160)", label: "松绿"},
    {color: "oklch(0.58 0.14 40)", label: "赭石"},
    {color: "oklch(0.55 0.13 330)", label: "胭脂"},
];
</script>

<template>
    <FloatingWindow v-bind="subject.bindings.value">
        <template v-if="subject.slots.value.default" #default>
            <div v-if="objectWindow()" class="text-sm">
                <div class="space-y-2 border-y-[length:var(--border-w)] border-[var(--divider)] bg-[color-mix(in_srgb,var(--text-main)_4%,transparent)] px-[var(--nb-dialog-pad-inline)] py-3" data-lab-flush-band>
                    <Field label="层级" size="sm" layout="inline" label-width="3.5em" group>
                        <SegmentedControl v-model="tier" size="sm" variant="raised" :options="[{value: 'main', label: '主线'}, {value: 'side', label: '支线'}]" />
                    </Field>
                    <Field label="颜色" size="sm" layout="inline" label-width="3.5em" group data-lab-swatch-field>
                        <ColorSwatches v-model="hue" :colors="HUES" size="sm" label="颜色" />
                    </Field>
                </div>
                <p class="px-[var(--nb-dialog-pad-inline)] pt-3">正文各分区读 --nb-dialog-pad-inline，与抬头、页脚同一条左边线。</p>
            </div>
            <div v-else-if="flush()" class="text-sm">
                <div class="border-y-[length:var(--border-w)] border-[var(--divider)] bg-[color-mix(in_srgb,var(--text-main)_4%,transparent)] px-[var(--panel-p)] py-3" data-lab-flush-band>视角：星瑕家里　确定度：设想</div>
                <p class="px-[var(--panel-p)] pt-3">属性带贴满窗宽；下面各分区自己留内边距。</p>
            </div>
            <div v-else class="space-y-3 text-sm">
                <div v-if="headerless()" class="flex items-center gap-2 font-semibold" :style="{paddingRight: 'calc(var(--nb-dialog-close-room) - var(--panel-p))'}" data-dialog-drag>
                    <span class="i-lucide-images"></span>
                    <span>素材</span>
                </div>
                <p>按住留白或标题栏拖动窗口；点窗口外面不关。</p>
                <p class="text-[var(--text-muted)]">关闭、缩放都记在事件页签。</p>
            </div>
        </template>
        <template v-if="objectWindow()" #header-extra>
            <Checkbox v-model="routine" size="sm" label="日常" label-tone="secondary" />
        </template>
        <template v-if="objectWindow()" #heading>
            <Input v-model="name" variant="inline" required :invalid="name.trim() === ''" placeholder="剧情线名称" aria-label="剧情线名称" data-lab-object-name />
        </template>
        <template v-if="objectWindow()" #subheading>
            <Textarea v-model="intent" variant="inline" autosize :rows="1" :min-rows="1" :max-rows="4" placeholder="这条线要推进什么" aria-label="意图" />
        </template>
        <template v-if="subject.slots.value.footer" #footer>
            <Button variant="secondary" @click="subject.write('model', 'open', false)">取消</Button>
            <Button variant="primary" @click="subject.write('model', 'open', false)">创建</Button>
        </template>
    </FloatingWindow>
    <LabFixtureControls>
        <Button size="sm" variant="secondary" @click="subject.write('model', 'open', true)">打开窗口</Button>
    </LabFixtureControls>
</template>
