<script setup lang="ts">
/**
 * “谁知道什么”矩阵的锚定浮层（docs/specs/plot/author-ui.md 输出 12–13）：
 * - `cell`：就地设置角色对某秘密的初始知情或在所选读取位置上新增知情变更；
 *   已有的一行只写改过的字段，“清除记录”去掉这一行（剧情里记成从这里起不再有，初始的从初值里拿掉）；若角色尚未启用 `nbook.plot.knowing` 模块或缺少显式行，保存时先补上空模块、再从所选位置记这一条（两条修订）；
 * - `plan`：为该秘密新建揭示讲述（细纲讲述）或挂接待定决策。
 */
import {computed, nextTick, shallowRef, useTemplateRef, watch} from "vue";

import type {ChapterItem, Decision, Entry, EntryOp, Mark, ReadPosition, StoryChangeDraft, TellingDraft} from "@notnotype/nb-canon/schema";
import {Button, Field, Input, Popover, Select} from "@notnotype/nb-ui/components";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorName} from "../../core/author/knowing";
import type {SecretRow} from "../../core/author/secrets";
import {COMPONENT_IDS, DEGREES, HOW, MARK_IDS} from "../../shared/declarations";
import type {Degree} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import {chapterLabel, degreeLabel} from "../labels";
import type {ChapterIndex} from "../labels";
import {usePlotText} from "../text";
import {cloneJson, writeFailureText} from "../write-queue";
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

const saving = shallowRef(false);
const error = shallowRef("");
const needsLazyEnable = shallowRef(false);
const isDerived = shallowRef(false);
/** 所选位置上写明的那一行（推出来的不算）；没有为 null。 */
const currentRow = shallowRef<Readonly<Record<string, unknown>> | null>(null);
/** 那一行写在初始知情里。 */
const inInitial = shallowRef(false);
/** 已有的那一行读到了：之前不能保存，否则会把改一行当成加一行。 */
const ready = shallowRef(false);

/* ---------- 知情格表单 ---------- */
const writeScope = shallowRef<"story" | "initial">("story");
const degree = shallowRef<Degree>("knows");
const belief = shallowRef("");
const how = shallowRef<string>(NONE);
const toldBy = shallowRef<string>(NONE);
const note = shallowRef("");

/* ---------- 揭示 / 决策表单 ---------- */
const planTab = shallowRef<"reveal" | "decision">("reveal");
const popoverBody = useTemplateRef<HTMLElement>("popoverBody");
const goPlanTab = (next: "reveal" | "decision"): void => {
    if (planTab.value === next) return;
    planTab.value = next;
    error.value = "";
    void nextTick(() => {
        popoverBody.value?.querySelector<HTMLElement>(next === "decision" ? "[data-knowing-back-reveal]" : "[data-knowing-enter-decision]")?.focus({preventScroll: true});
    });
};
const revealChapter = shallowRef("");
const revealMode = shallowRef<"hint" | "explicit">("hint");
const revealAnchor = shallowRef("");
const decisionText = shallowRef("");
const decisionDue = shallowRef(NONE);
const decisionCandidates = shallowRef("");

/** 一份“知情”列表里关于这个秘密的那一行。 */
const rowOf = (list: unknown, point: string): Record<string, unknown> | undefined =>
    (Array.isArray(list) ? (list as Record<string, unknown>[]).find((item) => item.id === point) : undefined);

const setSaving = (value: boolean): void => {
    saving.value = value;
    emit("saving", value);
};

const nameOf = (id: string): string => props.names[id]?.name ?? props.candidates.find((c) => c.id === id)?.name ?? id;
const readOnly = computed(() => props.blockedReason !== "");
const hasChapterPos = computed(() => props.position.kind === "chapter");

let inspectRun = 0;
/** 读这个人现在写明的那一行。`fill` 为真时用它填表；别处改过之后重新核对时只换基线，不动作者正在填的。 */
const inspect = async (fill: boolean): Promise<void> => {
    const target = props.target;
    if (target?.kind !== "cell") return;
    ready.value = false;
    const run = ++inspectRun;
    const [objRes, viewRes] = await Promise.all([
        props.client.canonRead("object", {ref: {kind: "entry", id: target.person}}),
        props.client.canonRead("entry", {id: target.person, position: props.position, mode: "actual"}),
    ]);
    if (run !== inspectRun) return;
    if (!objRes.ok || !viewRes.ok) {
        const failure = !objRes.ok ? objRes.failure : !viewRes.ok ? viewRes.failure : null;
        if (failure !== null) error.value = writeFailureText(failure, text);
        return;
    }
    const know = objRes.value.object === null ? undefined : (objRes.value.object as Entry).init.data.know;
    needsLazyEnable.value = know === undefined || know.enabled !== true;
    inInitial.value = rowOf(know?.fields?.["知情"], target.row.point) !== undefined;
    const found = rowOf(viewRes.value.view?.namespaces.know?.fields?.["知情"]?.value, target.row.point);
    currentRow.value = found ?? null;
    const degreeNow = target.row.people[target.person]?.degree;
    isDerived.value = found === undefined && degreeNow !== undefined && degreeNow !== "none" && degreeNow !== "unaware";
    if (fill && found !== undefined) {
        belief.value = typeof found["他以为的"] === "string" ? found["他以为的"] : "";
        how.value = (HOW as readonly unknown[]).includes(found["怎么知道"]) ? String(found["怎么知道"]) : NONE;
        const who = (found["谁告诉的"] as {ref?: unknown} | null | undefined)?.ref;
        toldBy.value = typeof who === "string" ? who : NONE;
        note.value = typeof found["备注"] === "string" ? found["备注"] : "";
    }
    ready.value = true;
};

const syncFromTarget = async (): Promise<void> => {
    error.value = "";
    needsLazyEnable.value = false;
    isDerived.value = false;
    currentRow.value = null;
    inInitial.value = false;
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
        await inspect(true);
    } else {
        planTab.value = "reveal";
        revealChapter.value = props.position.kind === "chapter" ? props.position.chapter : (props.chapters[0]?.id ?? "");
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

// 作者点了“看过了”：绑定的快照换成新的，已有的那一行也按新的来。
watch(() => props.snapshot, (next, prev) => {
    if (props.open && next !== null && prev !== null) void inspect(false);
});

const popoverLabel = computed(() => {
    const target = props.target;
    if (target === null) return "";
    if (target.kind === "cell") return text("secrets.editCellLabel", {person: nameOf(target.person), secret: nameOf(target.row.point)});
    return text("secrets.editPlanLabel", {secret: nameOf(target.row.point)});
});

const isSecretRow = computed(() => props.target?.row.secrecy === "secret" || props.target?.row.secrecy === "topSecret");
const degreeOptions = computed(() => DEGREES.map((value) => ({value, label: degreeLabel(value, isSecretRow.value, text)})));
const howOptions = computed(() => [
    {value: NONE, label: text("secrets.howNone")},
    {value: "witnessed", label: text("knowing.how.witnessed")},
    {value: "told", label: text("knowing.how.told")},
    {value: "read", label: text("knowing.how.read")},
    {value: "inferred", label: text("knowing.how.inferred")},
    {value: "other", label: text("knowing.how.other")},
]);
const toldByOptions = computed(() => [
    {value: NONE, label: text("secrets.toldByNone")},
    ...props.candidates.filter((c) => props.target?.kind !== "cell" || c.id !== props.target.person).map((c) => ({value: c.id, label: c.name})),
]);
const chapterOptions = computed(() =>
    props.chapters.map((ch) => ({value: ch.id, label: ch.title ? `${text("chapter.of", {index: ch.index})} · ${ch.title}` : text("chapter.of", {index: ch.index})})),
);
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
const revealModeOptions = computed(() => [
    {value: "hint", label: text("secrets.revealModeHint")},
    {value: "explicit", label: text("secrets.revealModeExplicit")},
]);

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

/** 一行里除了 id 的几个字段，按表单里的先后。 */
const ROW_FIELDS = ["程度", "他以为的", "怎么知道", "谁告诉的", "备注"] as const;
/** 按现在选的写入方式，有没有一条能清除的记录。 */
const canClear = computed(() => ready.value && currentRow.value !== null && (writeScope.value === "story" || inInitial.value));

const clearCell = async (): Promise<void> => {
    if (props.target?.kind !== "cell" || saving.value || readOnly.value || props.stale || !canClear.value) return;
    const {row, person} = props.target;
    const baseVersion = props.snapshot?.version ?? props.reads.version.value;
    setSaving(true);
    error.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `secret-know-clear-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                ...(baseVersion === null ? {} : {baseVersion}),
                title: text("secrets.knowingClearedTitle", {person: nameOf(person), secret: nameOf(row.point)}),
                intent: writeScope.value === "story" && props.position.kind === "chapter" ? "story" : "creative",
                position: props.position,
                ops: [{op: "listRemove", at: {entry: person, path: `know.知情[${row.point}]`}}],
            },
        });
        if (!res.ok) {
            error.value = writeFailureText(res.failure, text);
            return;
        }
        emit("update:open", false);
    } finally {
        setSaving(false);
    }
};

type Know = Entry["init"]["data"][string];
/** 能写的“知道什么”模块：没有就是空的，停用或去掉过的开回来，原有的行、声明与版式都留着。 */
const openKnow = (existing: Know | undefined, fields: Readonly<Record<string, unknown>> = {}): Know => {
    const {removed: _removed, ...rest} = existing ?? {type: COMPONENT_IDS.knowing, version: 1, enabled: true, fields: {}};
    return {...rest, enabled: true, fields: {知情: [], 听过的说法: null, ...rest.fields, ...fields}};
};

const saveCell = async (): Promise<void> => {
    if (props.target?.kind !== "cell" || saving.value || readOnly.value || props.stale || !ready.value) return;
    const {row, person} = props.target;
    const position = props.position;
    setSaving(true);
    error.value = "";
    try {
        const read = await props.client.canonRead("object", {ref: {kind: "entry", id: person}});
        if (!read.ok) {
            error.value = writeFailureText(read.failure, text);
            return;
        }
        if (read.value.object === null) {
            error.value = writeFailureText({code: "not-found"}, text);
            return;
        }
        const entry = cloneJson(read.value.object as Entry);
        const existingKnow = entry.init.data.know;
        const newRow = buildRow(row.point);
        const title = text("secrets.knowingUpdatedTitle", {person: nameOf(person), secret: nameOf(row.point)});
        const publishKnow = (know: Know, name: string) => props.reads.write("publish", {
            request: {
                requestId: `secret-know-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "creative",
                baseVersion: read.value.version,
                title: name,
                puts: [{ref: {kind: "entry", id: person}, after: {...entry, init: {...entry.init, data: {...entry.init.data, know}}}}],
            },
        });

        if (writeScope.value === "story" && position.kind === "chapter") {
            let baseVersion = read.value.version;
            let before = currentRow.value;
            // 模块还不能写时分两次写：这一条不能跟着模块写进初值，那样从一开始、前面的每一章都成了知道；内核也不收同一批里新加的模块上的剧情变化
            // （docs/specs/canon/revisions.md 输出 25 的 `created-in-batch`）。第二次没写成时留下的是空模块，再保存就只剩第二次。
            const prepare = existingKnow === undefined || existingKnow.removed === true || !existingKnow.enabled;
            if (prepare) {
                const prepared = await publishKnow(openKnow(existingKnow), text("secrets.knowingPreparedTitle", {person: nameOf(person)}));
                if (!prepared.ok) {
                    error.value = writeFailureText(prepared.failure, text);
                    return;
                }
                baseVersion = prepared.value.version;
                // 开回来的模块可能早有这个秘密的一行，那就是改它，不是再加一行。
                const now = await props.client.canonRead("entry", {id: person, position, mode: "actual"});
                if (!now.ok) {
                    failPrepared(baseVersion, now.failure);
                    return;
                }
                before = rowOf(now.value.view?.namespaces.know?.fields?.["知情"]?.value, row.point) ?? null;
            }
            const ops: EntryOp[] = [];
            if (before !== null) {
                // 只写改过的；选回空的写 null，不然旧的“他以为的”“谁告诉的”会留在新的程度后面。
                for (const field of ROW_FIELDS) {
                    if (JSON.stringify(before[field] ?? null) === JSON.stringify(newRow[field] ?? null)) continue;
                    ops.push({op: "set", at: {entry: person, path: `know.知情[${row.point}].${field}`}, value: newRow[field] ?? null});
                }
                if (ops.length === 0) {
                    emit("update:open", false);
                    return;
                }
            } else {
                ops.push({op: "listAdd", at: {entry: person, path: "know.知情"}, element: newRow});
            }
            const res = await props.reads.write("editEntries", {
                input: {requestId: `secret-know-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", baseVersion, title, intent: "story", position, ops},
            });
            if (!res.ok) {
                if (prepare) failPrepared(baseVersion, res.failure);
                else error.value = writeFailureText(res.failure, text);
                return;
            }
            emit("update:open", false);
            return;
        }
        const rows = Array.isArray(existingKnow?.fields["知情"]) ? [...(existingKnow.fields["知情"] as Record<string, unknown>[])] : [];
        const idx = rows.findIndex((item) => item.id === row.point);
        if (idx >= 0) rows[idx] = newRow;
        else rows.push(newRow);
        const res = await publishKnow(openKnow(existingKnow, {知情: rows}), title);
        if (!res.ok) {
            error.value = writeFailureText(res.failure, text);
            return;
        }
        emit("update:open", false);
    } finally {
        setSaving(false);
    }
};

/** 模块写好了、这一条没写成。世界停在我们刚写的那一版时换上新快照，作者能直接再点保存；别处也改过的照旧先请他看一遍。 */
const failPrepared = (version: number, failure: CanonFailure): void => {
    if (props.reads.version.value === version) emit("recheck");
    error.value = writeFailureText(failure, text);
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
            if (revealChapter.value === "") {
                error.value = text("secrets.revealChapterRequired");
                return;
            }
            const modeLabel = text(revealMode.value === "explicit" ? "secrets.revealModeExplicit" : "secrets.revealModeHint");
            const anchorText = revealAnchor.value.trim() || `${modeLabel}「${nameOf(row.point)}」`;
            const mark: Mark = {kind: MARK_IDS.reveal, version: 1, point: row.point, mode: revealMode.value};
            const telling: TellingDraft = {source: "outline", chapter: revealChapter.value, anchor: anchorText, marks: [mark]};
            const draft: StoryChangeDraft = {
                id: "tmp:reveal",
                text: anchorText,
                ...(props.line !== MAIN_LINE ? {line: props.line} : {}),
                told: [telling],
                involves: [row.point],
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
                error.value = writeFailureText(res.failure, text);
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
                error.value = writeFailureText(res.failure, text);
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
        <div v-if="props.target !== null" ref="popoverBody" class="flex flex-col gap-3 text-[length:var(--text-xs)]" data-knowing-popover>
            <p class="text-[length:var(--text-sm)] font-medium text-[var(--text-main)]">{{ popoverLabel }}</p>

            <div v-if="props.stale" role="status" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--status-warning)]" data-popover-stale>
                <span>{{ text("decisions.staleNotice") }}</span>
                <Button size="sm" variant="ghost" @click="emit('recheck')">{{ text("decisions.recheck") }}</Button>
            </div>

            <p v-if="readOnly" role="status" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]" data-popover-readonly>{{ props.blockedReason }}</p>

            <template v-if="props.target.kind === 'cell'">
                <p v-if="needsLazyEnable" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]" data-knowing-lazy-hint>{{ text("secrets.lazyEnableHint") }}</p>
                <p v-if="isDerived" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]" data-knowing-derived-hint>{{ text("secrets.derivedHint") }}</p>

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
                    <Button v-if="canClear" size="sm" variant="ghost" class="mr-auto text-[var(--status-danger)]" :disabled="readOnly || saving || props.stale" data-knowing-clear @click="clearCell">{{ text("secrets.clearKnowing") }}</Button>
                    <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                    <Button size="sm" :disabled="readOnly || saving || props.stale || !ready" data-knowing-save @click="saveCell">{{ text("decisions.save") }}</Button>
                </div>
            </template>

            <template v-else>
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
                    <div class="knowing-subhead" data-knowing-decision-head>
                        <button
                            type="button"
                            class="knowing-back nb-ui-focus-ring"
                            data-knowing-back-reveal
                            @click="goPlanTab('reveal')"
                        >
                            <span class="i-lucide-arrow-left size-3.5 shrink-0" aria-hidden="true" />
                            <span>{{ text("secrets.planTabReveal") }}</span>
                        </button>
                        <span class="text-[var(--text-muted)]" aria-hidden="true">/</span>
                        <span class="min-w-0 truncate font-[var(--weight-strong)] text-[var(--text-main)]">{{ text("secrets.planTabDecision") }}</span>
                    </div>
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
                            class="w-full rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--panel-surface)] px-2 py-1 text-[length:var(--text-xs)] text-[var(--text-main)] nb-ui-focus-ring"
                        />
                    </Field>
                </template>
                <p v-if="error !== ''" role="alert" class="text-[var(--status-danger)]">{{ error }}</p>
                <div class="flex items-center justify-end gap-1.5">
                    <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                    <Button size="sm" :disabled="readOnly || saving || props.stale" data-secret-plan-save @click="savePlan">{{ text("decisions.save") }}</Button>
                </div>
                <div v-if="planTab === 'reveal'" class="border-t border-[var(--divider)] pt-2.5">
                    <button
                        type="button"
                        class="knowing-drill nb-ui-focus-ring"
                        data-knowing-enter-decision
                        @click="goPlanTab('decision')"
                    >
                        <span class="i-lucide-circle-help size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        <span class="min-w-0 flex-1 truncate text-left">{{ text("secrets.planTabDecision") }}</span>
                        <span class="i-lucide-chevron-right size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    </button>
                </div>
            </template>
        </div>
    </Popover>
</template>

<style scoped>
.knowing-drill {
    display: flex;
    width: 100%;
    min-height: 30px;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.knowing-drill:hover,
.knowing-drill:focus-visible {
    border-color: var(--border-color);
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.knowing-subhead {
    display: flex;
    min-height: 26px;
    align-items: center;
    gap: 6px;
    padding-bottom: 6px;
    border-bottom: var(--border-w) solid var(--divider);
}
.knowing-back {
    display: inline-flex;
    min-height: 24px;
    flex: none;
    align-items: center;
    gap: 4px;
    margin-left: -4px;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.knowing-back:hover,
.knowing-back:focus-visible {
    background: var(--overlay-item-active);
    color: var(--text-main);
}
</style>
