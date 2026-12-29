<script setup lang="ts">
import {Button, IconButton, Input, OverlayScrollbar, Switch, Tabs} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {NAME_MAX} from "../../shared/contracts";
import type {CardGrants, GameView, LoreRow, Mode, SaveView} from "../../shared/contracts";
import type {StateChange, StateTarget} from "../../shared/state";
import type {IslandTab} from "../desk";
import {useRoleplayText} from "../text";
import CacheMeter from "./CacheMeter.vue";
import CardSettings from "./CardSettings.vue";
import PlayMode from "./PlayMode.vue";
import SecretsPanel from "./SecretsPanel.vue";
import StatePanel from "./StatePanel.vue";
import VarsPanel from "./VarsPanel.vue";
import WidgetSlot from "./WidgetSlot.vue";
import {widgetContext} from "../widgets";
import type {StageWidget} from "../widgets";
import "../roleplay.css";

/** 右侧岛（同名 .md）。 */
const props = withDefaults(defineProps<{
    tab: IslandTab;
    /** 状态没记成的原因。 */
    stateProblem?: string;
    game: GameView | null;
    project?: {readonly id: string; readonly title: string} | null;
    /** 面板头标题的位置。 */
    tabsAt?: object | null;
    /** 别的插件贡献的界面；这里只画放在右侧的。 */
    widgets?: readonly StageWidget[];
}>(), {widgets: () => [], project: null, tabsAt: null, stateProblem: ""});

const emit = defineEmits<{
    (e: "update:tab", value: IslandTab): void;
    (e: "edit", change: StateChange): void;
    (e: "revert", target: StateTarget): void;
    (e: "resettle"): void;
    (e: "auto", on: boolean): void;
    (e: "unpick", node: string): void;
    (e: "harvest"): void;
    (e: "switch", entry: string, state: "on" | "off" | null): void;
    (e: "use-project", on: boolean): void;
    (e: "save", name: string): void;
    (e: "load", node: string): void;
    (e: "rename", save: SaveView): void;
    (e: "delete", save: SaveView): void;
    (e: "rules"): void;
    (e: "card", on: boolean): void;
    (e: "card-grant", grants: CardGrants): void;
    (e: "card-compat", on: boolean): void;
    (e: "mode", mode: Mode): void;
    (e: "ruleset", id: string | null): void;
}>();

const text = useRoleplayText();
const scroller = ref<HTMLElement | null>(null);
const saveName = ref("");
const items = computed(() => [{value: "now", label: text("island.now")}, {value: "lore", label: text("island.lore")}, {value: "saves", label: text("island.saves")}]);
const rows = (...states: LoreRow["state"][]): LoreRow[] => (props.game?.lore.rows ?? []).filter((row) => states.includes(row.state));
const groups = computed(() => [
    {id: "active", title: text("island.active"), rows: rows("constant", "pinned", "key", "project")},
    {id: "dropped", title: text("island.dropped"), rows: rows("dropped")},
    {id: "idle", title: text("island.idle"), rows: rows("idle")},
    {id: "off", title: text("island.off"), rows: rows("off")},
].filter((group) => group.rows.length > 0 || group.id === "active"));
/** 名字下面的一排小签：为什么带着（每轮都带、临时启用）与触发词。带着的那几条，触发词就是文字里出现了的。 */
const WORDS_MAX = 6;
const chipsOf = (row: LoreRow): readonly {readonly text: string; readonly hit: boolean}[] => [
    ...(row.state === "constant" || row.state === "pinned" ? [{text: text(`island.${row.state}`), hit: true}] : []),
    ...row.words.slice(0, WORDS_MAX).map((word) => ({text: word, hit: row.state === "key"})),
];
const share = computed(() => (props.game === null || props.game.lore.limit === 0 ? 0 : Math.min(1, props.game.lore.chars / props.game.lore.limit)));
const defaultName = computed(() => text("island.defaultSave", {count: props.game?.rounds ?? 0}));
const locked = computed(() => props.game === null || props.game.run !== null || props.game.check !== null);
const at = computed(() => (props.tabsAt instanceof HTMLElement ? props.tabsAt : null));

function save(): void {
    emit("save", saveName.value.trim() || defaultName.value);
    saveName.value = "";
}
</script>

<template>
    <div class="rp-island" data-rp-island>
        <div v-show="at === null" class="rp-island__tabs">
            <Teleport :to="at ?? 'body'" :disabled="at === null">
                <Tabs :model-value="tab" :items="items" size="sm" flush :baseline="false" :aria-label="text('island.tabs')" data-rp-island-tabs @update:model-value="(value: string) => emit('update:tab', value as IslandTab)" />
            </Teleport>
        </div>
        <div ref="scroller" class="rp-island__scroll" tabindex="-1">
            <p v-if="game === null" class="rp-island__note">{{ text("island.noGame") }}</p>
            <div v-else-if="tab === 'now'" class="rp-island__page" role="tabpanel" :aria-label="text('island.now')">
                <PlayMode :mode="game.mode" :locked="locked" @mode="(mode) => emit('mode', mode)" />
                <StatePanel :state="game.state" :problem="stateProblem" :locked="locked" @edit="(change) => emit('edit', change)" @revert="(target) => emit('revert', target)" @resettle="emit('resettle')" @auto="(on) => emit('auto', on)" />
                <VarsPanel :vars="game.state.vars" :ruleset="game.ruleset" :rulesets="game.rulesets" :locked="locked" @edit="(change) => emit('edit', change)" @revert="(target) => emit('revert', target)" @ruleset="(id) => emit('ruleset', id)" />
                <SecretsPanel :secrets="game.state.secrets" :locked="locked" @edit="(change) => emit('edit', change)" @revert="(target) => emit('revert', target)" />
                <WidgetSlot v-for="widget in widgets.filter((item) => item.placement === 'side')" :key="widget.id" :widget="widget" :context="widgetContext(game)" />
            </div>
            <div v-else-if="tab === 'lore'" class="rp-island__page" role="tabpanel" :aria-label="text('island.lore')">
                <CardSettings v-if="game.frontend !== null" :view="game.frontend" @toggle="(on) => emit('card', on)" @grant="(grants) => emit('card-grant', grants)" @compat="(on) => emit('card-compat', on)" />
                <div class="rp-budget">
                    <span class="rp-budget__label">{{ text("island.budgetLabel") }}</span>
                    <strong class="rp-budget__text">{{ text("island.budget", {chars: game.lore.chars.toLocaleString("en-US"), limit: game.lore.limit.toLocaleString("en-US")}) }}</strong>
                    <span class="rp-budget__track" aria-hidden="true"><span class="rp-budget__fill" :style="{width: `${share * 100}%`}" /></span>
                    <span class="rp-budget__note">{{ text("island.budgetCount", {count: groups[0]!.rows.length}) }}</span>
                    <span class="rp-budget__share">{{ Math.round(share * 100) }}%</span>
                </div>
                <Switch v-if="project !== null" size="sm" :model-value="game.project === project.id" :label="text('island.project', {title: project.title})" label-position="start" class="rp-island__project" data-rp-use-project @update:model-value="(on: boolean) => emit('use-project', on)" />
                <section v-for="group in groups" :key="group.id" class="rp-group" :data-rp-lore-group="group.id">
                    <h3 class="rp-group__title">{{ group.title }}<span class="rp-group__count">{{ group.rows.length }}</span></h3>
                    <p v-if="group.rows.length === 0" class="rp-island__note">{{ game.card.entries === 0 ? text("island.empty") : text("island.none") }}</p>
                    <ul>
                        <li v-for="row in group.rows" :key="row.id" class="rp-lore" :class="`is-${row.state}`" :data-rp-lore="row.name">
                            <div class="rp-lore__head">
                                <i class="rp-lore__dot" aria-hidden="true" />
                                <span class="rp-lore__name" :title="row.name">{{ row.name }}</span>
                                <IconButton v-if="row.state === 'pinned' || row.state === 'off'" size="xs" icon-class="i-lucide-undo-2" :title="text('island.restore', {name: row.name})" @click="emit('switch', row.id, null)" />
                                <Switch v-if="row.state !== 'project'" size="sm" :model-value="group.id === 'active'" :aria-label="group.id === 'active' ? text('island.disable', {name: row.name}) : text('island.enable', {name: row.name})" @update:model-value="(on: boolean) => emit('switch', row.id, on ? 'on' : 'off')" />
                            </div>
                            <p v-if="group.id === 'active' || group.id === 'dropped'" class="rp-lore__text">{{ row.text }}</p>
                            <div class="rp-lore__foot"><p class="rp-lore__words" :aria-label="row.words.length > 0 ? text('island.words', {words: row.words.slice(0, WORDS_MAX).join('、')}) : undefined">
                                <span v-for="chip in chipsOf(row)" :key="chip.text" class="rp-lore__word" :data-hit="chip.hit ? '' : undefined">{{ chip.text }}</span>
                            </p><span class="rp-lore__size">{{ text("island.chars", {count: row.chars}) }}</span></div>
                        </li>
                    </ul>
                    <p v-if="group.id === 'idle' && game.lore.more > 0" class="rp-island__note">{{ text("island.moreIdle", {count: game.lore.more}) }}</p>
                </section>
                <CacheMeter :cache="game.cache" />
                <Button size="sm" variant="ghost" icon-class="i-lucide-regex" class="rp-island__rules" data-rp-open-rules @click="emit('rules')">{{ text("rules.open") }}</Button>
            </div>
            <div v-else class="rp-island__page" role="tabpanel" :aria-label="text('island.saves')">
                <form class="rp-save" @submit.prevent="save">
                    <Input v-model="saveName" size="sm" :maxlength="NAME_MAX" :placeholder="defaultName" :aria-label="text('island.saveName')" data-rp-save-name />
                    <Button size="sm" variant="secondary" type="submit" :disabled="game.head === null" data-rp-save>{{ text("island.saveHere") }}</Button>
                </form>
                <p v-if="game.saves.length === 0" class="rp-island__note">{{ text("island.noSaves") }}</p>
                <ul v-else>
                    <li v-for="item in game.saves" :key="item.id" class="rp-save-row" :data-rp-save-row="item.name">
                        <span class="rp-save-row__name">{{ item.name }}</span>
                        <Button size="xs" variant="ghost" :disabled="locked" data-rp-load @click="emit('load', item.node)">{{ text("island.load") }}</Button>
                        <IconButton size="xs" icon-class="i-lucide-pencil" :title="text('island.renameLabel', {name: item.name})" @click="emit('rename', item)" />
                        <IconButton size="xs" icon-class="i-lucide-trash-2" :title="text('island.deleteSave', {name: item.name})" @click="emit('delete', item)" />
                    </li>
                </ul>
                <section v-if="game.branches.length > 0" class="rp-group">
                    <h3 class="rp-group__title">{{ text("island.branches") }}<span class="rp-group__count">{{ game.branches.length }}</span></h3>
                    <ul>
                        <li v-for="branch in game.branches" :key="branch.node">
                            <button type="button" class="rp-branch nb-ui-focus-ring" :class="{'is-current': branch.current}" :aria-current="branch.current ? 'true' : undefined" :disabled="locked || branch.current" :data-rp-branch="branch.node" @click="emit('load', branch.node)">
                                <span class="rp-branch__text">{{ branch.excerpt }}</span>
                                <span class="rp-branch__meta">{{ branch.current ? text("island.current") : text("island.forked", {at: branch.forkedAfter, count: branch.rounds}) }}</span>
                            </button>
                        </li>
                    </ul>
                </section>
                <section v-if="game.picked.length > 0" class="rp-group" data-rp-picked>
                    <h3 class="rp-group__title">{{ text("island.picked") }}<span class="rp-group__count">{{ game.picks }}</span><Button size="xs" variant="ghost" class="rp-picked__harvest" data-rp-island-harvest @click="emit('harvest')">{{ text("composer.preview") }}</Button></h3>
                    <ul>
                        <li v-for="item in game.picked" :key="item.node" class="rp-picked" :class="{'is-note': item.kind === 'director'}">
                            <span class="rp-picked__text">{{ item.excerpt }}</span>
                            <IconButton size="xs" icon-class="i-lucide-x" :title="text('island.unpick', {text: item.excerpt.slice(0, 12)})" @click="emit('unpick', item.node)" />
                        </li>
                    </ul>
                </section>
            </div>
        </div>
        <OverlayScrollbar :target="scroller" />
    </div>
</template>

<style scoped>
.rp-island {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
}

.rp-island ul {
    margin: 0;
    padding: 0;
    list-style: none;
}

.rp-island__tabs {
    flex: none;
    padding: 8px 16px 0;
}

.rp-island__scroll {
    flex: 1;
    overflow: hidden auto;
    min-height: 0;
    padding: 12px 16px 20px;
    outline: none;
    scrollbar-width: none;
}

.rp-island__page {
    display: flex;
    flex-direction: column;
    gap: 18px;
}

.rp-island__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-muted);
}

/* 预算一节照雷达的定稿：名目在左、数在右，下面一条细轨，再下面是条数与占比。 */
.rp-budget {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    padding-bottom: 12px;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.rp-budget__text {
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.rp-budget__track {
    grid-column: 1 / -1;
    overflow: hidden;
    height: 5px;
    margin: 7px 0 6px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.rp-budget__fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--status-warning);
    transition: width var(--motion-base) var(--ease-layout);
}

.rp-budget__note,
.rp-budget__share {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.rp-island__rules {
    align-self: flex-start;
    margin-left: -8px;
}

.rp-island__project {
    justify-content: space-between;
    width: 100%;
}

.rp-budget__share {
    justify-self: end;
}

.rp-group__title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    margin: 0 0 2px;
    font-size: calc(var(--text-xs) - 0.5px);
    font-weight: var(--weight-strong);
    line-height: 20px;
    color: var(--text-muted);
}

.rp-group__count {
    font-variant-numeric: tabular-nums;
}

.rp-lore {
    padding: 8px 0 10px;
    border-bottom: var(--border-w) solid var(--divider);
}

.rp-lore:last-child {
    border-bottom: 0;
}

.rp-lore__head {
    display: flex;
    align-items: center;
    gap: 7px;
    min-height: 24px;
}

/* 带进这一轮的点亮；放不下、等触发与停用的是素色。 */
.rp-lore__dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: var(--status-warning);
}

:is(.is-dropped, .is-idle, .is-off) .rp-lore__dot {
    background: color-mix(in srgb, var(--text-muted) 60%, transparent);
}

.rp-lore__name {
    flex: 1;
    overflow: hidden;
    font-size: calc(var(--text-xs) + 0.5px);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-off .rp-lore__name {
    color: var(--text-secondary);
}

.rp-lore__text {
    display: -webkit-box;
    overflow: hidden;
    margin: 2px 0 0 13px;
    -webkit-box-orient: vertical;
    font-size: calc(var(--text-xs) - 0.5px);
    -webkit-line-clamp: 2;
    line-height: 1.5;
    color: var(--text-secondary);
}

.rp-lore__foot {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin: 6px 0 0 13px;
}

.rp-lore__words {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
    margin: 0;
}

.rp-lore__size {
    flex: none;
    font-size: calc(var(--text-xs) - 0.5px);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.rp-lore__word {
    overflow: hidden;
    max-width: 100%;
    padding: 0 7px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    font-size: calc(var(--text-xs) - 0.5px);
    line-height: 22px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
}

.rp-lore__word[data-hit] {
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
}

.rp-save {
    display: flex;
    gap: 8px;
}

.rp-save > :first-child {
    flex: 1;
    min-width: 0;
}

.rp-save-row {
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 36px;
    border-bottom: var(--border-w) solid var(--divider);
}

.rp-save-row:last-child {
    border-bottom: 0;
}

.rp-save-row__name {
    flex: 1;
    overflow: hidden;
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-branch {
    display: flex;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    padding: 7px 8px;
    border-radius: var(--radius-control);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.rp-branch:hover:not(:disabled) {
    background: var(--bg-hover);
}

.rp-branch.is-current {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.rp-branch__text {
    flex: 1;
    overflow: hidden;
    font-family: var(--rp-font-prose);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-picked {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
}

.rp-picked__text {
    flex: 1;
    overflow: hidden;
    font-family: var(--rp-font-prose);
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.rp-picked.is-note .rp-picked__text {
    font-family: var(--rp-font-emphasis);
    color: var(--text-secondary);
}

.rp-picked__harvest {
    margin-left: auto;
}

.rp-branch__meta {
    flex: none;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
</style>
