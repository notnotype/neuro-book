<script setup lang="ts">
/**
 * 版本历史窗口（docs/specs/workspace/history.md 输出 17–21）：左边按天列版本，右边是选中那一版与现在的对照或它的全文，页脚恢复。
 * 窄的时候一次只显示一边：列表里点一版进正文，左上角返回。状态与读写在 `web/versions.ts`。
 */
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";

import {Button, EmptyState, FloatingWindow, IconButton, OverlayScrollbar, ViewSwitch} from "@notnotype/nb-ui/components";
import type {ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {FileVersion} from "../../shared/contracts";
import {useHistoryText} from "../text";
import {versionDays, versionKey} from "../versions";
import type {VersionsSession} from "../versions";
import VersionText from "./VersionText.vue";

const props = defineProps<{session: VersionsSession}>();

const text = useHistoryText();
const port = useText();
const session = props.session;

const mode = ref<"compare" | "read">("compare");
/** 窄窗口里此刻显示的是哪一边。 */
const pane = ref<"list" | "text">("list");
const body = useTemplateRef<HTMLElement>("body");
const list = useTemplateRef<HTMLElement>("list");
const reading = useTemplateRef<HTMLElement>("reading");
/** 换一版从头看起；恢复之后重读的是另一版，也一样。 */
watch(() => session.selectedKey.value, () => reading.value?.scrollTo({top: 0}));
watch(() => session.open.value, (open) => {
    if (open) pane.value = "list";
});

const modes = computed<ViewSwitchOption[]>(() => [
    {value: "compare", label: text("window.compare"), iconClass: "i-lucide-file-diff"},
    {value: "read", label: text("window.read"), iconClass: "i-lucide-file-text"},
]);
function onMode(value: ViewSwitchValue): void {
    if (value === "compare" || value === "read") mode.value = value;
}
const days = computed(() => versionDays(session.versions.value));

const clock = computed(() => new Intl.DateTimeFormat(port.locale.value, {hour: "2-digit", minute: "2-digit", hour12: false}));
const dayFormat = computed(() => new Intl.DateTimeFormat(port.locale.value, {year: "numeric", month: "short", day: "numeric"}));
function dayLabel(at: number): string {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    if (at >= start.getTime()) return text("window.today");
    start.setDate(start.getDate() - 1);
    return at >= start.getTime() ? text("window.yesterday") : dayFormat.value.format(at);
}
const timeOf = (version: FileVersion): string => clock.value.format(new Date(version.at));
function sourceOf(version: FileVersion): string {
    if (version.ref.side === "before") return text("window.original");
    if (version.source.kind === "user" && version.source.restore === true) return text("window.source.restore");
    return text(`window.source.${version.source.kind}`);
}

const selected = computed(() => session.selected.value);
const heading = computed(() => (selected.value === null ? "" : `${dayLabel(new Date(selected.value.at).getTime())} ${timeOf(selected.value)} · ${sourceOf(selected.value)}`));
const status = computed(() => (session.failure.value === null ? "" : text(`errors.${session.failure.value}`)));
const canRestore = computed(() => selected.value !== null && !selected.value.current && session.textStatus.value === "ready");

function choose(version: FileVersion): void {
    pane.value = "text";
    void session.select(versionKey(version));
}

const flat = computed(() => session.versions.value);
/** 列表是一个 Tab 停靠点：上下键换一版，焦点跟着走。 */
function onKeydown(event: KeyboardEvent): void {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const at = flat.value.findIndex((version) => versionKey(version) === session.selectedKey.value);
    const next = flat.value[Math.min(flat.value.length - 1, Math.max(0, at + step))];
    if (next === undefined) return;
    void session.select(versionKey(next));
    void nextTick(() => body.value?.querySelector<HTMLElement>("[data-version-row][aria-selected='true']")?.focus());
}
</script>

<template>
    <FloatingWindow
        v-model:open="session.open.value"
        :width="880"
        :height="680"
        :title="text('window.title')"
        :kind="text('window.title')"
        closable
        flush
        :dirty="false"
        :busy="session.restoring.value"
        :show-footer="session.versions.value.length > 0"
        :status="status"
        initial-focus="[data-version-row][aria-selected='true'], [data-version-window]"
        class="version-window"
        body-class="version-window__body"
        data-version-dialog
    >
        <template #heading><span class="version-window__name" data-version-document>{{ session.name.value }}</span></template>

        <div v-if="session.status.value === 'loading'" class="version-window__center" role="status">{{ text("window.loading") }}</div>
        <div v-else-if="session.status.value === 'failed'" class="version-window__center" role="alert">
            <p>{{ text("window.failed") }}</p>
            <Button size="sm" variant="secondary" data-version-retry @click="session.retry()">{{ text("window.retry") }}</Button>
        </div>
        <EmptyState v-else-if="session.status.value === 'unavailable'" icon-class="i-lucide-history" :title="text('window.unavailable')" class="version-window__center" />
        <EmptyState v-else-if="session.versions.value.length === 0" icon-class="i-lucide-history" :title="text('window.empty')" :description="text('window.emptyHint')" class="version-window__center" data-version-empty />
        <div v-else ref="body" class="version-window__panes" :data-pane="pane" data-version-window>
            <div class="version-window__list">
                <div ref="list" role="listbox" :aria-label="text('window.list')" class="version-window__days" @keydown="onKeydown">
                    <div v-for="day in days" :key="day.day" role="group" :aria-label="dayLabel(day.at)">
                        <h3 class="version-window__day">{{ dayLabel(day.at) }}</h3>
                        <button
                            v-for="version in day.versions"
                            :key="versionKey(version)"
                            type="button"
                            role="option"
                            class="version-window__row nb-ui-focus-ring-inset"
                            :aria-selected="versionKey(version) === session.selectedKey.value"
                            :tabindex="versionKey(version) === session.selectedKey.value ? 0 : -1"
                            :data-version-row="versionKey(version)"
                            :data-version-source="version.source.kind"
                            @click="choose(version)"
                        >
                            <span class="version-window__time">{{ timeOf(version) }}</span>
                            <span class="version-window__source">{{ sourceOf(version) }}<template v-if="version.current"> · {{ text("window.current") }}</template></span>
                            <span class="version-window__words">{{ text("window.words", {count: version.words}) }}</span>
                        </button>
                    </div>
                </div>
                <OverlayScrollbar :target="list" />
            </div>

            <section class="version-window__detail" :aria-label="heading">
                <header class="version-window__bar">
                    <IconButton class="version-window__back" size="sm" icon-class="i-lucide-arrow-left" :title="text('window.back')" @click="pane = 'list'" />
                    <span class="version-window__heading" data-version-heading>{{ heading }}</span>
                    <ViewSwitch :model-value="mode" size="sm" :options="modes" :aria-label="text('window.view')" data-version-mode @update:model-value="onMode" />
                </header>
                <div class="version-window__reading">
                    <div ref="reading" class="version-window__text nb-ui-focus-ring-inset" tabindex="0" :aria-label="heading" role="region" :aria-busy="session.textStatus.value === 'loading'">
                        <div v-if="session.textStatus.value === 'loading'" class="version-window__center" role="status">{{ text("window.textLoading") }}</div>
                        <div v-else-if="session.textStatus.value === 'failed' || session.texts.value === null" class="version-window__center" role="alert">
                            <p>{{ text("window.textFailed") }}</p>
                            <Button size="sm" variant="secondary" @click="session.retryText()">{{ text("window.retry") }}</Button>
                        </div>
                        <VersionText v-else :key="session.selectedKey.value ?? ''" :version="session.texts.value.version" :now="session.texts.value.now" :mode="mode" />
                    </div>
                    <OverlayScrollbar :target="reading" />
                </div>
            </section>
        </div>

        <template #status>
            <span v-if="session.restored.value" data-version-restored>{{ text("window.restored") }}</span>
            <span v-else-if="mode === 'compare' && canRestore" class="version-window__legend"><del>{{ text("window.removed") }}</del><ins>{{ text("window.added") }}</ins></span>
        </template>
        <template #footer="{fillsRow}">
            <Button
                variant="primary"
                :class="fillsRow ? 'flex-1' : ''"
                :disabled="!canRestore"
                :title="selected?.current === true ? text('window.isCurrent') : undefined"
                :loading="session.restoring.value"
                data-version-restore
                @click="session.restore()"
            >{{ text("window.restore") }}</Button>
        </template>
    </FloatingWindow>
</template>

<style scoped>
:global(.version-window) {
    /* 读长段的正文，面用实的：半透的面会让背后的稿纸透上来。 */
    --dialog-surface: var(--bg-panel);
}

:global(.version-window__body) {
    display: flex;
    flex-direction: column;
    container: version-window / inline-size;
    overflow: hidden;
}

.version-window__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.version-window__center {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 48px 24px;
    color: var(--text-muted);
    text-align: center;
}

.version-window__center p {
    margin: 0;
}

.version-window__panes {
    display: grid;
    flex: 1;
    grid-template-columns: 248px minmax(0, 1fr);
    min-height: 0;
}

.version-window__list {
    position: relative;
    min-height: 0;
    border-right: var(--border-w, 1px) solid var(--divider);
    background: var(--bg-subtle);
}

.version-window__days {
    height: 100%;
    overflow-y: auto;
    padding: 4px 8px 16px;
}

.version-window__day {
    margin: 0;
    padding: 12px 8px 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.version-window__row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    min-height: 32px;
    padding: 5px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.version-window__row:hover {
    background: var(--bg-hover);
}

.version-window__row[aria-selected="true"] {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.version-window__time,
.version-window__words {
    font-variant-numeric: tabular-nums;
}

.version-window__source {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.version-window__words {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.version-window__detail {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.version-window__bar {
    display: flex;
    flex-shrink: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 6px 12px 6px 24px;
}

.version-window__heading {
    flex: 1;
    min-width: 8em;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.version-window__back {
    display: none;
}

.version-window__reading {
    position: relative;
    flex: 1;
    min-height: 0;
}

.version-window__text {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow-y: auto;
}

.version-window__legend {
    display: inline-flex;
    gap: 8px;
}

.version-window__legend del,
.version-window__legend ins {
    padding: 0 6px;
    border-radius: 2px;
    color: var(--text-secondary);
    text-decoration: none;
}

.version-window__legend del {
    background: color-mix(in srgb, var(--status-danger) 20%, transparent);
}

.version-window__legend ins {
    background: color-mix(in srgb, var(--status-success) 22%, transparent);
}

/* 放不下两栏：一次一边。 */
@container version-window (max-width: 620px) {
    .version-window__panes {
        grid-template-columns: minmax(0, 1fr);
    }

    .version-window__list {
        border-right: 0;
    }

    [data-pane="list"] > .version-window__detail,
    [data-pane="text"] > .version-window__list {
        display: none;
    }

    .version-window__bar {
        padding-left: 12px;
    }

    .version-window__back {
        display: inline-flex;
    }
}
</style>
