<script setup lang="ts">
/**
 * 右栏顶头的大画布：右栏那座岛按给的宽画，顶头是真的，下面只画示意内容。一个场景可以并排几座，宽横屏上对着定稿看。
 * 选中、钉选、名单与“更多”的开合都在夹具里记，点得动；`open` 为真的那座挂上后点开自己的“更多”。
 */
import {onMounted, reactive, useTemplateRef} from "vue";

import type {AuxiliaryHeaderEntry} from "nbook/plugins/workbench/web/auxiliary-header";
import WorkbenchAuxiliaryHeader from "nbook/plugins/workbench/web/components/WorkbenchAuxiliaryHeader.vue";
import {workbenchText} from "nbook/plugins/workbench/shared/text";
import type {WorkbenchTextKey} from "nbook/plugins/workbench/shared/text";
import {useLabEventSink, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import {provideWorkbenchText, workbenchSceneLocale} from "./workbench-text";

const props = defineProps<LabFixtureProps>();
const locale = workbenchSceneLocale(props.scene);
const text = provideWorkbenchText(locale);
const message = (key: WorkbenchTextKey, params?: Readonly<Record<string, string | number>>): string => text.t(workbenchText(key, params));
const AVATAR = new URL("../../../bots/builtin/lyra/avatar.webp", import.meta.url).href;
const english = locale === "en-US";
const sink = useLabEventSink();

const labels = {
    group: message("shell.auxiliaryHeader.label"), more: message("shell.auxiliaryHeader.more"), moreWaiting: message("shell.auxiliaryHeader.moreWaiting"), roster: message("shell.auxiliaryHeader.roster"), backToChat: message("shell.auxiliaryHeader.backToChat"), menu: message("shell.auxiliaryHeader.menu"),
    search: message("shell.auxiliaryHeader.search"), clear: message("shell.auxiliaryHeader.clear"), builtin: message("shell.auxiliaryHeader.builtin"), plugins: message("shell.auxiliaryHeader.plugins"), empty: message("shell.auxiliaryHeader.empty"), pin: message("shell.auxiliaryHeader.pin"), unpin: message("shell.auxiliaryHeader.unpin"),
    moreCurrent: (name: string) => message("shell.auxiliaryHeader.moreCurrent", {name}),
    waiting: (name: string, count: number) => message("shell.auxiliaryHeader.waiting", {name, count}),
    rowMenu: (name: string) => message("shell.auxiliaryHeader.rowMenu", {name}),
};

interface Panel {
    readonly width: number;
    readonly caption: string;
    readonly roster: boolean;
    readonly open: boolean;
    current: string;
    pinned: string[];
    readonly waiting: Readonly<Record<string, number>>;
    rosterOpen: boolean;
}
const panel = (width: number, caption: string, over: Partial<Panel> = {}): Panel => ({width, caption, roster: true, open: false, current: "chat", pinned: [], waiting: {}, rosterOpen: false, ...over});
const SCENES: Readonly<Record<string, () => Panel[]>> = {
    board: () => [
        panel(380, "380，看着对话"),
        panel(380, "380，看着本章剧情", {current: "plot"}),
        panel(310, "310，短名"),
        panel(380, "380，钉着工作流", {pinned: ["flow"]}),
        panel(480, "480，钉着工作流", {pinned: ["flow"]}),
        panel(380, "380，看着“更多”里的工作流", {current: "flow"}),
        panel(380, "380，对话与工作流都有事等处理", {waiting: {chat: 2, flow: 1}}),
    ],
    more: () => [panel(380, "“更多”展开", {open: true, pinned: ["acme.stats"], waiting: {flow: 1}})],
    narrow: () => [panel(335, "335，短名"), panel(310, "310，短名"), panel(270, "270，只剩图标"), panel(336, "336，全名")],
    english: () => [panel(380, "380"), panel(310, "310"), panel(480, "480", {pinned: ["flow"]}), panel(380, "380", {current: "flow", waiting: {chat: 12}})],
};
const panels = reactive((SCENES[props.scene] ?? SCENES.board!)());

function entriesOf(at: Panel): AuxiliaryHeaderEntry[] {
    const entry = (id: string, label: string, icon: string, over: Partial<AuxiliaryHeaderEntry> = {}): AuxiliaryHeaderEntry => ({
        id, label, icon, tooltip: label, viewId: id, current: at.current === id, pressed: at.current === id, role: "tool", avatar: null, detail: null, waiting: at.waiting[id] ?? 0, external: false, pinned: at.pinned.includes(id), ...over,
    });
    return [
        entry("chat", english ? "Lumi" : "星璃", "i-lucide-bot", {role: "bot", avatar: AVATAR}),
        entry("plot", english ? "This Chapter" : "本章剧情", "i-lucide-scroll-text", {role: "plot", shortLabel: message("shell.auxiliaryHeader.short.plot")}),
        entry("canon", english ? "Now & Canon" : "此刻与设定", "i-lucide-book-marked"),
        entry("flow", english ? "Workflows" : "工作流", "i-lucide-workflow", {detail: english ? "1 waiting for you" : "1 次等你处理"}),
        entry("external", english ? "External Agents" : "外部 Agent", "i-lucide-plug"),
        entry("acme.stats", english ? "Word Stats" : "字数统计", "i-lucide-chart-line", {external: true, detail: "acme.stats"}),
    ];
}

const root = useTemplateRef<HTMLElement>("root");
onMounted(() => {
    for (const element of root.value?.querySelectorAll<HTMLElement>("[data-lab-open] [data-auxiliary-more]") ?? []) element.click();
});
</script>

<template>
    <div ref="root" data-lab-subject class="flex min-h-[640px] w-full flex-wrap content-start gap-6 bg-(--shell-ground,var(--bg-panel)) p-6 text-(--text-main)">
        <figure v-for="(at, index) in panels" :key="index" class="m-0 grid max-w-full gap-2" :style="{width: `${String(at.width)}px`}">
            <figcaption class="text-xs text-(--text-muted)">{{ at.caption }}</figcaption>
            <section class="flex flex-col overflow-hidden rounded-[12px] bg-(--bg-panel) shadow-[0_0_0_1px_var(--divider)]" :class="at.open ? 'h-[560px]' : 'h-[176px]'" :data-lab-open="at.open ? '' : undefined" :data-lab-panel="at.width">
                <div class="h-12 flex-none">
                    <WorkbenchAuxiliaryHeader
                        v-model:roster-open="at.rosterOpen"
                        :entries="entriesOf(at)"
                        :labels="labels"
                        :roster="at.roster"
                        @select="(id: string) => (at.current = id, sink('select', id))"
                        @pin="(id: string, on: boolean) => (at.pinned = on ? [...at.pinned, id] : at.pinned.filter((item) => item !== id), sink('pin', {id, on}))"
                        @context-menu="(id: string, point: object) => sink('context-menu', {id, ...point})"
                    />
                </div>
                <div class="grid flex-1 content-start gap-2.5 bg-(--panel-surface) p-4">
                    <span v-for="share in [72, 88, 54]" :key="share" class="h-2.5 rounded-full bg-(--bg-subtle)" :style="{width: `${String(share)}%`}"></span>
                </div>
            </section>
        </figure>
    </div>
</template>
