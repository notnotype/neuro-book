<script setup lang="ts">
/** 章节体检（同名 .md）：写完以后让模型对着剧情账查正文，按类列出发现与原文。 */
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {CheckFinding} from "../../../shared/checks";
import {CHECK_DIAGNOSTIC_IDS, DECISION_DIAGNOSTIC_IDS, FS_DIAGNOSTIC_IDS} from "../../../shared/declarations";
import {CHECK_GROUPS, checkGroupOf, pendingFindings} from "../../beats/chapter-loop";
import type {CheckPhase, CheckReport} from "../../beats/chapter-loop";
import {failureText} from "../../page-shell";
import {usePlotText} from "../../text";
import ChapterLoopRow from "./ChapterLoopRow.vue";

defineOptions({name: "ChapterCheck"});

const props = defineProps<{
    phase: CheckPhase;
    report: CheckReport | null;
    /** 最近一次没跑成；上一次的结果仍在。 */
    failure: CanonFailure | null;
    cancelling: boolean;
    open: boolean;
}>();
/** “取消”就出现在“体检本章”的位置：双击开始时第二下落在它上面，不能把刚开始的停掉。 */
const cancel = (event: MouseEvent): void => {
    if (event.detail < 2) emit("cancel");
};
const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "run"): void;
    (event: "cancel"): void;
    (event: "openModels"): void;
}>();

const text = usePlotText();

const live = computed(() => (props.report?.findings ?? []).filter((item) => item.handledBy === undefined));
const pending = computed(() => pendingFindings(props.report));
const handled = computed(() => (props.report?.findings.length ?? 0) - live.value.length);

const GROUP_KEY = {slip: "loop.check.slip", earlyReveal: "loop.check.earlyReveal", violated: "loop.check.violated", newFact: "loop.check.newFact", fork: "loop.check.fork", object: "loop.check.object"} as const;
const groups = computed(() => [
    ...CHECK_GROUPS.map((group) => ({key: group as string, title: text(GROUP_KEY[group]), items: pending.value.filter((item) => checkGroupOf(item.diagnostic) === group)})),
    // 将来新登记、这里还没归类的检查：照它自己的名字列，不吞掉。
    ...[...new Set(pending.value.filter((item) => checkGroupOf(item.diagnostic) === null).map((item) => item.label))].map((label) => ({key: label, title: label, items: pending.value.filter((item) => checkGroupOf(item.diagnostic) === null && item.label === label)})),
].filter((group) => group.items.length > 0));

/** 规则存成了给模型的问句（`core/checks/plan.ts`）：去掉末尾那一问，留下作者写的那一句。 */
const ruleText = (rule: string): string => rule.replace(/。(?:正文|整章末尾)有没有[^？]*？$/u, "");

function describe(item: CheckFinding): string {
    const names = item.objects.filter((object) => object.kind === "entry").map((object) => object.name);
    const value = (key: string): string => String(item.params[key] ?? "");
    switch (item.diagnostic) {
        case CHECK_DIAGNOSTIC_IDS.possibleSlip:
            return value("people") === "" ? names[0] ?? "" : text("loop.check.slipBy", {people: value("people"), point: names[0] ?? ""});
        case CHECK_DIAGNOSTIC_IDS.earlyReveal:
            return text("loop.check.guessed", {point: names[0] ?? "", guess: value("guess")});
        case CHECK_DIAGNOSTIC_IDS.instructionViolated:
        case DECISION_DIAGNOSTIC_IDS.constraintViolated:
        case DECISION_DIAGNOSTIC_IDS.decidedInText:
            return ruleText(value("rule"));
        case FS_DIAGNOSTIC_IDS.objectTouchedInText:
            return text("loop.check.moved", {names: names.join(text("fmt.list")), before: value("before"), after: value("after")});
        case CHECK_DIAGNOSTIC_IDS.forkSuspected:
            return "";
        default:
            return value("text");
    }
}

/** 没查全的地方与引文问题：不是正文的错，放在最后。 */
const hints = computed(() => live.value.filter((item) => item.level === "hint").map((item) => {
    const names = item.objects.map((object) => object.name).join(text("fmt.list"));
    const count = (key: string): number => Number(item.params[key] ?? 0);
    switch (item.diagnostic) {
        case CHECK_DIAGNOSTIC_IDS.unasked: {
            const total = count("unasked") + count("unlisted") + count("uncast");
            return total > 0 ? text("loop.check.unasked", {count: total}) : text("loop.check.incomplete");
        }
        case CHECK_DIAGNOSTIC_IDS.badQuote:
            return text("loop.check.badQuote", {count: count("count")});
        case CHECK_DIAGNOSTIC_IDS.noSuspense:
            return text("loop.check.noSuspense", {names});
        case CHECK_DIAGNOSTIC_IDS.noReaderQuestion:
            return text("loop.check.noReaderQuestion", {names});
        default:
            return [item.label, names].filter(Boolean).join(text("fmt.dot"));
    }
}));

const FAILURES: Readonly<Record<string, "loop.check.noModel" | "loop.check.empty" | "loop.check.failed">> = {"plot-check-unavailable": "loop.check.noModel", "chapter-empty": "loop.check.empty", "plot-check-failed": "loop.check.failed"};
const failed = computed(() => {
    if (props.failure === null || props.phase === "running") return null;
    const key = FAILURES[props.failure.code];
    return key === undefined ? failureText(props.failure, text) : text(key);
});
const noModel = computed(() => props.failure?.code === "plot-check-unavailable");

const settled = computed(() => {
    switch (props.phase) {
        case "stale": return {text: text("loop.check.stale"), tone: "warning" as const};
        case "none": return {text: text("loop.check.none"), tone: "muted" as const};
        case "valid": {
            if (pending.value.length > 0) return {text: text("loop.check.pending", {count: pending.value.length}), tone: "warning" as const};
            return hints.value.length > 0 ? {text: text("loop.check.passedPartly"), tone: "muted" as const} : {text: text("loop.check.passed"), tone: "success" as const};
        }
        default: return {text: text("page.loading"), tone: "muted" as const};
    }
});
const status = computed(() => {
    if (props.phase === "running") return {text: text(props.cancelling ? "loop.check.cancelling" : "loop.check.running"), tone: "info" as const};
    return failed.value === null ? settled.value : {text: failed.value, tone: "warning" as const};
});
const expandable = computed(() => props.report !== null && props.phase === "valid");

const number = (value: number): string => value.toLocaleString();
const usage = computed(() => {
    const used = props.report?.usage;
    if (used === undefined) return "";
    const parts = [text("loop.check.calls", {count: used.calls}), text("loop.check.tokens", {input: number(used.total.input + used.total.cacheRead + used.total.cacheWrite), output: number(used.total.output)})];
    if (used.total.cost !== null) parts.push(`$${used.total.cost.toFixed(used.total.cost < 0.01 ? 4 : 2)}`);
    return parts.join(text("fmt.dot"));
});
</script>

<template>
    <ChapterLoopRow
        :label="text('loop.check.title')"
        :status="status.text"
        :tone="status.tone"
        :busy="props.phase === 'running'"
        :open="props.open"
        :expandable="expandable"
        data-chapter-check
        :data-check-phase="props.phase"
        :data-check-failure="failed === null ? undefined : props.failure?.code"
        @update:open="emit('update:open', $event)"
    >
        <template #action>
            <Button v-if="props.phase === 'running'" size="xs" variant="ghost" :disabled="props.cancelling" data-check-cancel @click="cancel">{{ text("loop.check.cancel") }}</Button>
            <template v-else>
                <Button v-if="failed !== null && noModel" size="xs" variant="ghost" data-check-open-models @click="emit('openModels')">{{ text("loop.check.openModels") }}</Button>
                <Button size="xs" variant="accent" :disabled="props.phase === 'loading' || props.phase === 'unread'" data-check-run @click="emit('run')">{{ text(props.phase === "none" || props.phase === "loading" || props.phase === "unread" ? "loop.check.run" : "loop.check.rerun") }}</Button>
            </template>
        </template>

        <section v-for="group in groups" :key="group.key" class="cc-group" :data-check-group="group.key">
            <h4 class="cc-title">{{ group.title }}<span class="cc-count">{{ group.items.length }}</span></h4>
            <ul class="cc-items">
                <li v-for="(item, index) in group.items" :key="index" data-check-finding>
                    <p v-if="describe(item) !== ''" class="cc-what">{{ describe(item) }}</p>
                    <blockquote v-for="quote in item.quotes" :key="quote" class="cc-quote" data-check-quote>{{ quote }}</blockquote>
                </li>
            </ul>
        </section>
        <ul v-if="hints.length > 0" class="cc-hints">
            <li v-for="hint in hints" :key="hint" data-check-hint>{{ hint }}</li>
        </ul>
        <p class="cc-foot"><span v-if="handled > 0" data-check-handled>{{ text("loop.check.handled", {count: handled}) }}</span><span data-check-usage>{{ usage }}</span></p>
    </ChapterLoopRow>
</template>

<style scoped>
.cc-group {
    margin-bottom: 16px;
}
.cc-title {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0 0 5px;
    color: color-mix(in srgb, var(--status-warning) 72%, var(--text-main));
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}
.cc-count {
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
}
.cc-items,
.cc-hints {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}
.cc-items {
    gap: 8px;
}
.cc-what,
.cc-quote {
    margin: 0;
    overflow-wrap: anywhere;
    line-height: 1.6;
    user-select: text;
}
.cc-what {
    color: var(--text-main);
    font-size: var(--text-sm);
}
/* 引文换字面，不缩进、不画边。 */
.cc-quote {
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    font-style: normal;
}
.cc-hints {
    gap: 3px;
    margin-bottom: 10px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.6;
}
.cc-foot {
    display: flex;
    flex-wrap: wrap;
    column-gap: 12px;
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.6;
}
</style>
