<script setup lang="ts">
/**
 * 章节编排画布底部的因果浮条（w00039 t54 第十段之二）。
 *
 * 外观与往返跳转承袭旧版底部因果浮条：
 * - 选中一拍时显示左前因、中当前拍、右后果，各最多 3 项外加 `+N` 浮层；
 * - 已讲条目写“第 N 章 · 一句话”，未讲条目画虚线写“未讲 · 一句话”，点了跳去对应讲述或侧栏行；
 * - 只展示因果关系与跳转入口，绝不点亮或压暗画布上的其它卡片。
 */
import {computed, ref, watch} from "vue";

import {Button, IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";

import type {CausalDockData, CausalDockItem} from "../../beats/story-beat-arrange-model";
import {bt} from "../../beats/beat-text";

const MAX_INLINE = 3;

const props = withDefaults(
    defineProps<{
        dock: CausalDockData | null;
        compact?: boolean;
    }>(),
    {compact: false},
);

const emit = defineEmits<{
    (event: "jump", item: CausalDockItem): void;
    (event: "edit"): void;
    (event: "close"): void;
}>();

const moreCausesOpen = ref(false);
const moreEffectsOpen = ref(false);

watch(
    () => props.dock?.beatId,
    () => {
        moreCausesOpen.value = false;
        moreEffectsOpen.value = false;
    },
);

const inlineCauses = computed(() => props.dock?.causes.slice(0, MAX_INLINE) ?? []);
const extraCauses = computed(() => props.dock?.causes.slice(MAX_INLINE) ?? []);
const inlineEffects = computed(() => props.dock?.effects.slice(0, MAX_INLINE) ?? []);
const extraEffects = computed(() => props.dock?.effects.slice(MAX_INLINE) ?? []);

function chipTooltip(item: CausalDockItem, role: "cause" | "effect"): string {
    const head = bt("text6", {value: role === "cause" ? bt("cause") : bt("effect"), chapterLabel: item.chapterLabel, text: item.text});
    const note = item.note ? ` — ${item.note}` : "";
    const cross = item.crossWorld && item.worldName ? ` [${item.worldName}]` : "";
    const tail = item.told ? bt("clickToJumpThere") : bt("notToldYetClickToFind");
    return `${head}${note}${cross}${tail}`;
}

function onPick(item: CausalDockItem) {
    moreCausesOpen.value = false;
    moreEffectsOpen.value = false;
    emit("jump", item);
}
</script>

<template>
    <Transition name="sbad-slide">
        <aside v-if="dock" class="sbad nb-ui-popover-surface" :class="{'is-compact': compact}" :aria-label="bt('causesAndEffects')" data-ba-causal-dock>
            <div class="sbad-grid">
                <!-- 左：前因 -->
                <div class="sbad-side is-causes" data-ba-dock-causes>
                    <span class="sbad-label">{{ bt("cause") }}</span>
                    <span v-if="dock.causes.length === 0" class="sbad-empty">{{ bt("noCauses") }}</span>
                    <div v-else class="sbad-chips">
                        <Tooltip v-for="item in inlineCauses" :key="item.beatId" :text="chipTooltip(item, 'cause')" side="top">
                            <Button
                                size="xs"
                                variant="ghost"
                                focus-ring="inset"
                                class="sbad-chip is-cause"
                                :class="{'is-untold': !item.told}"
                                :data-ba-dock-chip="item.beatId"
                                :data-ba-dock-told="item.told ? 'true' : 'false'"
                                @click="onPick(item)"
                            >
                                <span class="sbad-chip-ch">{{ item.chapterLabel }}</span>
                                <span class="sbad-chip-sep" aria-hidden="true">·</span>
                                <span class="sbad-chip-text">{{ item.text }}</span>
                            </Button>
                        </Tooltip>
                        <Popover v-if="extraCauses.length > 0" :open="moreCausesOpen" side="top" align="start" :label="bt('moreCauses')" @update:open="(v: boolean) => (moreCausesOpen = v)">
                            <template #trigger>
                                <Button size="xs" variant="ghost" focus-ring="inset" class="sbad-more" data-ba-dock-more="causes">+{{ extraCauses.length }}</Button>
                            </template>
                            <div class="sbad-pop-list">
                                <Button
                                    v-for="item in extraCauses"
                                    :key="item.beatId"
                                    size="xs"
                                    variant="ghost"
                                    focus-ring="inset"
                                    class="sbad-chip is-cause is-block"
                                    :class="{'is-untold': !item.told}"
                                    :data-ba-dock-chip="item.beatId"
                                    :data-ba-dock-told="item.told ? 'true' : 'false'"
                                    @click="onPick(item)"
                                >
                                    <span class="sbad-chip-ch">{{ item.chapterLabel }}</span>
                                    <span class="sbad-chip-sep" aria-hidden="true">·</span>
                                    <span class="sbad-chip-text">{{ item.text }}</span>
                                </Button>
                            </div>
                        </Popover>
                    </div>
                </div>

                <span class="i-lucide-arrow-right sbad-arrow is-left" aria-hidden="true" />

                <!-- 中：当前选中的一拍 -->
                <div class="sbad-center" data-ba-dock-center>
                    <span class="sbad-center-ch" :class="{'is-untold': !dock.told}">{{ dock.chapterLabel }}</span>
                    <span class="sbad-center-text" :title="dock.text">{{ dock.text }}</span>
                    <Button size="xs" variant="ghost" focus-ring="inset" class="sbad-edit-btn" icon-class="i-lucide-pencil" :title="bt('editThisBeatEnter')" data-ba-dock-edit @click="emit('edit')">{{ bt("edit") }}</Button>
                </div>

                <span class="i-lucide-arrow-right sbad-arrow is-right" aria-hidden="true" />

                <!-- 右：后果 -->
                <div class="sbad-side is-effects" data-ba-dock-effects>
                    <span class="sbad-label">{{ bt("effect") }}</span>
                    <span v-if="dock.effects.length === 0" class="sbad-empty">{{ bt("noEffects") }}</span>
                    <div v-else class="sbad-chips">
                        <Tooltip v-for="item in inlineEffects" :key="item.beatId" :text="chipTooltip(item, 'effect')" side="top">
                            <Button
                                size="xs"
                                variant="ghost"
                                focus-ring="inset"
                                class="sbad-chip is-effect"
                                :class="{'is-untold': !item.told}"
                                :data-ba-dock-chip="item.beatId"
                                :data-ba-dock-told="item.told ? 'true' : 'false'"
                                @click="onPick(item)"
                            >
                                <span class="sbad-chip-ch">{{ item.chapterLabel }}</span>
                                <span class="sbad-chip-sep" aria-hidden="true">·</span>
                                <span class="sbad-chip-text">{{ item.text }}</span>
                            </Button>
                        </Tooltip>
                        <Popover v-if="extraEffects.length > 0" :open="moreEffectsOpen" side="top" align="end" :label="bt('moreEffects')" @update:open="(v: boolean) => (moreEffectsOpen = v)">
                            <template #trigger>
                                <Button size="xs" variant="ghost" focus-ring="inset" class="sbad-more" data-ba-dock-more="effects">+{{ extraEffects.length }}</Button>
                            </template>
                            <div class="sbad-pop-list">
                                <Button
                                    v-for="item in extraEffects"
                                    :key="item.beatId"
                                    size="xs"
                                    variant="ghost"
                                    focus-ring="inset"
                                    class="sbad-chip is-effect is-block"
                                    :class="{'is-untold': !item.told}"
                                    :data-ba-dock-chip="item.beatId"
                                    :data-ba-dock-told="item.told ? 'true' : 'false'"
                                    @click="onPick(item)"
                                >
                                    <span class="sbad-chip-ch">{{ item.chapterLabel }}</span>
                                    <span class="sbad-chip-sep" aria-hidden="true">·</span>
                                    <span class="sbad-chip-text">{{ item.text }}</span>
                                </Button>
                            </div>
                        </Popover>
                    </div>
                </div>

                <IconButton
                    size="xs"
                    focus-ring="inset"
                    icon-class="i-lucide-x"
                    class="sbad-close"
                    :aria-label="bt('collapseCausesAndEffects')"
                    :title="bt('collapseCausesAndEffects')"
                    data-ba-dock-close
                    @click="emit('close')"
                />
            </div>
        </aside>
    </Transition>
</template>

<style scoped>
.sbad {
    position: absolute;
    left: 14px;
    right: 14px;
    bottom: 10px;
    z-index: 22;
    padding: 7px 10px;
    border-radius: var(--radius-panel);
    box-shadow: 0 6px 20px color-mix(in srgb, var(--shadow-color) 16%, transparent);
}

.sbad-grid {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
}

.sbad.is-compact .sbad-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    grid-template-rows: auto auto;
    gap: 6px 8px;
}
.sbad.is-compact .sbad-center {
    grid-column: 1 / 3;
    grid-row: 1;
}
.sbad.is-compact .sbad-close {
    grid-column: 3;
    grid-row: 1;
    justify-self: end;
}
.sbad.is-compact .sbad-side.is-causes {
    grid-column: 1;
    grid-row: 2;
}
.sbad.is-compact .sbad-arrow.is-left {
    grid-column: 2;
    grid-row: 2;
}
.sbad.is-compact .sbad-arrow.is-right {
    display: none;
}
.sbad.is-compact .sbad-side.is-effects {
    grid-column: 3;
    grid-row: 2;
}

.sbad-side {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.sbad:not(.is-compact) .sbad-side.is-causes {
    justify-content: flex-end;
    margin-left: auto;
}
.sbad:not(.is-compact) .sbad-side.is-effects {
    justify-content: flex-start;
    margin-right: auto;
}
.sbad-label {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}
.sbad-empty {
    color: var(--text-muted);
    font-size: var(--text-xs);
    opacity: 0.72;
}
.sbad-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.sbad-chip {
    max-width: 176px;
    padding: 0 7px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    justify-content: flex-start;
    overflow: hidden;
}
.sbad-chip.is-cause {
    border-color: color-mix(in srgb, var(--status-info) 30%, var(--border-color));
    background: color-mix(in srgb, var(--status-info) 8%, var(--bg-panel));
}
.sbad-chip.is-effect {
    border-color: color-mix(in srgb, var(--status-success) 30%, var(--border-color));
    background: color-mix(in srgb, var(--status-success) 8%, var(--bg-panel));
}
.sbad-chip.is-untold {
    border-style: dashed;
    border-color: var(--border-color);
    background: transparent;
    color: var(--text-secondary);
}
.sbad-chip.is-block {
    max-width: 280px;
    width: 100%;
}
.sbad-chip-ch {
    flex-shrink: 0;
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-medium);
}
.sbad-chip.is-untold .sbad-chip-ch {
    color: var(--text-muted);
}
.sbad-chip-sep {
    flex-shrink: 0;
    margin: 0 3px;
    color: var(--text-muted);
}
.sbad-chip-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    color: var(--text-main);
}
.sbad-chip.is-untold .sbad-chip-text {
    color: var(--text-secondary);
}

.sbad-more {
    flex-shrink: 0;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}
.sbad-pop-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 300px;
}

.sbad-arrow {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    opacity: 0.65;
}

.sbad-center {
    display: flex;
    flex: 0 1 280px;
    align-items: center;
    gap: 6px;
    min-width: 168px;
    padding: 3px 8px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    border: 1px solid var(--divider);
}
.sbad.is-compact .sbad-center {
    flex: none;
    min-width: 0;
}
.sbad-center-ch {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--accent-main) 13%, transparent);
    color: var(--accent-main);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
}
.sbad-center-ch.is-untold {
    background: var(--bg-panel);
    color: var(--text-muted);
    border: 1px dashed var(--border-color);
}
.sbad-center-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}
.sbad-edit-btn {
    flex-shrink: 0;
}
.sbad-close {
    flex-shrink: 0;
}

.sbad-slide-enter-active,
.sbad-slide-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}
.sbad-slide-enter-from,
.sbad-slide-leave-to {
    opacity: 0;
    transform: translateY(10px);
}

@media (prefers-reduced-motion: reduce) {
    .sbad-slide-enter-active,
    .sbad-slide-leave-active {
        transition: none;
    }
}
</style>
