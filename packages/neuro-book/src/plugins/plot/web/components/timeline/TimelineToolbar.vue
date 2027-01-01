<script setup lang="ts">
/** 时间轴的一条工具条（同名 .md）：在看的线、刻度、日期写法、年龄、问题、历法、撤销重做、右栏开合。 */
import {computed, ref, useId, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {Button, Checkbox, DropdownMenu, IconButton, Input, Popover, Select, Switch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {TimelineScale} from "../../pages";
import type {TimelineDesk} from "../../timeline/desk";
import {LINE_ICONS} from "../../timeline/line-look";

const props = defineProps<{
    desk: TimelineDesk;
    /** 窄到放不下两组分段：刻度收成下拉，按钮只留图标。 */
    narrow: boolean;
    sideOpen: boolean;
    /** 右栏在下面，不在右边。 */
    sideBelow?: boolean;
    /** 左边让出多少像素。 */
    lead?: number;
}>();
const emit = defineEmits<{(event: "update:sideOpen", open: boolean): void}>();

const {desk} = props;
const t = desk.text;

const many = computed(() => desk.lines.value.length > 0);
const lineIcon = (id: string): string => LINE_ICONS[id === MAIN_LINE ? "main" : (desk.summaryOf(id)?.type ?? "branch")];
const lineItems = computed<DropdownMenuItemData[]>(() => [
    ...desk.reads.lineOptions.value.map((option): DropdownMenuItemData => ({id: `line:${option.id}`, type: "radio", group: "line", label: `${"　".repeat(option.depth)}${desk.lineName(option.id)}`, iconClass: lineIcon(option.id), checked: option.id === desk.line.value})),
    ...desk.lines.value.filter((line) => !line.exists).map((line): DropdownMenuItemData => ({id: `gone:${line.id}`, label: line.name, iconClass: LINE_ICONS[line.type], disabled: true, description: t("time.line.unbuildable")})),
    {id: "sep", label: "", separator: true},
    {id: "fork", label: t("time.fork.create"), iconClass: "i-lucide-git-branch-plus", disabled: desk.blocked.value !== null},
    ...(desk.line.value === MAIN_LINE ? [] : [{id: "edit", label: t("time.fork.edit"), iconClass: "i-lucide-settings-2", disabled: desk.blocked.value !== null}]),
]);
const startFork = (): void => {
    desk.fork.value = {kind: "create", cut: desk.selected.value, trigger: null};
};
const onLine = (id: string): void => {
    if (id === "fork") startFork();
    else if (id === "edit") desk.fork.value = {kind: "edit", line: desk.line.value};
    else if (id.startsWith("line:")) desk.setLine(id.slice(5));
};

const scaleOptions = computed(() => desk.scales.value.map((value) => ({value, label: t(`time.scale.${value}`)})));
const noDayOne = computed(() => desk.frame.value?.snapshot.dayOne === undefined);
const noDayOneDescId = `tl-no-day-one-${useId()}`;

const agesOpen = ref(false);
watch(desk.active, (now) => {
    if (!now) agesOpen.value = false;
});
const query = ref("");
const chosen = computed(() => new Set(desk.state.people));
/** 选了的在前，其余按条目原来的先后；找人时只列对得上的。 */
const people = computed(() => {
    const wanted = query.value.trim();
    const found = desk.people.value.filter((entry) => wanted === "" || entry.name.includes(wanted) || entry.aliases.some((alias) => alias.includes(wanted)));
    return [...found].sort((a, b) => Number(chosen.value.has(b.id)) - Number(chosen.value.has(a.id)));
});
/** 一次最多标几个人：再多，一拍旁边写不下。 */
const MAX_PEOPLE = 4;
const toggle = (id: string, on: boolean): void => {
    desk.state.people = on ? [...desk.state.people, id] : desk.state.people.filter((item) => item !== id);
};
const undoLabel = computed(() => desk.store.past.value.at(-1)?.label ?? "");
const redoLabel = computed(() => desk.store.future.value.at(-1)?.label ?? "");
</script>

<template>
    <header class="tlt" :class="{'is-narrow': narrow}" :style="lead === undefined ? undefined : {paddingInlineStart: `${lead}px`, paddingInlineEnd: 'var(--hub-end-pad, 12px)'}" data-tl-toolbar>
        <DropdownMenu v-if="many" :items="lineItems" align="start" @select="onLine">
            <Button size="sm" variant="ghost" focus-ring="inset" :icon-class="lineIcon(desk.line.value)" :aria-label="t('time.line.pick', {line: desk.lineName(desk.line.value)})" data-tl-line>
                <span class="tlt-line">{{ desk.lineName(desk.line.value) }}</span>
                <span class="i-lucide-chevron-down tlt-caret" aria-hidden="true" />
            </Button>
        </DropdownMenu>
        <Button v-else size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-git-branch-plus" :disabled="desk.blocked.value !== null" :title="desk.blocked.value ?? t('time.fork.create')" :aria-label="t('time.fork.create')" data-tl-fork @click="startFork">
            <template v-if="!narrow">{{ t("time.fork.short") }}</template>
        </Button>

        <Select
            :model-value="desk.scale.value"
            :options="scaleOptions"
            size="sm"
            width="7.25rem"
            class="shrink-0"
            :aria-label="t('time.scale.label')"
            :title="t('time.scale.label')"
            data-tl-scale
            @update:model-value="(value: string) => desk.setScale(value as TimelineScale)"
        >
            <template #leading>
                <span class="i-lucide-calendar-range size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            </template>
        </Select>

        <span class="inline-flex shrink-0 items-center" :title="noDayOne ? t('time.naming.noDayOne') : undefined">
            <Switch
                :model-value="desk.naming.value === 'n'"
                size="sm"
                label-position="start"
                label-tone="secondary"
                :label="t('time.naming.byDayN')"
                :disabled="noDayOne"
                :aria-describedby="noDayOne ? noDayOneDescId : undefined"
                data-tl-naming
                @update:model-value="(on: boolean) => (desk.state.naming = on ? 'n' : 'date')"
            />
            <span v-if="noDayOne" :id="noDayOneDescId" class="sr-only">{{ t("time.naming.noDayOne") }}</span>
        </span>

        <Popover v-model:open="agesOpen" align="start" :label="t('time.ages.title')" content-class="tlt-ages">
            <template #trigger>
                <Button size="sm" :variant="chosen.size > 0 ? 'secondary' : 'ghost'" focus-ring="inset" icon-class="i-lucide-users" :aria-label="t('time.ages.title')" data-tl-ages>
                    <template v-if="!narrow || chosen.size > 0">{{ chosen.size === 0 ? t("time.ages.short") : t("time.ages.count", {count: chosen.size}) }}</template>
                </Button>
            </template>
            <Input v-if="desk.people.value.length > 7" v-model="query" size="sm" icon-class="i-lucide-search" :placeholder="t('time.ages.find')" :aria-label="t('time.ages.find')" />
            <ul v-if="people.length > 0" class="tlt-people">
                <li v-for="person in people" :key="person.id">
                    <Checkbox size="sm" :label="person.name" :model-value="chosen.has(person.id)" :disabled="!chosen.has(person.id) && chosen.size >= MAX_PEOPLE" :data-tl-person="person.id" @update:model-value="(on: boolean) => toggle(person.id, on)" />
                </li>
            </ul>
            <p v-else class="tlt-none">{{ t("time.ages.none") }}</p>
        </Popover>

        <span class="tlt-space" />

        <Button v-if="desk.problems.value.length > 0" size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-triangle-alert" class="tlt-problems" :aria-label="t('time.problems.count', {count: desk.problems.value.length})" data-tl-problems @click="desk.showSide('problems')">
            {{ narrow ? desk.problems.value.length : t("time.problems.count", {count: desk.problems.value.length}) }}
        </Button>
        <Button size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-calendar-cog" :title="t('time.calendar.open')" :aria-label="t('time.calendar.open')" data-tl-calendar @click="desk.calendarOpen.value = true">
            <template v-if="!narrow">{{ t("time.calendar.short") }}</template>
        </Button>
        <span class="tlt-sep" aria-hidden="true" />
        <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-undo-2" :disabled="desk.store.past.value.length === 0 || desk.blocked.value !== null" :title="t('time.undo', {label: undoLabel})" :aria-label="t('time.undo', {label: undoLabel})" data-tl-undo @click="desk.store.undo('timeline')" />
        <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-redo-2" :disabled="desk.store.future.value.length === 0 || desk.blocked.value !== null" :title="t('time.redo', {label: redoLabel})" :aria-label="t('time.redo', {label: redoLabel})" data-tl-redo @click="desk.store.redo('timeline')" />
        <IconButton size="sm" focus-ring="inset" :icon-class="sideBelow ? 'i-lucide-panel-bottom' : 'i-lucide-panel-right'" :aria-pressed="sideOpen" :title="sideOpen ? t('time.side.close') : t('time.side.open')" :aria-label="sideOpen ? t('time.side.close') : t('time.side.open')" class="nbook-toggle" data-tl-side-toggle @click="emit('update:sideOpen', !sideOpen)" />
    </header>
</template>

<style scoped>
.tlt {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    padding: 8px 12px;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}

.tlt.is-narrow {
    flex-wrap: wrap;
    gap: 4px;
    padding: 6px 8px;
}

.tlt-line {
    max-width: 11em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-narrow .tlt-line {
    max-width: 6em;
}

.tlt-caret {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.tlt-space {
    flex: 1 1 0;
}

.tlt-sep {
    width: var(--border-w);
    height: 16px;
    margin-inline: 2px;
    background: var(--divider);
}

.tlt-problems {
    color: var(--status-warning);
    font-variant-numeric: tabular-nums;
}

.tlt-people {
    display: grid;
    gap: 2px;
    max-height: 264px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
}

.tlt-people > li {
    display: flex;
    align-items: center;
    min-height: 28px;
}

.tlt-none {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
}
</style>

<!-- 浮层画在组件树之外，scoped 选不到它 -->
<style>
.tlt-ages {
    display: grid;
    gap: 8px;
    min-width: 200px;
}
</style>
