<script setup lang="ts">
/**
 * 一个角色的卷宗（docs/specs/plot/author-ui.md 输出 16）：目标表的一组。头一行是折叠箭头、名字与条数；下面缩进一格，先是态度
 * （源自 `rel.关系`），再是目标，一行一个：状态、名字与轻重层次、为什么、冲突与基于、右边最近一次动过。
 * 点冲突与基于发 `conflict`、`based-on`，去哪由宿主定；`interactive` 为真时右边有编辑。
 */
import {computed} from "vue";

import type {AuthorAttitude, AuthorGoal} from "../../core/author/goals";
import type {AuthorName} from "../../core/author/knowing";
import {chapterLabel} from "../labels";
import type {ChapterIndex} from "../labels";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{
    /** 持有者的条目 id；名字在 `names` 里。 */
    holder: string;
    goals: readonly AuthorGoal[];
    attitudes: readonly AuthorAttitude[];
    names: Readonly<Record<string, AuthorName>>;
    chapters: ChapterIndex;
    collapsed?: boolean;
    interactive?: boolean;
    /** 从对方的“冲突”跳过来的那个目标：这一行亮一下底色。 */
    highlight?: string | null;
}>(), {collapsed: false, interactive: false, highlight: null});

const emit = defineEmits<{
    (event: "toggle"): void;
    (event: "open", id: string): void;
    (event: "conflict", id: string): void;
    (event: "based-on", point: string): void;
    (event: "edit-goal", goal: AuthorGoal, anchor: HTMLElement | null): void;
}>();

const text = usePlotText();
const nameOf = (id: string | null): string => (id === null ? "" : (props.names[id]?.name ?? id));
const STATUS = {active: "goals.status.active", blocked: "goals.status.blocked", achieved: "goals.status.achieved", abandoned: "goals.status.abandoned"} as const;
const status = (goal: AuthorGoal): string => (goal.状态 === null ? "" : text(STATUS[goal.状态]));
/** 没写态度也没说还没归纳的不列：只有一个名字，看不出什么。 */
const attitudes = computed(() => props.attitudes.filter((item) => item.notReduced || (item.态度 ?? "") !== ""));
const initial = computed(() => Array.from(nameOf(props.holder))[0] ?? "");
/** 轻重与层次写成一句小字，不各画一枚胶囊。 */
const kind = (goal: AuthorGoal): string => [goal.轻重 === null ? "" : text(`charGoals.weight.${goal.轻重}`), goal.层次 === null ? "" : text(`charGoals.layer.${goal.层次}`)].filter(Boolean).join(text("fmt.dot"));
const moved = (goal: AuthorGoal): {readonly text: string; readonly warning: boolean} => {
    if (goal.stalled) return {text: text("goals.quiet", {count: goal.quiet}), warning: true};
    if (goal.last === null) return {text: text("goals.neverMoved"), warning: false};
    return {text: text("goals.moved", {chapter: chapterLabel(goal.last.chapter, props.chapters, text)}), warning: false};
};
const anchorOf = (event: MouseEvent): HTMLElement | null => (event.currentTarget instanceof HTMLElement ? event.currentTarget : null);
</script>

<template>
    <section class="gg" :class="{'is-collapsed': props.collapsed}" :data-goal-holder="props.holder" data-goal-group>
        <h2 class="gg-head">
            <button
                type="button"
                class="gg-toggle nb-ui-focus-ring"
                :aria-expanded="!props.collapsed"
                :aria-label="text(props.collapsed ? 'goals.expand' : 'goals.collapse', {name: nameOf(props.holder)})"
                @click="emit('toggle')"
            ><span class="i-lucide-chevron-down gg-chevron" aria-hidden="true" /></button>
            <button type="button" class="gg-holder nb-ui-focus-ring" :data-initial="initial" @click="emit('open', props.holder)">{{ nameOf(props.holder) }}</button>
            <span class="gg-count">{{ text("goals.count", {count: props.goals.length}) }}</span>
        </h2>
        <Transition name="nb-ui-expand">
            <div v-if="!props.collapsed" class="nb-ui-expand">
                <div>
                    <ul v-if="attitudes.length > 0" class="gg-attitudes">
                        <li v-for="attitude in attitudes" :key="attitude.object" data-attitude>
                            <span class="gg-toward">{{ text("goals.toward", {object: nameOf(attitude.object)}) }}</span><span :class="{'is-empty': attitude.notReduced}">{{ attitude.notReduced ? text("goals.notReduced") : (attitude.态度 ?? "") }}</span>
                        </li>
                    </ul>
                    <ul class="gg-goals">
                        <li v-for="goal in props.goals" :key="goal.id" class="gg-goal" :class="{'is-highlight': goal.id === props.highlight}" :data-goal-id="goal.id" data-goal>
                            <span class="gg-status" :data-status="goal.状态 ?? undefined">{{ status(goal) }}</span>
                            <div class="gg-main">
                                <p class="gg-line">
                                    <button type="button" class="gg-name nb-ui-focus-ring" @click="emit('open', goal.id)">{{ goal.name }}</button>
                                    <span class="gg-kind">{{ kind(goal) }}</span>
                                    <span v-if="goal.隐秘 !== null" class="gg-hidden"><span class="i-lucide-lock size-3" aria-hidden="true" />{{ text("goals.hidden") }}</span>
                                </p>
                                <p v-if="goal.为什么" class="gg-why">{{ goal.为什么 }}</p>
                                <p v-if="goal.conflicts.length > 0 || goal.基于.length > 0" class="gg-links">
                                    <button v-for="conflict in goal.conflicts" :key="conflict.id" type="button" class="gg-link is-conflict nb-ui-focus-ring" :data-goal-conflict="conflict.id" @click="emit('conflict', conflict.id)">
                                        <span class="i-lucide-swords size-3 shrink-0" aria-hidden="true" />
                                        <span>{{ text("goals.conflictWith", {holder: nameOf(conflict.holder), name: nameOf(conflict.id)}) }}</span>
                                    </button>
                                    <button v-for="point in goal.基于" :key="point" type="button" class="gg-link nb-ui-focus-ring" :data-goal-based-on="point" @click="emit('based-on', point)">{{ text("goals.basedOnPoint", {name: nameOf(point)}) }}</button>
                                </p>
                            </div>
                            <span class="gg-moved" :class="{'is-warning': moved(goal).warning}" data-moved>{{ moved(goal).text }}</span>
                            <button
                                v-if="props.interactive"
                                type="button"
                                class="gg-edit nb-ui-focus-ring"
                                :aria-label="text('goals.edit')"
                                :title="text('goals.edit')"
                                :data-goal-edit="goal.id"
                                @click="emit('edit-goal', goal, anchorOf($event))"
                            ><span class="i-lucide-pencil size-3.5" aria-hidden="true" /></button>
                        </li>
                    </ul>
                </div>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
.gg {
    --gg-indent: 34px;

    container-type: inline-size;
    font-size: var(--text-sm);
}
.gg-head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
}
.gg-toggle {
    display: grid;
    width: 28px;
    height: 28px;
    flex: none;
    place-items: center;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.gg-toggle:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.gg-chevron {
    width: 16px;
    height: 16px;
    transition: transform var(--motion-move) var(--ease-layout);
}
.gg.is-collapsed .gg-chevron {
    transform: rotate(-90deg);
}
.gg-holder {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    border-radius: var(--radius-inline);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    transition: color var(--motion-fast) var(--ease-layout);
}
/* 单字头像用属性画：不进选中的文字；斜杠后的空替代文字让它也不进读屏的名字 */
.gg-holder::before {
    content: attr(data-initial) / "";
    display: grid;
    width: 24px;
    height: 24px;
    place-items: center;
    border-radius: var(--radius-control);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: 13px;
    font-weight: var(--weight-medium);
}
.gg-holder:hover,
.gg-name:hover {
    color: var(--accent-text);
}
.gg-count {
    margin-left: 6px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}
.gg-attitudes,
.gg-goals {
    margin: 0;
    padding: 0;
    list-style: none;
}
.gg-attitudes {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 22px;
    padding: 4px 0 6px var(--gg-indent);
    color: var(--text-secondary);
    line-height: 1.6;
}
.gg-toward {
    color: var(--text-muted);
}
.gg-attitudes .is-empty {
    color: var(--text-muted);
}
.gg-goal {
    position: relative;
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) auto 28px;
    gap: 2px 12px;
    align-items: start;
    padding: 12px 10px 12px 10px;
    margin-left: calc(var(--gg-indent) - 10px);
    border-radius: var(--radius-control);
    transition: background-color var(--motion-base) var(--ease-layout);
}
.gg-goal:hover {
    background: color-mix(in srgb, var(--bg-hover) 60%, transparent);
}
.gg-goal.is-highlight {
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
}
.gg-status {
    padding: 2px 0;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-align: center;
}
.gg-status:empty {
    visibility: hidden;
}
.gg-status[data-status="active"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}
.gg-status[data-status="blocked"] {
    background: var(--status-warning-bg);
    color: var(--status-warning);
}
.gg-status[data-status="achieved"] {
    background: var(--status-success-bg);
    color: var(--status-success);
}
.gg-main {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 5px;
}
.gg-main p {
    margin: 0;
}
.gg-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
}
.gg-name {
    border-radius: var(--radius-inline);
    color: var(--text-main);
    font-size: var(--text-md);
    font-weight: var(--weight-medium);
    line-height: 1.45;
    text-align: left;
    transition: color var(--motion-fast) var(--ease-layout);
}
.gg-kind,
.gg-hidden,
.gg-moved {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}
.gg-hidden {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
}
.gg-why {
    color: var(--text-secondary);
    line-height: 1.6;
}
.gg-links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
}
/* 图标与上面的字左边对齐：按钮的内边距只在悬停时看得见 */
.gg-main .gg-links {
    margin-left: -8px;
}
.gg-link {
    display: inline-flex;
    min-height: 24px;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: left;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.gg-link:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.gg-link.is-conflict {
    color: var(--status-danger);
}
.gg-link.is-conflict:hover {
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--status-danger);
}
.gg-moved {
    padding-top: 3px;
    font-variant-numeric: tabular-nums;
}
.gg-moved.is-warning {
    color: var(--status-warning);
}
.gg-edit {
    display: grid;
    width: 28px;
    height: 28px;
    margin-top: -3px;
    place-items: center;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.gg-edit:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
/* 窄的版式：动过的章数落到正文下面，编辑留在右上 */
@container (width < 560px) {
    .gg-goal {
        grid-template-columns: 48px minmax(0, 1fr) 28px;
        margin-left: 0;
        padding-inline: 4px;
    }
    .gg-attitudes {
        flex-direction: column;
        padding-left: 4px;
    }
    .gg-moved {
        grid-row: 2;
        grid-column: 2;
    }
    .gg-edit {
        grid-row: 1;
        grid-column: 3;
    }
}
</style>
