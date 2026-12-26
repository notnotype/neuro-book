<script setup lang="ts">
/** 右栏的“这一拍”（同名 .md）：算出来在什么时候、谁说的、就地改，从这里去因果网、编排、正文、条目与伏笔。 */
import {computed} from "vue";

import {changeLine} from "@notnotype/nb-canon/schema";
import type {Statement} from "@notnotype/nb-time";
import {Button, DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {TimelineDesk} from "../../timeline/desk";
import {problemBeats, problemKey} from "../../timeline/read";
import {quoteOnly, sameStatement} from "../../timeline/when-edit";
import type {TimelineJumps} from "../../timeline/jumps";
import TimelineWhen from "./TimelineWhen.vue";

const props = defineProps<{desk: TimelineDesk; jumps: TimelineJumps}>();
const {desk} = props;
const t = desk.text;

const beat = computed(() => desk.beat.value);
const change = computed(() => desk.frame.value?.snapshot.changes.find((item) => item.id === beat.value?.id) ?? null);
const words = computed(() => desk.frame.value!.words);
const row = computed(() => beat.value?.row ?? null);
const statements = computed(() => (change.value?.when ?? []) as readonly Statement[]);
const own = computed(() => desk.problems.value.filter((item) => beat.value !== null && problemBeats(item).includes(beat.value.id)));
const writing = computed(() => (desk.writing.value?.beat === beat.value?.id ? desk.writing.value : null));

const when = computed(() => {
    const now = beat.value;
    if (now === null) return "";
    if (now.ghost) return t("time.beat.wiped", {line: desk.lineName(desk.line.value)});
    if ("reason" in now && now.reason === "idea") return t("time.loose.idea");
    if ("reason" in now && now.reason === "unplaced") return t("time.loose.unplaced");
    return words.value.bound(row.value?.start, desk.naming.value, now.id);
});
const until = computed(() => (row.value?.end === undefined ? null : t("time.beat.until", {time: words.value.bound(row.value.end, desk.naming.value)})));
const other = computed(() => {
    const now = beat.value;
    if (now === null || !("lo" in now) || !Number.isFinite(now.lo) || desk.frame.value?.snapshot.dayOne === undefined) return null;
    const second = words.value.range(now.lo, now.hi, desk.naming.value === "n" ? "date" : "n");
    return second === when.value ? null : second;
});
/** 最早、最晚各由哪几句定下。 */
const reasons = computed(() => {
    const start = row.value?.start;
    if (start?.state !== "ok") return [];
    const of = (kind: "earliest" | "latest") => {
        const {refs, total} = start.basis[kind];
        const beats = [...new Set(refs.map((ref) => ref.slice(0, ref.indexOf("|"))))].filter((id) => id !== beat.value?.id);
        return {kind, beats, more: Math.max(0, total - refs.length)};
    };
    return [of("earliest"), of("latest")].filter((item) => item.beats.length > 0);
});
const people = computed(() => [...new Set((change.value?.cast ?? []).flatMap((member) => member.who ?? []))].flatMap((id) => {
    const entry = desk.frame.value?.snapshot.entryById.get(id);
    return entry === undefined ? [] : [entry];
}));
const chapters = computed(() => (beat.value?.chapters ?? []).flatMap((id) => {
    const chapter = desk.frame.value?.snapshot.chapters.find((item) => item.id === id);
    return chapter === undefined ? [] : [chapter];
}));
const ages = computed(() => desk.state.people.flatMap((id) => {
    const answer = row.value?.ages?.[id];
    if (answer === undefined) return [];
    const unknown = answer.kind === "unknown" && answer.reason === undefined;
    return [{id, name: words.value.personName(id), text: words.value.age(answer), ambiguous: answer.kind === "ambiguous" || (answer.kind === "unknown" && answer.reason === "birth-ambiguous"), disagree: answer.kind === "years" && answer.disagree === true, unknown}];
}));
/** 写着这个人出生的那几拍。 */
const births = (who: string): readonly string[] => (desk.frame.value?.snapshot.changes ?? []).filter((item) => item.status !== "undone" && (item.when ?? []).some((statement) => statement.kind === "birth" && statement.who === who)).map((item) => item.id);
const birthItems = (who: string): DropdownMenuItemData[] => births(who).map((id) => ({id, label: words.value.beatName(id, 24)}));

const openWhen = (from: Statement | null, at = 0): void => {
    if (beat.value !== null) desk.writing.value = {beat: beat.value.id, from, at};
};
/**
 * 列出来的几句，正在改的那一句换成编辑框。编辑框的键固定，别处写入以后列表重排它也不重建，打过的字还在；它要改的那一句被别处
 * 改掉时仍留在原来的位置。
 */
const rows = computed(() => {
    const draft = writing.value;
    const from = draft?.from ?? null;
    const editing = from === null ? -1 : statements.value.findIndex((statement) => sameStatement(statement, from));
    const seen = new Map<string, number>();
    const listed = statements.value.map((statement, index) => {
        const text = JSON.stringify(statement);
        const nth = seen.get(text) ?? 0;
        seen.set(text, nth + 1);
        return {key: index === editing ? "writing" : `${text}#${String(nth)}`, statement, index, editing: index === editing, gone: false};
    });
    return from === null || editing >= 0 ? listed : listed.toSpliced(Math.min(draft?.at ?? 0, listed.length), 0, {key: "writing", statement: from, index: -1, editing: true, gone: true});
});
const items = (statement: Statement): DropdownMenuItemData[] => [
    {id: "change", label: t("time.beat.change"), iconClass: "i-lucide-pencil"},
    {id: "quote", label: t("time.beat.quoteOnly"), iconClass: "i-lucide-quote", disabled: quoteOnly(statement) === null, ...(statement.quote === undefined ? {title: t("time.beat.noQuote")} : {})},
    {id: "remove", label: t("time.beat.remove"), iconClass: "i-lucide-trash-2", tone: "danger"},
];
const act = (id: string, statement: Statement, index: number): void => {
    const now = beat.value;
    if (now === null) return;
    const quoted = quoteOnly(statement);
    if (id === "change") openWhen(statement, index);
    else if (id === "remove") void desk.editWhen(now.id, [{kind: "remove", from: statement}]);
    else if (quoted !== null) void desk.editWhen(now.id, [{kind: "replace", from: statement, to: quoted}]);
};
const forkItems = computed<DropdownMenuItemData[]>(() => [
    {id: "cut", label: t("time.beat.forkFrom"), iconClass: "i-lucide-git-branch-plus"},
    {id: "trigger", label: t("time.beat.rewindFrom"), iconClass: "i-lucide-rewind"},
]);
const onFork = (id: string): void => {
    const now = beat.value?.id ?? null;
    desk.fork.value = id === "cut" ? {kind: "create", cut: now, trigger: null} : {kind: "create", cut: null, trigger: now};
};
const locked = computed(() => desk.blocked.value !== null || beat.value?.ghost === true);
</script>

<template>
    <p v-if="beat === null" class="tlb-none" data-tl-beat-none>{{ t("time.beat.none") }}</p>
    <div v-else class="tlb" data-tl-beat-panel :data-tl-panel-beat="beat.id">
        <h3>{{ beat.text }}</h3>
        <p class="tlb-when" data-tl-when-result><strong>{{ when }}</strong><template v-if="other !== null">{{ other }}</template></p>
        <p v-if="beat.inherited && change !== null" class="tlb-line" data-tl-inherited>{{ t("time.beat.inherited", {line: desk.lineName(changeLine(change))}) }}</p>
        <p v-if="until !== null" class="tlb-line">{{ until }}</p>
        <p v-if="beat.together.length > 0" class="tlb-line">{{ t("time.beat.together", {beats: beat.together.map((id) => words.beatName(id, 12)).join("")}) }}</p>
        <p v-if="'between' in beat && beat.reason === 'none' && (beat.between[0] !== null || beat.between[1] !== null)" class="tlb-line">{{ beat.between[0] === null ? t("time.between.first", {after: words.beatName(beat.between[1]!.id, 12)}) : beat.between[1] === null ? t("time.between.last", {before: words.beatName(beat.between[0].id, 12)}) : t("time.between.both", {before: words.beatName(beat.between[0].id, 12), after: words.beatName(beat.between[1].id, 12)}) }}</p>
        <button v-for="item in own" :key="problemKey(item)" type="button" class="tlb-problem nb-ui-focus-ring-offset" @click="desk.showProblem(item)">
            <span class="i-lucide-triangle-alert" aria-hidden="true" />{{ t(`time.problemKind.${item.kind}`) }}
        </button>

        <ul v-if="ages.length > 0" class="tlb-ages">
            <li v-for="age in ages" :key="age.id" :data-tl-panel-age="age.id">
                <span>{{ age.name }}</span><b>{{ age.text }}</b>
                <DropdownMenu v-if="age.ambiguous" :items="birthItems(age.id)" align="end" @select="(id: string) => desk.select(id, {reveal: true})"><Button size="xs" variant="ghost">{{ t("time.beat.births", {count: births(age.id).length}) }}</Button></DropdownMenu>
                <span v-else-if="age.disagree" class="tlb-warn">{{ t("time.beat.agesDisagree") }}</span>
                <Button v-else-if="age.unknown && births(age.id).length === 0" size="xs" variant="ghost" @click="jumps.openEntry?.(age.id)">{{ t("time.beat.noBirth") }}</Button>
            </li>
        </ul>

        <section>
            <h4>{{ t("time.beat.said") }}</h4>
            <ul v-if="rows.length > 0" class="tlb-statements">
                <li v-for="{key, statement, index, editing, gone} in rows" :key="key" data-tl-statement>
                    <TimelineWhen v-if="editing" :desk="desk" :beat="beat.id" :from="statement" :gone="gone" @close="desk.writing.value = null" />
                    <template v-else>
                        <div>
                            <q v-if="statement.quote !== undefined">{{ statement.quote }}</q>
                            <span>{{ words.statement(statement) }}</span>
                            <small>{{ t(`time.basis.${statement.basis.kind}`) }}</small>
                        </div>
                        <DropdownMenu v-if="!locked" :items="items(statement)" align="end" @select="(id: string) => act(id, statement, index)">
                            <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-ellipsis" :title="t('time.beat.more')" :aria-label="t('time.beat.moreOf', {statement: words.statement(statement)})" data-tl-statement-menu />
                        </DropdownMenu>
                    </template>
                </li>
            </ul>
            <TimelineWhen v-if="writing !== null && writing.from === null" :desk="desk" :beat="beat.id" :from="null" @close="desk.writing.value = null" />
            <Button v-else-if="!beat.ghost" size="sm" icon-class="i-lucide-plus" :disabled="locked" :title="desk.blocked.value ?? undefined" data-tl-add-when @click="openWhen(null)">{{ statements.length === 0 ? t("time.beat.write") : t("time.beat.add") }}</Button>
        </section>

        <section v-if="reasons.length > 0">
            <h4>{{ t("time.beat.why") }}</h4>
            <p v-for="reason in reasons" :key="reason.kind" class="tlb-why">
                <span>{{ t(`time.beat.${reason.kind}`) }}</span>
                <button v-for="id in reason.beats" :key="id" type="button" class="nb-ui-focus-ring-offset" @click="desk.select(id, {reveal: true})">{{ words.beatName(id, 14) }}</button>
                <span v-if="reason.more > 0">{{ t("time.beat.moreReasons", {count: reason.more}) }}</span>
            </p>
        </section>

        <section>
            <h4>{{ t("time.beat.go") }}</h4>
            <div class="tlb-go">
                <Button size="sm" variant="ghost" icon-class="i-lucide-network" data-tl-go="net" @click="jumps.openCausalNet?.(beat.id)">{{ t("time.beat.causal") }}</Button>
                <Button v-if="chapters.length === 0" size="sm" variant="ghost" icon-class="i-lucide-columns-3" data-tl-go="arrange" @click="jumps.openArrange?.(null)">{{ t("time.beat.notTold") }}</Button>
                <template v-for="chapter in chapters" :key="chapter.id">
                    <Button size="sm" variant="ghost" icon-class="i-lucide-columns-3" data-tl-go="arrange" @click="jumps.openArrange?.(chapter.id)">{{ t("time.beat.arrange", {index: chapter.index}) }}</Button>
                    <Button size="sm" variant="ghost" icon-class="i-lucide-book-open-text" data-tl-go="chapter" @click="jumps.openChapter?.(chapter.id)">{{ t("time.beat.chapter", {index: chapter.index}) }}</Button>
                </template>
                <Button v-for="person in people" :key="person.id" size="sm" variant="ghost" icon-class="i-lucide-user-round" data-tl-go="entry" @click="jumps.openEntry?.(person.id)">{{ person.name }}</Button>
                <Button v-if="jumps.hasForeshadow?.(beat.id) === true" size="sm" variant="ghost" icon-class="i-lucide-bookmark" data-tl-go="ledger" @click="jumps.openLedger?.()">{{ t("time.beat.ledger") }}</Button>
                <DropdownMenu v-if="!locked" :items="forkItems" align="start" @select="onFork"><Button size="sm" variant="ghost" icon-class="i-lucide-git-branch" data-tl-beat-fork>{{ t("time.beat.fork") }}</Button></DropdownMenu>
            </div>
        </section>
    </div>
</template>

<style scoped>
.tlb-none {
    margin: 0;
    padding: 24px 16px;
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
}

.tlb {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
}

.tlb h3 {
    margin: 0;
    font: 600 var(--text-md) / 1.5 var(--font-ui);
    overflow-wrap: anywhere;
}

.tlb h4 {
    margin: 0 0 6px;
    color: var(--text-secondary);
    font: 500 var(--text-xs) / 18px var(--font-ui);
}

.tlb section {
    margin-top: 12px;
}

.tlb-when {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
}

.tlb-when strong {
    color: var(--text-main);
    font-weight: 500;
}

.tlb-line {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 20px;
}

.tlb-problem {
    display: flex;
    align-items: center;
    justify-self: start;
    gap: 6px;
    min-height: 28px;
    margin: 0;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    font: 400 var(--text-sm) / 20px var(--font-ui);
    cursor: pointer;
}

.tlb-problem > span,
.tlb-warn {
    flex: none;
}

.tlb-problem > span {
    width: 14px;
    height: 14px;
}

.tlb-warn {
    color: var(--status-warning);
}

.tlb-ages,
.tlb-statements {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    margin: 0 0 8px;
    padding: 0;
    list-style: none;
}

.tlb-ages li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.tlb-ages b {
    color: var(--text-main);
    font-weight: 500;
}

.tlb-statements li {
    display: flex;
    align-items: flex-start;
    gap: 4px;
}

.tlb-statements li > div {
    display: grid;
    flex: 1 1 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    min-width: 0;
    padding: 4px 0;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    overflow-wrap: anywhere;
}

.tlb-statements .tlw {
    flex: 1 1 0;
}

.tlb-statements q {
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    font-size: var(--text-md);
    quotes: "「" "」";
}

.tlb-statements small {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.tlb-why {
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 24px;
}

.tlb-why button {
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
}

.tlb-why button:hover {
    text-decoration: underline;
}

.tlb-go {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-inline: -8px;
}
</style>
