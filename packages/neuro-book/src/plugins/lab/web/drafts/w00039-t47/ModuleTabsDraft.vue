<script setup lang="ts">
/**
 * w00039 t47 第 1 轮静态稿（见同名 .md）：人物条目页上新加的技能、物品栏、关系三个分页与数值的“添加一项”。外壳是真实的
 * `EntryPage`；各分页的内容是草稿自己画的，用 nb-ui 组件与主题令牌，照现有衣柜（`LookCard`）与数值（`PanelView`）的写法。
 */
import {computed} from "vue";

import {Badge, Button, DropdownMenu, IconButton, Input, Popover, SegmentedControl, Select} from "@notnotype/nb-ui/components";

import EntryPage from "nbook/plugins/canon/web/components/entry-page/EntryPage.vue";

import {BAG, NUMBER_PRESETS, NUMBERS, RELATIONS, SKILLS} from "./samples";
import type {NumberCard} from "./samples";

const props = withDefaults(defineProps<{
    tab?: "skill" | "bag" | "rel" | "panel";
    /** 列表的画法：`rows` 一行一项；`cards` 卡片网格（同衣柜）。 */
    listLook?: "rows" | "cards";
    /** 数值“添加一项”：`none` 关着；`menu` 菜单开着；`form` 菜单里写自己的数值项（名字、单位、上限）；`later` 只写了名字、加好以后在卡上设单位与上限。 */
    add?: "none" | "menu" | "form" | "later";
    /** 成对的数值（魔力与魔力上限）：`merged` 合成一张卡；`separate` 各一张。 */
    pair?: "merged" | "separate";
    /** 这一页还空着。 */
    empty?: boolean;
}>(), {tab: "skill", listLook: "rows", add: "none", pair: "merged", empty: false});

const tabs = [
    {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own" as const, removable: true, looks: true},
    {value: "data:look", label: "形象", iconClass: "i-lucide-shirt", segment: "own" as const, removable: true, looks: true},
    {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own" as const},
    {value: "data:panel", label: "数值", iconClass: "i-lucide-gauge", segment: "own" as const, removable: true, looks: true},
    {value: "data:skill", label: "技能", iconClass: "i-lucide-sparkles", segment: "own" as const, removable: true, looks: true},
    {value: "data:bag", label: "物品栏", iconClass: "i-lucide-backpack", segment: "own" as const, removable: true, looks: true},
    {value: "data:rel", label: "关系", iconClass: "i-lucide-users-round", segment: "own" as const, removable: true, looks: true},
    {value: "plot", label: "情节", iconClass: "i-lucide-git-commit-horizontal", segment: "view" as const, count: 4},
];
const tabValue = computed(() => `data:${props.tab}`);
const looks = [{value: "card", label: "用户视图"}, {value: "raw", label: "原始视图"}];
const chapters = [{chapter: "1", index: 1, title: "雨夜的来客", start: "1:start", end: "1:end"}, {chapter: "2", index: 2, title: null, start: "2:start", end: "2:end"}, {chapter: "3", index: 3, title: null, start: "3:start", end: "3:end"}];

const skills = computed(() => (props.empty ? [] : SKILLS));
const bag = computed(() => (props.empty ? [] : BAG));
const relations = computed(() => (props.empty ? [] : RELATIONS));
const more = [{id: "edit", label: "改"}, {id: "remove", label: "去掉", tone: "danger" as const}];
const format = (value: number): string => value.toLocaleString("zh-CN");
const share = (value: number, max: number): string => `${String(Math.max(0, Math.min(100, (value / max) * 100)))}%`;

/** 合成一张卡时，被当作上限的那一项不单列。“只写名字”的样子多一张刚加的空卡并选中它。 */
const added: NumberCard = {id: "好感度", label: "好感度", value: null};
const cards = computed(() => {
    const shown = props.pair === "merged" ? NUMBERS.filter((card) => !NUMBERS.some((other) => other.maxOf === card.id)) : NUMBERS;
    return props.add === "later" ? [...shown, added] : shown;
});
const selected = computed(() => (props.add === "later" ? added.id : "魔力"));
/** 已经有的项不再出现在预设里（魔力已经有了）。 */
const presets = NUMBER_PRESETS.filter((preset) => !NUMBERS.some((card) => card.id === preset.id));
const caps = [{value: "none", label: "没有上限"}, {value: "new", label: "新加上限"}, ...NUMBERS.map((card) => ({value: card.id, label: card.label}))];
const laterCaps = [{value: "none", label: "没有上限"}, {value: "new", label: "新加上限"}, ...NUMBERS.map((card) => ({value: card.id, label: card.label}))];
</script>

<template>
    <EntryPage
        status="normal"
        name="星瑕"
        summary="隐退的蓝星最强魔法少女，现在以哥哥的样子和妹妹同住"
        :chapters="chapters"
        :tabs="tabs"
        :tab="tabValue"
        kind="人物"
        appears="一开始就在"
        position="3:end"
        :editable="true"
        :looks="looks"
        look="card"
    >
        <!-- 技能：一行一项 -->
        <section v-if="props.tab === 'skill' && props.listLook === 'rows'" class="draft-list" data-draft="skill-rows">
            <p v-if="skills.length === 0" class="draft-empty">还没有技能</p>
            <ul v-else class="draft-list__rows">
                <li v-for="skill in skills" :key="skill.id" class="draft-row">
                    <div class="draft-row__head">
                        <button type="button" class="draft-row__name nb-ui-focus-ring">{{ skill.name }}</button>
                        <span v-if="skill.level !== null" class="draft-row__level">{{ skill.level }}</span>
                        <span class="draft-row__end">
                            <span v-if="skill.cost !== null" class="draft-row__cost">{{ skill.cost }}</span>
                            <DropdownMenu :items="more"><IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="`${skill.name}：更多`" /></DropdownMenu>
                        </span>
                    </div>
                    <p v-if="skill.note !== null" class="draft-row__note">{{ skill.note }}</p>
                </li>
            </ul>
            <Button size="sm" variant="ghost" class="self-start"><span class="i-lucide-plus size-3.5" aria-hidden="true" />添加技能</Button>
        </section>

        <!-- 技能：卡片网格（同衣柜） -->
        <section v-if="props.tab === 'skill' && props.listLook === 'cards'" class="draft-list" data-draft="skill-cards">
            <ul class="draft-cards">
                <li v-for="skill in skills" :key="skill.id" class="draft-card">
                    <button type="button" class="draft-card__main nb-ui-focus-ring">
                        <span class="draft-card__name">{{ skill.name }}</span>
                        <span v-if="skill.note !== null" class="draft-card__note">{{ skill.note }}</span>
                    </button>
                    <div class="draft-card__foot">
                        <Badge v-if="skill.level !== null" tone="neutral" variant="soft" size="sm">{{ skill.level }}</Badge>
                        <span v-if="skill.cost !== null" class="draft-row__cost truncate">{{ skill.cost }}</span>
                        <DropdownMenu :items="more"><IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="`${skill.name}：更多`" /></DropdownMenu>
                    </div>
                </li>
                <li><button type="button" class="draft-card draft-card--add nb-ui-focus-ring"><span class="i-lucide-plus size-4" aria-hidden="true" />添加技能</button></li>
            </ul>
        </section>

        <!-- 物品栏：一行一件，说明跟在名字后面、一行截断；数量 1 不写 -->
        <section v-if="props.tab === 'bag'" class="draft-list" data-draft="bag">
            <p v-if="bag.length === 0" class="draft-empty">还没有随身物品</p>
            <ul v-else class="draft-list__rows">
                <li v-for="item in bag" :key="item.id" class="draft-row">
                    <div class="draft-row__head">
                        <button type="button" class="draft-row__name nb-ui-focus-ring">{{ item.name }}</button>
                        <span v-if="item.note !== null" class="draft-row__inline-note">{{ item.note }}</span>
                        <span class="draft-row__end">
                            <button type="button" class="draft-row__count nb-ui-focus-ring" :aria-label="`${item.name}的数量：${String(item.count ?? 1)}`">{{ item.count === null || item.count === 1 ? "" : `×${String(item.count)}` }}</button>
                            <DropdownMenu :items="more"><IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="`${item.name}：更多`" /></DropdownMenu>
                        </span>
                    </div>
                </li>
            </ul>
            <Button size="sm" variant="ghost" class="self-start"><span class="i-lucide-plus size-3.5" aria-hidden="true" />添加物品</Button>
        </section>

        <!-- 关系：对象（按种类的小图标加链接）、关系、备注 -->
        <section v-if="props.tab === 'rel'" class="draft-list" data-draft="rel">
            <p v-if="relations.length === 0" class="draft-empty">还没有记下关系</p>
            <ul v-else class="draft-list__rows">
                <li v-for="relation in relations" :key="relation.id" class="draft-row">
                    <div class="draft-row__head">
                        <a href="#" class="draft-row__target" @click.prevent>
                            <span :class="relation.kind === '人物' ? 'i-lucide-user-round' : 'i-lucide-building-2'" class="size-3.5 shrink-0" aria-hidden="true" />{{ relation.target }}
                        </a>
                        <button type="button" class="draft-row__relation nb-ui-focus-ring" :class="{'draft-row__relation--empty': relation.relation === null}">{{ relation.relation ?? "什么关系" }}</button>
                        <span class="draft-row__end">
                            <DropdownMenu :items="more"><IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="`和${relation.target}的关系：更多`" /></DropdownMenu>
                        </span>
                    </div>
                    <p v-if="relation.note !== null" class="draft-row__note">{{ relation.note }}</p>
                </li>
            </ul>
            <Button size="sm" variant="ghost" class="self-start"><span class="i-lucide-plus size-3.5" aria-hidden="true" />添加关系</Button>
        </section>

        <!-- 数值：值卡一列，有上限的画成条；卡下面“添加数值” -->
        <section v-if="props.tab === 'panel'" class="draft-panel" data-draft="panel">
            <div class="draft-panel__cards">
                <button v-for="card in cards" :key="card.id" type="button" class="draft-panel__card nb-ui-focus-ring" :aria-pressed="card.id === selected" :data-selected="card.id === selected ? '' : undefined">
                    <span class="draft-panel__card-head">
                        <span class="text-[var(--text-secondary)]">{{ card.label }}</span>
                        <span v-if="card.mark !== undefined" class="draft-row__mark">{{ card.mark }}</span>
                    </span>
                    <span class="draft-panel__value" :class="{'draft-panel__value--empty': card.value === null}">
                        {{ card.value === null ? "还没有值" : format(card.value) }}<span v-if="card.max !== undefined" class="draft-panel__max"> / {{ format(card.max) }}</span><span v-if="card.unit !== undefined" class="draft-panel__unit">{{ card.unit }}</span>
                    </span>
                    <span v-if="card.max !== undefined && card.value !== null" class="draft-panel__bar" aria-hidden="true"><span :style="{width: share(card.value, card.max)}" /></span>
                </button>
                <Popover :open="props.add === 'menu' || props.add === 'form'" side="bottom" align="start" content-class="w-[19rem]">
                    <template #trigger>
                        <Button size="sm" variant="ghost" class="self-start"><span class="i-lucide-plus size-3.5" aria-hidden="true" />添加数值</Button>
                    </template>
                    <div class="flex flex-col gap-2">
                        <ul class="m-0 list-none p-0">
                            <li v-for="preset in presets" :key="preset.id">
                                <button type="button" class="nb-ui-menu-item w-full justify-between">
                                    <span>{{ preset.label }}</span>
                                    <span class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ "pair" in preset ? "含上限" : "unit" in preset ? preset.unit : "" }}</span>
                                </button>
                            </li>
                        </ul>
                        <form v-if="props.add === 'form'" class="draft-panel__own" @submit.prevent>
                            <Input model-value="好感度" size="sm" aria-label="名字" />
                            <div class="flex gap-2">
                                <Input model-value="" class="min-w-0 flex-1" size="sm" placeholder="单位" aria-label="单位" />
                                <Select class="min-w-0 flex-1" size="sm" model-value="new" :options="caps" aria-label="上限" />
                            </div>
                            <Button size="sm" variant="secondary" type="submit" class="self-end">添加</Button>
                        </form>
                        <form v-else class="flex gap-2" @submit.prevent>
                            <Input model-value="" class="min-w-0 flex-1" size="sm" placeholder="别的，写它的名字" aria-label="自己的数值项" />
                            <Button size="sm" variant="secondary" type="submit" disabled>添加</Button>
                        </form>
                    </div>
                </Popover>
            </div>
            <section class="min-w-64 flex-1 basis-80">
                <header class="draft-panel__ledger-head">
                    <h3 class="text-[length:var(--text-sm)] font-semibold">{{ selected }}的流水</h3>
                    <SegmentedControl v-if="props.pair === 'merged' && props.add !== 'later'" size="sm" model-value="value" :options="[{value: 'value', label: '魔力'}, {value: 'max', label: '上限'}]" aria-label="看哪一项的流水" />
                    <Popover v-if="props.add === 'later'" :open="true" side="bottom" align="end" content-class="w-[17rem]">
                        <template #trigger>
                            <Button size="sm" variant="ghost">单位与上限</Button>
                        </template>
                        <form class="flex flex-col gap-2" @submit.prevent>
                            <Input model-value="" size="sm" placeholder="单位" aria-label="单位" />
                            <Select size="sm" model-value="none" :options="laterCaps" aria-label="上限" />
                            <Button size="sm" variant="secondary" type="submit" class="self-end">保存</Button>
                        </form>
                    </Popover>
                </header>
                <p class="text-[length:var(--text-sm)] text-[var(--text-muted)]">（同现在的流水，草稿不画）</p>
            </section>
        </section>
    </EntryPage>
</template>

<style scoped>
.draft-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    font-size: var(--text-sm);
}
.draft-list__rows {
    margin: 0;
    padding: 0;
    list-style: none;
}
.draft-row {
    padding: 0.625rem 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.draft-row__head {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    min-height: 1.75rem;
}
.draft-row__name {
    flex-shrink: 0;
    font-weight: 600;
    color: var(--text-main);
    border-radius: var(--radius-control);
    text-align: left;
}
.draft-row__level {
    color: var(--text-secondary);
}
.draft-row__mark {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.draft-row__end {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
    flex-shrink: 0;
}
.draft-row__cost {
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}
.draft-row__count {
    min-width: 2.5rem;
    min-height: 1.5rem;
    text-align: right;
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
    border-radius: var(--radius-control);
}
.draft-row__note {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    line-height: 1.5;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.draft-row__inline-note {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
}
.draft-row__target {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    min-width: 6rem;
    color: var(--accent-main);
    font-weight: 600;
}
.draft-row__relation {
    color: var(--text-main);
    border-radius: var(--radius-control);
}
.draft-row__relation--empty {
    color: var(--text-muted);
}
.draft-empty {
    padding: 0.5rem 0;
    color: var(--text-muted);
}
.draft-cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr));
    gap: 0.75rem;
    margin: 0;
    padding: 0;
    list-style: none;
}
.draft-card {
    display: flex;
    flex-direction: column;
    height: 100%;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-card, 0.75rem);
    background: var(--bg-panel);
}
.draft-card__main {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.625rem 0.75rem 0;
    text-align: left;
    flex: 1;
}
.draft-card__name {
    font-weight: 600;
}
.draft-card__note {
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.draft-card__foot {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem 0.5rem 0.75rem;
}
.draft-card__foot > :last-child {
    margin-left: auto;
}
.draft-card--add {
    width: 100%;
    min-height: 7.5rem;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    border-style: dashed;
    color: var(--text-secondary);
    background: transparent;
}
.draft-panel {
    display: flex;
    flex-wrap: wrap;
    gap: 1.5rem;
    font-size: var(--text-sm);
}
.draft-panel__cards {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 13rem;
}
.draft-panel__card {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    padding: 0.5rem 0.75rem;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    text-align: left;
}
.draft-panel__card[data-selected] {
    border-color: var(--accent-main);
}
.draft-panel__card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
}
.draft-panel__value {
    font-family: var(--font-mono);
    font-size: var(--text-lg);
    font-variant-numeric: tabular-nums;
}
.draft-panel__value--empty {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--text-muted);
}
.draft-panel__max {
    color: var(--text-muted);
    font-size: var(--text-sm);
}
.draft-panel__unit {
    margin-left: 0.25em;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
}
.draft-panel__bar {
    display: block;
    height: 0.1875rem;
    margin-top: 0.25rem;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    overflow: hidden;
}
.draft-panel__bar > span {
    display: block;
    height: 100%;
    background: var(--accent-main);
}
.draft-panel__own {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-top: 0.5rem;
    border-top: var(--border-w) solid var(--divider);
}
.draft-panel__ledger-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-height: 2rem;
    margin-bottom: 0.5rem;
}
</style>
