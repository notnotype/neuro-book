<script setup lang="ts">
/**
 * “谁知道什么”矩阵的锚定浮层（docs/specs/plot/author-ui.md 输出 12–13）：
 * - `cell`：就地设置角色对某秘密的初始知情或按所选章新增知情变更；
 *   若角色尚未启用 `nbook.plot.knowing` 模块或缺少显式行，保存时原子补建模块/行（经 `publish` 同修订落盘）；
 * - `plan`：为该秘密新建揭示计划（已排章 `outline` / 未排章 `ui`）或挂接待定决策。
 */
import {computed, shallowRef, watch} from "vue";

import type {ChapterItem, Decision, Entry, Mark, Placement, ReadPosition, StoryChangeDraft, TellingDraft, WriteRequest} from "@notnotype/nb-canon/schema";
import {Button, Field, Input, Popover, SegmentedControl, Select} from "@notnotype/nb-ui/components";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorName} from "../../core/author/knowing";
import type {SecretRow} from "../../core/author/secrets";
import {COMPONENT_IDS, DEGREES, HOW, MARK_IDS} from "../../shared/declarations";
import type {Degree, How} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import {chapterLabel, degreeLabel} from "../labels";
import type {ChapterIndex} from "../labels";
import {usePlotText} from "../text";
import {cloneJson, formatCanonFailure} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";

export type KnowingPopoverTarget =
    | {readonly kind: "cell"; readonly row: SecretRow; readonly person: string}
    | {readonly kind: "plan"; readonly row: SecretRow};

const props = defineProps<{
    open: boolean;
    anchor: HTMLElement | null;
    target: KnowingPopoverTarget | null;
    snapshot: PopoverSnapshot | null;
    stale: boolean;
    blockedReason: string;
    position: ReadPosition;
    line: string;
    chapters: readonly ChapterItem[];
    chapterIndex: ChapterIndex;
    candidates: readonly {readonly id: string; readonly name: string}[];
    names: Readonly<Record<string, AuthorName>>;
    reads: CanonReads;
    client: PlotAuthorClient;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "saving", value: boolean): void;
    (event: "recheck"): void;
}>();

const text = usePlotText();
const NONE = "__none__";
const UNSCHEDULED = "__unscheduled__";

const saving = shallowRef(false);
const error = shallowRef("");
const needsLazyEnable = shallowRef(false);
const isDerived = shallowRef(false);

/* ---------- 知情格表单 ---------- */
const writeScope = shallowRef<"story" | "initial">("story");
const degree = shallowRef<Degree>("knows");
const belief = shallowRef("");
const how = shallowRef<string>(NONE);
const toldBy = shallowRef<string>(NONE);
const note = shallowRef("");

/* ---------- 揭示 / 决策表单 ---------- */
const planTab = shallowRef<"reveal" | "decision">("reveal");
const revealChapter = shallowRef(UNSCHEDULED);
const revealMode = shallowRef<"hint" | "explicit">("hint");
const revealAnchor = shallowRef("");
const decisionText = shallowRef("");
const decisionDue = shallowRef(NONE);
const decisionCandidates = shallowRef("");

const setSaving = (value: boolean): void => {
    saving.value = value;
    emit("saving", value);
};

const nameOf = (id: string): string => props.names[id]?.name ?? props.candidates.find((c) => c.id === id)?.name ?? id;
const readOnly = computed(() => props.blockedReason !== "");
const hasChapterPos = computed(() => props.position.kind === "chapter");

let inspectRun = 0;
const syncFromTarget = async (): Promise<void> => {
    error.value = "";
    needsLazyEnable.value = false;
    isDerived.value = false;
    const target = props.target;
    if (target === null) return;
    if (target.kind === "cell") {
        writeScope.value = props.position.kind === "chapter" ? "story" : "initial";
        const current = target.row.people[target.person];
        const rawDegree = current?.degree;
        degree.value = rawDegree === "knows" || rawDegree === "misbelieves" || rawDegree === "suspects" || rawDegree === "unaware" || rawDegree === "forgot" ? rawDegree : "knows";
        belief.value = current?.belief ?? "";
        how.value = NONE;
        toldBy.value = NONE;
        note.value = "";
        const run = ++inspectRun;
        const [objRes, viewRes] = await Promise.all([
            props.client.canonRead("object", {ref: {kind: "entry", id: target.person}}),
            props.client.canonRead("entry", {id: target.person, position: props.position, mode: "actual"}),
        ]);
        if (run !== inspectRun) return;
        if (objRes.ok && objRes.value.object !== null) {
            const entry = objRes.value.object as Entry;
            const know = entry.init.data.know;
            needsLazyEnable.value = know === undefined || know.enabled !== true;
        }
        if (viewRes.ok && viewRes.value.view !== null) {
            const rows = viewRes.value.view.namespaces.know?.fields?.["知情"]?.value;
            const found = Array.isArray(rows)
                ? (rows as readonly Record<string, unknown>[]).find((item) => item.id === target.row.point)
                : undefined;
            if (found !== undefined) {
                if (typeof found["他以为的"] === "string") belief.value = found["他以为的"];
                if (typeof found["怎么知道"] === "string" && (HOW as readonly string[]).includes(found["怎么知道"])) how.value = found["怎么知道"];
                const who = (found["谁告诉的"] as {ref?: unknown} | null | undefined)?.ref;
                if (typeof who === "string") toldBy.value = who;
                if (typeof found["备注"] === "string") note.value = found["备注"];
            } else if (current !== undefined && current.degree !== "none" && current.degree !== "unaware") {
                isDerived.value = true;
            }
        }
    } else {
        planTab.value = "reveal";
        revealChapter.value = props.position.kind === "chapter" ? props.position.chapter : (props.chapters[0]?.id ?? UNSCHEDULED);
        revealMode.value = "hint";
        revealAnchor.value = "";
        decisionText.value = "";
        decisionDue.value = NONE;
        decisionCandidates.value = "";
    }
};

watch(
    () => {
        if (!props.open || props.target === null) return null;
        return `${props.target.kind}:${props.target.row.point}:${props.target.kind === "cell" ? props.target.person : ""}`;
    },
    (key, prev) => {
        if (key !== null && key !== prev) void syncFromTarget();
    },
    {immediate: true},
);

const popoverLabel = computed(() => {
    const target = props.target;
    if (target === null) return "";
    if (target.kind === "cell") return text("secrets.editCellLabel", {person: nameOf(target.person), secret: nameOf(target.row.point)});
    return text("secrets.editPlanLabel", {secret: nameOf(target.row.point)});
});

const isSecretRow = computed(() => props.target?.row.secrecy === "secret" || props.target?.row.secrecy === "topSecret");
const degreeOptions = computed(() => DEGREES.map((value) => ({value, label: degreeLabel(value, isSecretRow.value, text)})));
const HOW_LABELS: Readonly<Record<How, string>> = {
    witnessed: "knowing.how.witnessed",
    told: "knowing.how.other",
    read: "knowing.how.read",
    inferred: "knowing.how.inferred",
    other: "knowing.how.other",
};
const howOptions = computed(() => [
    {value: NONE, label: text("secrets.howNone")},
    {value: "witnessed", label: text("knowing.how.witnessed")},
    {value: "told", label: text("secrets.toldByLabel")},
    {value: "read", label: text("knowing.how.read")},
    {value: "inferred", label: text("knowing.how.inferred")},
    {value: "other", label: text("knowing.how.other")},
]);
const toldByOptions = computed(() => [
    {value: NONE, label: text("secrets.toldByNone")},
    ...props.candidates.filter((c) => props.target?.kind !== "cell" || c.id !== props.target.person).map((c) => ({value: c.id, label: c.name})),
]);
const chapterOptions = computed(() => [
    {value: UNSCHEDULED, label: text("ledger.unscheduledOption")},
    ...props.chapters.map((ch) => ({value: ch.id, label: ch.title ? `${text("chapter.of", {index: ch.index})} · ${ch.title}` : text("chapter.of", {index: ch.index})})),
]);
const dueOptions = computed(() => [
    {value: NONE, label: text("secrets.decisionDueNone")},
    ...props.chapters.map((ch) => ({value: ch.id, label: ch.title ? `${text("chapter.of", {index: ch.index})} · ${ch.title}` : text("chapter.of", {index: ch.index})})),
]);
const scopeOptions = computed(() => {
    const chLabel = props.position.kind === "chapter" ? chapterLabel(props.position.chapter, props.chapterIndex, text) : "";
    return [
        {value: "story", label: text("secrets.scopeStory", {chapter: chLabel})},
        {value: "initial", label: text("secrets.scopeInitial")},
    ];
});
const planTabOptions = computed(() => [
    {value: "reveal", label: text("secrets.planTabReveal")},
    {value: "decision", label: text("secrets.planTabDecision")},
]);
const revealModeOptions = computed(() => [
    {value: "hint", label: text("secrets.revealModeHint")},
    {value: "explicit", label: text("secrets.revealModeExplicit")},
]);

// keep unused lookup out
void HOW_LABELS;

const buildRow = (pointId: string): Record<string, unknown> => {
    const row: Record<string, unknown> = {id: pointId, 程度: degree.value};
    const trimmedBelief = belief.value.trim();
    if (degree.value === "misbelieves" && trimmedBelief !== "") row["他以为的"] = trimmedBelief;
    if (how.value !== NONE) row["怎么知道"] = how.value;
    if (how.value === "told" && toldBy.value !== NONE) row["谁告诉的"] = {ref: toldBy.value};
    const trimmedNote = note.value.trim();
    if (trimmedNote !== "") row["备注"] = trimmedNote;
    return row;
};

const saveCell = async (): Promise<void> => {
    if (props.target?.kind !== "cell" || saving.value || readOnly.value || props.stale) return;
    const {row, person} = props.target;
    setSaving(true);
    error.value = "";
    try {
        const read = await props.client.canonRead("object", {ref: {kind: "entry", id: person}});
        if (!read.ok) {
            error.value = formatCanonFailure(read.failure);
            return;
        }
        if (read.value.object === null) {
            error.value = "not-found";
            return;
        }
        const entry = cloneJson(read.value.object as Entry);
        const existingKnow = entry.init.data.know;
        const prevRows = Array.isArray(existingKnow?.fields?.["知情"])
            ? [...(existingKnow.fields["知情"] as Record<string, unknown>[])]
            : [];
        const newRow = buildRow(row.point);
        const puts: WriteRequest["puts"] = [];
        const baseVersion = read.value.version;
        const asStory = writeScope.value === "story" && props.position.kind === "chapter";

        if (asStory && props.position.kind === "chapter") {
            // 若角色尚未启用 know 模块，在同一修订里原子启用。
            if (existingKnow === undefined || existingKnow.enabled !== true) {
                entry.init = {
                    ...entry.init,
                    data: {
                        ...entry.init.data,
                        know: {type: COMPONENT_IDS.knowing, version: 1, enabled: true, fields: {知情: prevRows, 听过的说法: existingKnow?.fields?.["听过的说法"] ?? null}},
                    },
                };
                puts.push({ref: {kind: "entry", id: person}, after: entry});
            }
            const change: StoryChangeDraft = {
                id: "tmp:know",
                kind: "written",
                text: `${nameOf(person)}${degreeLabel(degree.value, isSecretRow.value, text)}「${nameOf(row.point)}」`,
                at: {kind: "chapter", chapter: props.position.chapter, key: Date.now() % 1_000_000, ...(props.line !== MAIN_LINE ? {line: props.line} : {})},
                told: [],
                involves: [person, row.point],
                cast: [{who: person, role: "present"}],
                lines: [],
                links: [],
                patches: [{op: "listAdd", at: {entry: person, path: "know.知情"}, value: newRow}],
                status: "active",
                by: {kind: "author"},
            };
            puts.push({ref: {kind: "change", id: "tmp:know"}, after: change});
        } else {
            const idx = prevRows.findIndex((item) => item.id === row.point);
            if (idx >= 0) prevRows[idx] = newRow;
            else prevRows.push(newRow);
            entry.init = {
                ...entry.init,
                data: {
                    ...entry.init.data,
                    know: {
                        type: COMPONENT_IDS.knowing,
                        version: 1,
                        enabled: true,
                        fields: {知情: prevRows, 听过的说法: existingKnow?.fields?.["听过的说法"] ?? null},
                    },
                },
            };
            puts.push({ref: {kind: "entry", id: person}, after: entry});
        }

        const res = await props.reads.write("publish", {
            request: {
                requestId: `secret-know-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: asStory ? "edit" : "creative",
                baseVersion,
                title: text("secrets.knowingUpdatedTitle", {person: nameOf(person), secret: nameOf(row.point)}),
                puts,
            },
        });
        if (!res.ok) {
            error.value = formatCanonFailure(res.failure);
            return;
        }
        emit("update:open", false);
    } finally {
        setSaving(false);
    }
};

const savePlan = async (): Promise<void> => {
    if (props.target?.kind !== "plan" || saving.value || readOnly.value || props.stale) return;
    const row = props.target.row;
    const baseVersion = props.snapshot?.version ?? props.reads.version.value;
    if (baseVersion === null) return;
    setSaving(true);
    error.value = "";
    try {
        if (planTab.value === "reveal") {
            const isUnscheduled = revealChapter.value === UNSCHEDULED;
            const modeLabel = text(revealMode.value === "explicit" ? "secrets.revealModeExplicit" : "secrets.revealModeHint");
            const anchorText = revealAnchor.value.trim() || `${modeLabel}「${nameOf(row.point)}」`;
            const mark: Mark = {kind: MARK_IDS.reveal, version: 1, point: row.point, mode: revealMode.value};
            const at: Placement = isUnscheduled
                ? {kind: "unscheduled"}
                : {kind: "chapter", chapter: revealChapter.value, key: Date.now() % 1_000_000, ...(props.line !== MAIN_LINE ? {line: props.line} : {})};
            const telling: TellingDraft = isUnscheduled
                ? {source: "ui", anchor: anchorText, marks: [mark]}
                : {source: "outline", chapter: revealChapter.value, anchor: anchorText, marks: [mark]};
            const draft: StoryChangeDraft = {
                id: "tmp:reveal",
                kind: "plan",
                text: anchorText,
                at,
                told: [telling],
                involves: [row.point],
                lines: [],
                links: [],
                patches: [],
                status: "active",
                by: {kind: "author"},
            };
            const res = await props.reads.write("publish", {
                request: {
                    requestId: `secret-rev-${crypto.randomUUID()}`,
                    by: {kind: "author"},
                    what: "creative",
                    baseVersion,
                    title: text("secrets.revealCreatedTitle", {secret: nameOf(row.point)}),
                    puts: [{ref: {kind: "change", id: "tmp:reveal"}, after: draft}],
                },
            });
            if (!res.ok) {
                error.value = formatCanonFailure(res.failure);
                return;
            }
            emit("update:open", false);
        } else {
            const q = decisionText.value.trim();
            if (q === "") {
                error.value = text("decisions.textRequired");
                return;
            }
            const cands = decisionCandidates.value.split("\n").map((s) => s.trim()).filter(Boolean);
            const decision: Decision = {
                id: "tmp:dec",
                text: q,
                status: "pending",
                about: [{kind: "entry", id: row.point}],
                ...(decisionDue.value === NONE ? {} : {due: decisionDue.value}),
                ...(cands.length === 0 ? {} : {candidates: cands}),
                hints: [],
            };
            const res = await props.reads.write("publish", {
                request: {
                    requestId: `secret-dec-${crypto.randomUUID()}`,
                    by: {kind: "author"},
                    what: "creative",
                    baseVersion,
                    title: text("secrets.decisionCreatedTitle", {secret: nameOf(row.point)}),
                    puts: [{ref: {kind: "decision", id: "tmp:dec"}, after: decision}],
                },
            });
            if (!res.ok) {
                error.value = formatCanonFailure(res.failure);
                return;
            }
            emit("update:open", false);
        }
    } finally {
        setSaving(false);
    }
};
</script>

<template>
    <Popover
        :open="props.open && props.target !== null"
        :anchor="props.anchor"
        side="bottom"
        align="start"
        :label="popoverLabel"
        content-class="w-80 select-text"
        @update:open="(v: boolean) => { if (!saving) emit('update:open', v); }"
    >
        <div v-if="props.target !== null" class="flex flex-col gap-3 text-[length:var(--text-xs)]" data-knowing-popover>
            <p class="text-[length:var(--text-sm)] font-medium text-[var(--text-main)]">{{ popoverLabel }}</p>

            <div v-if="props.stale" role="status" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--surface-secondary)] px-2 py-1.5 text-[var(--status-warning)]" data-popover-stale>
                <span>{{ text("decisions.staleNotice") }}</span>
                <Button size="sm" variant="ghost" @click="emit('recheck')">{{ text("decisions.recheck") }}</Button>
            </div>

            <p v-if="readOnly" role="status" class="rounded-[var(--radius-control)] bg-[var(--surface-secondary)] px-2 py-1.5 text-[var(--text-secondary)]" data-popover-readonly>{{ props.blockedReason }}</p>

            <template v-if="props.target.kind === 'cell'">
                <p v-if="needsLazyEnable" class="rounded-[var(--radius-control)] bg-[var(--surface-secondary)] px-2 py-1.5 text-[var(--text-secondary)]" data-knowing-lazy-hint>{{ text("secrets.lazyEnableHint") }}</p>
                <p v-if="isDerived" class="rounded-[var(--radius-control)] bg-[var(--surface-secondary)] px-2 py-1.5 text-[var(--text-secondary)]" data-knowing-derived-hint>{{ text("secrets.derivedHint") }}</p>

                <Field v-if="hasChapterPos" :label="text('secrets.scopeLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="scopeOptions" :model-value="writeScope" data-knowing-scope @update:model-value="(v: string) => (writeScope = v as 'story' | 'initial')" />
                </Field>
                <Field :label="text('secrets.degreeLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="degreeOptions" :model-value="degree" data-knowing-degree @update:model-value="(v: string) => (degree = v as Degree)" />
                </Field>
                <Field v-if="degree === 'misbelieves'" :label="text('secrets.beliefLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('secrets.beliefPlaceholder')" :model-value="belief" data-knowing-belief @update:model-value="(v: string) => (belief = v)" />
                </Field>
                <Field :label="text('secrets.howLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="howOptions" :model-value="how" @update:model-value="(v: string) => (how = v)" />
                </Field>
                <Field v-if="how === 'told'" :label="text('secrets.toldByLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="toldByOptions" :model-value="toldBy" @update:model-value="(v: string) => (toldBy = v)" />
                </Field>
                <Field :label="text('secrets.noteLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('secrets.notePlaceholder')" :model-value="note" @update:model-value="(v: string) => (note = v)" />
                </Field>
                <p v-if="error !== ''" role="alert" class="text-[var(--status-danger)]">{{ error }}</p>
                <div class="flex items-center justify-end gap-1.5">
                    <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                    <Button size="sm" :disabled="readOnly || saving || props.stale" data-knowing-save @click="saveCell">{{ text("decisions.save") }}</Button>
                </div>
            </template>

            <template v-else>
                <SegmentedControl size="sm" :options="planTabOptions" :model-value="planTab" @update:model-value="(v) => (planTab = v as 'reveal' | 'decision')" />
                <template v-if="planTab === 'reveal'">
                    <Field :label="text('secrets.revealChapterLabel')">
                        <Select size="sm" :disabled="readOnly || saving" :options="chapterOptions" :model-value="revealChapter" data-reveal-chapter @update:model-value="(v: string) => (revealChapter = v)" />
                    </Field>
                    <Field :label="text('secrets.revealModeLabel')">
                        <Select size="sm" :disabled="readOnly || saving" :options="revealModeOptions" :model-value="revealMode" data-reveal-mode @update:model-value="(v: string) => (revealMode = v as 'hint' | 'explicit')" />
                    </Field>
                    <Field :label="text('secrets.revealAnchorLabel')">
                        <Input size="sm" :disabled="readOnly || saving" :placeholder="text('secrets.revealAnchorPlaceholder')" :model-value="revealAnchor" @update:model-value="(v: string) => (revealAnchor = v)" />
                    </Field>
                </template>
                <template v-else>
                    <Field :label="text('secrets.decisionTextLabel')">
                        <Input size="sm" :disabled="readOnly || saving" :placeholder="text('secrets.decisionTextPlaceholder')" :model-value="decisionText" data-secret-decision-text @update:model-value="(v: string) => (decisionText = v)" />
                    </Field>
                    <Field :label="text('secrets.decisionDueLabel')">
                        <Select size="sm" :disabled="readOnly || saving" :options="dueOptions" :model-value="decisionDue" @update:model-value="(v: string) => (decisionDue = v)" />
                    </Field>
                    <Field :label="text('secrets.decisionCandidatesLabel')">
                        <textarea
                            v-model="decisionCandidates"
                            rows="2"
                            :disabled="readOnly || saving"
                            class="w-full rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--panel-surface)] px-2 py-1 text-[length:var(--text-xs)] text-[var(--text-main)] nb-ui-focus-ring"
                        />
                    </Field>
                </template>
                <p v-if="error !== ''" role="alert" class="text-[var(--status-danger)]">{{ error }}</p>
                <div class="flex items-center justify-end gap-1.5">
                    <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                    <Button size="sm" :disabled="readOnly || saving || props.stale" data-secret-plan-save @click="savePlan">{{ text("decisions.save") }}</Button>
                </div>
            </template>
        </div>
    </Popover>
</template>
