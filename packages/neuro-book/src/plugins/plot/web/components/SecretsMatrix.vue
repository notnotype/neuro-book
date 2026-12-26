<script setup lang="ts">
/**
 * “谁知道什么”的表（docs/specs/plot/author-ui.md 输出 12–13）：一行一个秘密、按主体分组；列是秘密、选中的人、别的人、读者、打算怎么揭。
 * 宽时是一张纸上的表格（表头与行头语义，秘密一列与表头在滚动时固定），`compact` 时是一行一条的列表（只渲染一种）。
 * `interactive` 为真时，每个秘密有“更多”菜单（编辑、打开条目、删除，发 `row-action`），角色格与“打算怎么揭”格为按钮，点击发 `edit-cell` / `edit-plan`。
 */
import {computed} from "vue";

import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {SecretRow} from "../../core/author/secrets";
import type {AuthorDegree} from "../../core/author/knowing";
import type {AuthorName} from "../../core/author/knowing";
import {chapterLabel, decisionLabel, degreeLabel, howLabel, listOf, placeLabel, secrecyLabel} from "../labels";
import type {ChapterIndex} from "../labels";
import {usePlotText} from "../text";
import KnowingMark from "./KnowingMark.vue";

/** “更多”菜单里对一个秘密做的事。 */
export type SecretRowAction = "edit" | "open" | "delete";

const props = withDefaults(defineProps<{
    /** `plansMore` 是服务截掉的计划与决策条数（一行至多各列 10 条）。 */
    rows: readonly (SecretRow & {readonly plansMore?: number})[];
    /** 选中的人（表的列），按显示的先后。 */
    people: readonly string[];
    names: Readonly<Record<string, AuthorName>>;
    chapters: ChapterIndex;
    /** 所选位置所在章的序号（初值是 0）：到期章不晚于它的决策用警告色。 */
    now?: number;
    /** 窄的版式：一行一条的列表。 */
    compact?: boolean;
    /** 允许点击角色格与揭示列打开锚定浮层。 */
    interactive?: boolean;
    /** 现在不能改的原因；非空时“更多”里的编辑与删除停用，原因写在提示里。 */
    blockedReason?: string;
    /** 从别处跳过来的那个秘密：这一行亮一下底色。 */
    highlight?: string | null;
}>(), {now: 0, compact: false, interactive: false, blockedReason: "", highlight: null});

const emit = defineEmits<{
    (event: "open", id: string): void;
    (event: "edit-cell", row: SecretRow, person: string, anchor: HTMLElement | null): void;
    (event: "edit-plan", row: SecretRow, anchor: HTMLElement | null): void;
    (event: "row-action", row: SecretRow, action: SecretRowAction): void;
}>();

const text = usePlotText();
const rowMenu = computed<DropdownMenuItemData[]>(() => {
    const blocked = props.blockedReason === "" ? {} : {disabled: true, title: props.blockedReason};
    return [
        {id: "edit", label: text("secrets.rowEdit"), iconClass: "i-lucide-pencil", ...blocked},
        {id: "open", label: text("secrets.rowOpen"), iconClass: "i-lucide-file-text"},
        {id: "sep", label: "", separator: true},
        {id: "delete", label: text("secrets.rowDelete"), iconClass: "i-lucide-trash-2", tone: "danger", ...blocked},
    ];
});
const nameOf = (id: string | null): string => (id === null ? text("secrets.other") : (props.names[id]?.name ?? id));
const groups = computed(() => {
    const result: {subject: string | null; rows: (SecretRow & {readonly plansMore?: number})[]}[] = [];
    for (const row of props.rows) {
        const last = result.at(-1);
        if (last !== undefined && last.subject === row.subject) last.rows.push(row);
        else result.push({subject: row.subject, rows: [row]});
    }
    return result;
});
const groupLabel = (subject: string | null): string => (subject === null ? text("secrets.other") : text("secrets.about", {name: nameOf(subject)}));
const isSecret = (row: SecretRow): boolean => row.secrecy === "secret" || row.secrecy === "topSecret";
const others = (row: SecretRow): string => {
    if (row.others.length === 0) return text("secrets.noOne");
    const listed = listOf(row.others.map((other) => text("fmt.withNote", {text: nameOf(other.person), note: degreeLabel(other.degree, isSecret(row), text)})), text);
    return row.othersTotal > row.others.length ? text("secrets.andMore", {list: listed, count: row.othersTotal - row.others.length}) : listed;
};
const reader = (row: SecretRow): {readonly degree: string; readonly from: string} => {
    const from = row.reader.degree === "knows" ? row.reader.knows : row.reader.degree === "suspects" ? row.reader.suspects : null;
    return {degree: degreeLabel(row.reader.degree, true, text), from: from === null ? "" : text("secrets.readerFrom", {place: placeLabel(from, props.chapters, text)})};
};
interface PlanLine {
    readonly text: string;
    /** `plan` 排了揭示，`done` 已写，`due` 到期还没定，`note` 决策与说明，`none` 什么都没有。 */
    readonly tone: "plan" | "done" | "due" | "note" | "none";
}
const plan = (row: SecretRow & {readonly plansMore?: number}): PlanLine[] => {
    const lines: PlanLine[] = row.reveals.map((reveal) => {
        const chapter = chapterLabel(reveal.chapter, props.chapters, text);
        const said = text(reveal.mode === "explicit" ? "secrets.revealExplicit" : "secrets.revealHint", {chapter});
        return reveal.done ? {text: text("fmt.withNote", {text: said, note: text("secrets.written")}), tone: "done"} : {text: said, tone: "plan"};
    });
    for (const decision of row.decisions) {
        if (decision.status === "decided") lines.push({text: decision.conclusion ?? decision.text, tone: "note"});
        else {
            const index = decision.due === null ? undefined : props.chapters.get(decision.due);
            lines.push({text: decisionLabel(decision, props.chapters, text), tone: index !== undefined && index <= props.now ? "due" : "note"});
        }
    }
    if ((row.plansMore ?? 0) > 0) lines.push({text: text("point.moreRows", {count: row.plansMore ?? 0}), tone: "note"});
    return lines.length === 0 ? [{text: text("secrets.noPlan"), tone: "none"}] : lines;
};
const anchorOf = (event: MouseEvent): HTMLElement | null => (event.currentTarget instanceof HTMLElement ? event.currentTarget : null);
interface Cell {
    readonly degree: AuthorDegree;
    readonly label: string;
    readonly belief: string | null;
    /** 从哪一章起、怎么知道的；一开始就知道的、那一拍还没讲过的不写章。 */
    readonly since: string;
}
const cell = (row: SecretRow, person: string): Cell => {
    const value = row.people[person];
    const degree = value?.degree ?? "none";
    const quiet = degree === "none" || degree === "unaware";
    const chapter = value?.turns?.at(-1)?.chapter ?? null;
    const since = quiet ? [] : [chapter === null ? "" : chapterLabel(chapter, props.chapters, text), value?.how == null ? "" : howLabel(value.how, text)];
    return {degree, label: degreeLabel(degree, isSecret(row), text), belief: degree === "misbelieves" ? (value?.belief ?? null) : null, since: since.filter(Boolean).join(text("fmt.dot"))};
};
/** 单字头像：名字的第一个字；用属性交给样式画，不进读屏与选中的文字。 */
const initial = (person: string): string => Array.from(nameOf(person))[0] ?? "";
</script>

<template>
    <div v-if="props.compact" class="sm-list" data-secrets-list>
        <section v-for="group in groups" :key="group.subject ?? ''" class="sm-list-group">
            <h3 class="sm-group">{{ groupLabel(group.subject) }}</h3>
            <article v-for="row in group.rows" :key="row.point" class="sm-item" :class="{'is-highlight': row.point === props.highlight}" :data-secret-id="row.point" data-secret-row>
                <div class="sm-title">
                    <button type="button" class="sm-name nb-ui-focus-ring" @click="emit('open', row.point)">{{ nameOf(row.point) }}</button>
                    <span class="sm-level" :class="{'is-top': row.secrecy === 'topSecret'}">{{ secrecyLabel(row.secrecy, text) }}</span>
                    <DropdownMenu v-if="props.interactive" :items="rowMenu" align="end" @select="(id: string) => emit('row-action', row, id as SecretRowAction)">
                        <IconButton size="xs" class="sm-more" icon-class="i-lucide-ellipsis" :aria-label="text('secrets.rowMenu', {secret: nameOf(row.point)})" :data-secret-more="row.point" />
                    </DropdownMenu>
                </div>
                <p v-if="row.question" class="sm-question">{{ row.question }}</p>
                <div class="sm-grid">
                    <template v-for="person in props.people" :key="person">
                        <component
                            :is="props.interactive ? 'button' : 'div'"
                            :type="props.interactive ? 'button' : undefined"
                            class="sm-mini"
                            :class="{'is-button nb-ui-focus-ring': props.interactive}"
                            :aria-label="props.interactive ? text('secrets.editCellLabel', {person: nameOf(person), secret: nameOf(row.point)}) : undefined"
                            :data-secret-cell="props.interactive ? `${row.point}:${person}` : undefined"
                            @click="props.interactive && emit('edit-cell', row, person, anchorOf($event))"
                        >
                            <span class="sm-mini-name">{{ nameOf(person) }}</span>
                            <KnowingMark :degree="cell(row, person).degree" :label="cell(row, person).label" />
                            <span v-if="cell(row, person).belief !== null" class="sm-belief">{{ cell(row, person).belief }}</span>
                            <span v-if="cell(row, person).since !== ''" class="sm-sub">{{ cell(row, person).since }}</span>
                        </component>
                    </template>
                </div>
                <dl class="sm-facts">
                    <div><dt>{{ text("secrets.columns.others") }}</dt><dd>{{ others(row) }}</dd></div>
                    <div><dt>{{ text("secrets.columns.reader") }}</dt><dd>{{ reader(row).degree }}<span v-if="reader(row).from !== ''" class="sm-sub">{{ reader(row).from }}</span></dd></div>
                </dl>
                <component
                    :is="props.interactive ? 'button' : 'div'"
                    :type="props.interactive ? 'button' : undefined"
                    class="sm-mini is-plan"
                    :class="{'is-button nb-ui-focus-ring': props.interactive}"
                    :aria-label="props.interactive ? text('secrets.editPlanLabel', {secret: nameOf(row.point)}) : undefined"
                    :data-secret-plan="props.interactive ? row.point : undefined"
                    @click="props.interactive && emit('edit-plan', row, anchorOf($event))"
                >
                    <span class="sm-mini-name">{{ text("secrets.columns.plan") }}</span>
                    <span v-for="(line, index) in plan(row)" :key="index" class="sm-plan" :data-tone="line.tone">{{ line.text }}</span>
                </component>
            </article>
        </section>
    </div>
    <div v-else class="sm-sheet nb-ui-scrollbar-thin" tabindex="-1" data-secrets-table>
        <table class="sm-table" :aria-label="text('secrets.tableLabel')">
            <thead>
                <tr>
                    <th scope="col" class="is-secret">{{ text("secrets.columns.secret") }}</th>
                    <th v-for="person in props.people" :key="person" scope="col" class="is-person">
                        <button type="button" class="sm-person nb-ui-focus-ring" :data-initial="initial(person)" @click="emit('open', person)">{{ nameOf(person) }}</button>
                    </th>
                    <th scope="col" class="is-others">{{ text("secrets.columns.others") }}</th>
                    <th scope="col" class="is-reader">{{ text("secrets.columns.reader") }}</th>
                    <th scope="col" class="is-plan">{{ text("secrets.columns.plan") }}</th>
                </tr>
            </thead>
            <tbody v-for="group in groups" :key="group.subject ?? ''">
                <tr>
                    <th scope="rowgroup" :colspan="props.people.length + 4" class="sm-group"><span class="sm-group-text">{{ groupLabel(group.subject) }}</span></th>
                </tr>
                <tr v-for="row in group.rows" :key="row.point" class="sm-row" :class="{'is-highlight': row.point === props.highlight}" :data-secret-id="row.point" data-secret-row>
                    <th scope="row" class="is-secret">
                        <span class="sm-title">
                            <button type="button" class="sm-name nb-ui-focus-ring" @click="emit('open', row.point)">{{ nameOf(row.point) }}</button>
                            <span class="sm-level" :class="{'is-top': row.secrecy === 'topSecret'}">{{ secrecyLabel(row.secrecy, text) }}</span>
                            <DropdownMenu v-if="props.interactive" :items="rowMenu" align="start" @select="(id: string) => emit('row-action', row, id as SecretRowAction)">
                                <IconButton size="xs" class="sm-more" icon-class="i-lucide-ellipsis" :aria-label="text('secrets.rowMenu', {secret: nameOf(row.point)})" :data-secret-more="row.point" />
                            </DropdownMenu>
                        </span>
                        <span v-if="row.question" class="sm-question">{{ row.question }}</span>
                    </th>
                    <td v-for="person in props.people" :key="person" :data-cell="person">
                        <component
                            :is="props.interactive ? 'button' : 'div'"
                            :type="props.interactive ? 'button' : undefined"
                            class="sm-cell"
                            :class="{'is-button nb-ui-focus-ring': props.interactive}"
                            :aria-label="props.interactive ? text('secrets.editCellLabel', {person: nameOf(person), secret: nameOf(row.point)}) : undefined"
                            :data-secret-cell="props.interactive ? `${row.point}:${person}` : undefined"
                            @click="props.interactive && emit('edit-cell', row, person, anchorOf($event))"
                        >
                            <KnowingMark :degree="cell(row, person).degree" :label="cell(row, person).label" />
                            <span v-if="cell(row, person).belief !== null" class="sm-belief">{{ cell(row, person).belief }}</span>
                            <span v-if="cell(row, person).since !== ''" class="sm-sub">{{ cell(row, person).since }}</span>
                        </component>
                    </td>
                    <td class="sm-others">{{ others(row) }}</td>
                    <td data-cell="reader">
                        <span class="sm-reader" :data-degree="row.reader.degree">{{ reader(row).degree }}</span>
                        <span v-if="reader(row).from !== ''" class="sm-sub">{{ reader(row).from }}</span>
                    </td>
                    <td class="is-plan">
                        <component
                            :is="props.interactive ? 'button' : 'div'"
                            :type="props.interactive ? 'button' : undefined"
                            class="sm-cell"
                            :class="{'is-button nb-ui-focus-ring': props.interactive}"
                            :aria-label="props.interactive ? text('secrets.editPlanLabel', {secret: nameOf(row.point)}) : undefined"
                            :data-secret-plan="props.interactive ? row.point : undefined"
                            @click="props.interactive && emit('edit-plan', row, anchorOf($event))"
                        >
                            <span v-for="(line, index) in plan(row)" :key="index" class="sm-plan" :data-tone="line.tone">{{ line.text }}</span>
                        </component>
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>

<style scoped>
/* 一张纸：外面一圈浅边，里面只有行间一道淡线；分层靠字号、字重与墨色深浅 */
.sm-sheet {
    position: relative;
    overflow: auto;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    outline: none;
}
.sm-table {
    width: 100%;
    min-width: 880px;
    border-collapse: separate;
    border-spacing: 0;
    text-align: left;
    font-size: var(--text-sm);
}
.sm-table th {
    font-weight: var(--weight-normal);
}
.sm-table thead th {
    position: sticky;
    z-index: 3;
    top: 0;
    padding: 11px 14px;
    border-bottom: var(--border-w) solid var(--divider);
    background: color-mix(in srgb, var(--bg-subtle) 82%, var(--bg-panel));
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
}
.sm-table .is-secret {
    left: 0;
    width: 276px;
    min-width: 236px;
    padding-left: 20px;
}
.sm-table thead .is-secret {
    z-index: 4;
}
.sm-table .is-person {
    min-width: 136px;
}
.sm-table .is-others {
    min-width: 132px;
}
.sm-table .is-reader {
    min-width: 128px;
}
.sm-table .is-plan {
    min-width: 172px;
    padding-right: 20px;
}
.sm-person {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    border-radius: var(--radius-inline);
    color: var(--text-main);
    font-size: var(--text-sm);
}
.sm-person::before {
    content: attr(data-initial) / "";
    display: grid;
    width: 20px;
    height: 20px;
    place-items: center;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: 11px;
}
.sm-person:hover {
    color: var(--accent-text);
}
.sm-group {
    padding: 16px 20px 6px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium) !important;
}
/* 横向滚动时组名留在原处 */
.sm-group-text {
    position: sticky;
    left: 20px;
}
.sm-row > * {
    padding: 12px 14px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 70%, transparent);
    vertical-align: top;
    transition: background-color var(--motion-base) var(--ease-layout);
}
tbody:last-child .sm-row:last-child > * {
    border-bottom: 0;
}
.sm-row > .is-secret {
    position: sticky;
    z-index: 2;
    background: var(--bg-panel);
}
.sm-row:hover > * {
    background: color-mix(in srgb, var(--bg-hover) 55%, var(--bg-panel));
}
.sm-row.is-highlight > *,
.sm-item.is-highlight {
    background: color-mix(in srgb, var(--accent-main) 9%, var(--bg-panel));
}
.sm-title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
}
.sm-name {
    border-radius: var(--radius-inline);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    line-height: 1.4;
    text-align: left;
    transition: color var(--motion-fast) var(--ease-layout);
}
.sm-name:hover {
    color: var(--accent-text);
}
.sm-level {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}
.sm-level.is-top {
    color: var(--status-danger);
}
.sm-more {
    align-self: center;
    margin-block: -2px;
    color: var(--text-muted);
}
.sm-question {
    display: block;
    margin-top: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.55;
}
/* 格子：按钮比内容大一圈，悬停才看得出能点；负边距让字与表头对齐 */
.sm-cell {
    display: flex;
    width: calc(100% + 16px);
    min-height: 34px;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    margin: -6px -8px;
    padding: 6px 8px;
    border-radius: var(--radius-control);
    text-align: left;
}
.is-button {
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.is-button:hover {
    background: var(--bg-hover);
    box-shadow: inset 0 0 0 1px var(--divider);
}
.sm-belief {
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    line-height: 1.5;
}
.sm-sub {
    display: block;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}
.sm-others {
    color: var(--text-secondary);
    line-height: 1.55;
}
.sm-reader {
    color: var(--text-main);
}
.sm-reader[data-degree="unaware"] {
    color: var(--text-muted);
}
.sm-reader[data-degree="suspects"] {
    color: var(--status-warning);
}
.sm-plan {
    display: block;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
}
.sm-plan[data-tone="plan"] {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}
.sm-plan[data-tone="done"] {
    color: var(--status-success);
}
.sm-plan[data-tone="due"] {
    color: var(--status-warning);
}
.sm-plan[data-tone="none"] {
    color: var(--text-muted);
}

/* 窄的版式：同一张纸，一条一条用一道细线分开，里面不再套卡片 */
.sm-list {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding: 16px 16px 6px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    font-size: var(--text-sm);
}
.sm-list .sm-group {
    padding: 0 0 2px;
}
.sm-item {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 0;
    transition: background-color var(--motion-base) var(--ease-layout);
}
.sm-item + .sm-item {
    border-top: var(--border-w) solid var(--divider);
}
.sm-item .sm-question {
    margin-top: -6px;
}
.sm-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 24px;
}
.sm-mini {
    display: flex;
    min-width: 0;
    min-height: 44px;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin-inline: -8px;
    padding: 6px 8px;
    border-radius: var(--radius-control);
    text-align: left;
}
.sm-mini-name {
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.sm-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px;
    margin: 0;
}
.sm-facts dt {
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.sm-facts dd {
    margin: 2px 0 0;
    color: var(--text-secondary);
}
</style>
