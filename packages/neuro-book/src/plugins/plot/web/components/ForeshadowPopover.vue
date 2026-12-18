<script setup lang="ts">
/**
 * 伏笔账本锚定编辑浮层（docs/specs/plot/author-ui.md 输出 10–11；foreshadowing.md 输出 9）：
 * - `entry`：就地编辑伏笔属性（种类、重要程度、意图、参考间隔、答案知识点、敏感 `物件`、一般关联 `相关`）；
 * - `add-node`：把节点挂在已有拍的一条故事讲述上（或同批补一条细纲讲述），或选章新建一拍带细纲讲述；
 * - `edit-node`：按 `{ownerKind, ownerId, tellingId, markIndex}` 精准编辑/删除直接节点；派生节点（`reveal`）提示并跳源。
 *
 * 所有写入均经 `CanonReads.write`（窗口 `world.write` 协调层）提交；编辑/删除节点前重读最新对象并核对基线。
 */
import {computed, shallowRef, watch} from "vue";

import type {ChapterItem, EntryOp, Mark, ReadPosition, StoryChange, StoryChangeDraft, Telling, TellingDraft} from "@notnotype/nb-canon/schema";
import {Badge, Button, Field, Input, Popover, Select} from "@notnotype/nb-ui/components";

import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import type {ForeshadowRelated, Role} from "../../core/foreshadowing";
import type {AuthorName} from "../../core/author/knowing";
import {MARK_IDS} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import {usePlotText} from "../text";
import {cloneJson, formatCanonFailure, rebuildAndPublish} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";

export type ForeshadowPopoverTarget =
    | {readonly kind: "entry"; readonly row: AuthorLedgerRow}
    | {readonly kind: "add-node"; readonly row: AuthorLedgerRow}
    | {readonly kind: "edit-node"; readonly row: AuthorLedgerRow; readonly node: AuthorLedgerNode};

export interface EntryOption {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
}

const props = defineProps<{
    open: boolean;
    anchor: HTMLElement | null;
    target: ForeshadowPopoverTarget | null;
    snapshot: PopoverSnapshot | null;
    stale: boolean;
    blockedReason: string;
    position: ReadPosition;
    line: string;
    chapters: readonly ChapterItem[];
    entries: readonly EntryOption[];
    names: Readonly<Record<string, AuthorName>>;
    reads: CanonReads;
    client: PlotAuthorClient;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "saving", value: boolean): void;
    (event: "recheck"): void;
    (event: "open-entry", id: string): void;
}>();

const text = usePlotText();
const NONE = "__none__";
const NEW_BEAT = "__new_beat__";
const NEW_OUTLINE = "__new_outline__";

const saving = shallowRef(false);
const error = shallowRef("");

/* ---------- 属性表单 ---------- */
const kind = shallowRef("setupPayoff");
const importance = shallowRef("side");
const intent = shallowRef("active");
const interval = shallowRef("");
const answer = shallowRef(NONE);
const objects = shallowRef<string[]>([]);
const related = shallowRef<ForeshadowRelated[]>([]);
const pickObject = shallowRef(NONE);
const pickRelated = shallowRef(NONE);
const pickRelatedNote = shallowRef("");

/* ---------- 节点表单 ---------- */
const nodeBeat = shallowRef(NEW_BEAT);
const nodeTelling = shallowRef(NEW_OUTLINE);
const nodeChapter = shallowRef("");
const nodeRole = shallowRef<Role>("echo");
const nodeNote = shallowRef("");
const beatOptionsList = shallowRef<readonly StoryChange[]>([]);

const isStoryTelling = (telling: Telling): boolean =>
    telling.edge === undefined && (telling.source === "chapter" || telling.source === "outline");

const loadBeats = async (): Promise<void> => {
    const res = await props.client.canonRead("changes", {
        filter: {status: "active", certainty: "settled"},
        limit: 200,
    });
    if (res.ok) beatOptionsList.value = res.value.items.map((item) => item.change);
};

const setSaving = (value: boolean): void => {
    saving.value = value;
    emit("saving", value);
};

const syncFromTarget = (): void => {
    error.value = "";
    const target = props.target;
    if (target === null) return;
    const row = target.row;
    if (target.kind === "entry") {
        kind.value = row.kind ?? "setupPayoff";
        importance.value = row.importance ?? "side";
        intent.value = row.dropped ? "dropped" : "active";
        interval.value = row.interval === null ? "" : String(row.interval);
        answer.value = row.answer ?? NONE;
        objects.value = [...row.objects];
        related.value = row.related.map((item) => ({id: item.id, note: item.note}));
        pickObject.value = NONE;
        pickRelated.value = NONE;
        pickRelatedNote.value = "";
    } else if (target.kind === "add-node") {
        const defaultChapter = props.position.kind === "chapter" ? props.position.chapter : (props.chapters[0]?.id ?? "");
        nodeBeat.value = NEW_BEAT;
        nodeTelling.value = NEW_OUTLINE;
        nodeChapter.value = defaultChapter;
        nodeRole.value = row.stage === "unplanted" ? "plant" : "echo";
        nodeNote.value = "";
        void loadBeats();
    } else {
        nodeChapter.value = target.node.chapter;
        nodeRole.value = target.node.role;
        nodeNote.value = target.node.note ?? "";
    }
};

watch(
    () => {
        if (!props.open || props.target === null) return null;
        const tail = props.target.kind === "edit-node"
            ? `${props.target.node.ownerId}:${props.target.node.tellingId}:${props.target.node.markIndex}`
            : "";
        return `${props.target.kind}:${props.target.row.id}:${tail}`;
    },
    (key, prev) => {
        if (key !== null && key !== prev) syncFromTarget();
    },
    {immediate: true},
);

const labelOf = (id: string): string =>
    props.names[id]?.name ?? props.entries.find((item) => item.id === id)?.name ?? id;

const readOnly = computed(() => props.blockedReason !== "");
const isDerivedNode = computed(() => props.target?.kind === "edit-node" && props.target.node.source !== "node");
const canEditChapter = computed(() => {
    if (props.target?.kind === "add-node") return nodeBeat.value === NEW_BEAT || nodeTelling.value === NEW_OUTLINE;
    return props.target?.kind === "edit-node" && !props.target.node.written && props.target.node.source === "node";
});

const kindOptions = computed(() => (["setupPayoff", "mystery", "prophecy", "motif"] as const).map((value) => ({value, label: text(`ledger.kind.${value}`)})));
const importanceOptions = computed(() => (["main", "side", "minor"] as const).map((value) => ({value, label: text(`ledger.importance.${value}`)})));
const intentOptions = computed(() => (["active", "dropped"] as const).map((value) => ({value, label: text(`ledger.intent.${value}`)})));
const roleOptions = computed(() => (["plant", "echo", "mislead", "partial", "payoff"] as const).map((value) => ({value, label: text(`ledger.role.${value}`).trim()})));
const chapterOptions = computed(() =>
    props.chapters.map((ch) => ({value: ch.id, label: ch.title ? `${text("chapter.of", {index: ch.index})} · ${ch.title}` : text("chapter.of", {index: ch.index})})),
);
const beatOptions = computed(() => [
    {value: NEW_BEAT, label: text("ledger.beatNew")},
    ...beatOptionsList.value.map((beat) => ({value: beat.id, label: beat.text.slice(0, 32)})),
]);
const selectedBeat = computed(() => beatOptionsList.value.find((beat) => beat.id === nodeBeat.value) ?? null);
const tellingOptions = computed(() => {
    const beat = selectedBeat.value;
    if (beat === null) return [];
    const existing = beat.told.filter(isStoryTelling).map((telling) => {
        const ch = props.chapters.find((c) => c.id === telling.chapter);
        const chText = ch === undefined ? (telling.chapter ?? "") : text("chapter.of", {index: ch.index});
        const detail = telling.source === "chapter" ? (telling.quote ?? "").slice(0, 18) : (telling.anchor ?? "").slice(0, 18);
        return {value: telling.id, label: detail === "" ? chText : `${chText} · ${detail}`};
    });
    return [...existing, {value: NEW_OUTLINE, label: text("ledger.tellingNewOutline")}];
});
watch(nodeBeat, () => {
    const beat = selectedBeat.value;
    if (beat === null) {
        nodeTelling.value = NEW_OUTLINE;
        return;
    }
    const first = beat.told.find(isStoryTelling);
    nodeTelling.value = first?.id ?? NEW_OUTLINE;
});
const pointOptions = computed(() => [
    {value: NONE, label: text("ledger.answerNone")},
    ...props.entries.filter((item) => item.kind === "知识点").map((item) => ({value: item.id, label: item.name})),
]);
const availableObjects = computed(() => [
    {value: NONE, label: text("ledger.entryPickerPlaceholder")},
    ...props.entries.filter((item) => item.id !== props.target?.row.id && !objects.value.includes(item.id)).map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);
const availableRelated = computed(() => [
    {value: NONE, label: text("ledger.entryPickerPlaceholder")},
    ...props.entries.filter((item) => item.id !== props.target?.row.id && !related.value.some((r) => r.id === item.id)).map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);

const popoverLabel = computed(() => {
    if (props.target === null) return "";
    if (props.target.kind === "entry") return text("ledger.editEntry");
    if (props.target.kind === "add-node") return text("ledger.addNodeTitle");
    return text("ledger.editNode");
});

const addObject = (): void => {
    if (pickObject.value === NONE || objects.value.includes(pickObject.value)) return;
    objects.value = [...objects.value, pickObject.value];
    pickObject.value = NONE;
};
const removeObject = (id: string): void => {
    objects.value = objects.value.filter((item) => item !== id);
};
const addRelated = (): void => {
    if (pickRelated.value === NONE || related.value.some((r) => r.id === pickRelated.value)) return;
    const note = pickRelatedNote.value.trim();
    related.value = [...related.value, {id: pickRelated.value, note: note === "" ? null : note}];
    pickRelated.value = NONE;
    pickRelatedNote.value = "";
};
const removeRelated = (id: string): void => {
    related.value = related.value.filter((item) => item.id !== id);
};

const saveEntry = async (): Promise<void> => {
    if (props.target?.kind !== "entry" || saving.value || readOnly.value || props.stale) return;
    const row = props.target.row;
    const ops: EntryOp[] = [];
    if (kind.value !== (row.kind ?? "setupPayoff")) ops.push({op: "set", at: {entry: row.id, path: "fs.种类"}, value: kind.value});
    if (importance.value !== (row.importance ?? "side")) ops.push({op: "set", at: {entry: row.id, path: "fs.重要程度"}, value: importance.value});
    const origIntent = row.dropped ? "dropped" : "active";
    if (intent.value !== origIntent) ops.push({op: "set", at: {entry: row.id, path: "fs.意图"}, value: intent.value});
    const parsedInterval = interval.value.trim() === "" ? null : Number(interval.value.trim());
    if (parsedInterval !== null && (!Number.isInteger(parsedInterval) || parsedInterval < 1)) {
        error.value = text("ledger.intervalPlaceholder");
        return;
    }
    if (parsedInterval !== row.interval) ops.push({op: "set", at: {entry: row.id, path: "fs.参考间隔"}, value: parsedInterval});
    const nextAnswer = answer.value === NONE ? null : {ref: answer.value};
    if ((answer.value === NONE ? null : answer.value) !== row.answer) ops.push({op: "set", at: {entry: row.id, path: "fs.答案"}, value: nextAnswer});

    // 引用键控列表一律用 listAdd / listRemove，避免整表 set 触发 label result-mismatch。
    const origObj = new Set(row.objects);
    const nextObj = new Set(objects.value);
    for (const id of row.objects) if (!nextObj.has(id)) ops.push({op: "listRemove", at: {entry: row.id, path: `fs.物件[${id}]`}});
    for (const id of objects.value) if (!origObj.has(id)) ops.push({op: "listAdd", at: {entry: row.id, path: "fs.物件"}, element: {id}});

    const origRel = new Map(row.related.map((r) => [r.id, r.note]));
    const nextRel = new Map(related.value.map((r) => [r.id, r.note]));
    for (const item of row.related) {
        if (!nextRel.has(item.id)) {
            ops.push({op: "listRemove", at: {entry: row.id, path: `fs.相关[${item.id}]`}});
        }
    }
    for (const item of related.value) {
        if (!origRel.has(item.id)) {
            ops.push({op: "listAdd", at: {entry: row.id, path: "fs.相关"}, element: item.note === null ? {id: item.id} : {id: item.id, 说明: item.note}});
        } else if (origRel.get(item.id) !== item.note) {
            ops.push({op: "set", at: {entry: row.id, path: `fs.相关[${item.id}].说明`}, value: item.note});
        }
    }

    if (ops.length === 0) {
        emit("update:open", false);
        return;
    }
    setSaving(true);
    error.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `fs-edit-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("ledger.updatedTitle", {name: labelOf(row.id)}),
                ...(props.snapshot === null ? {} : {baseVersion: props.snapshot.version}),
                intent: "creative",
                position: props.position,
                ops,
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

const addNode = async (): Promise<void> => {
    if (props.target?.kind !== "add-node" || saving.value || readOnly.value || props.stale) return;
    const row = props.target.row;
    const baseVersion = props.snapshot?.version ?? props.reads.version.value;
    if (baseVersion === null) return;
    const roleLabel = text(`ledger.role.${nodeRole.value}`).trim();
    const note = nodeNote.value.trim();
    const mark: Mark = {
        kind: MARK_IDS.node,
        version: 1,
        foreshadow: row.id,
        role: nodeRole.value,
        ...(note === "" ? {} : {note}),
    };
    const anchorText = note !== "" ? note : `${labelOf(row.id)}：${roleLabel}`;
    if (nodeBeat.value !== NEW_BEAT) {
        const beatId = nodeBeat.value;
        const targetTellingId = nodeTelling.value;
        if (targetTellingId === NEW_OUTLINE && nodeChapter.value === "") {
            error.value = text("ledger.chapterLabel");
            return;
        }
        setSaving(true);
        error.value = "";
        try {
            const res = await rebuildAndPublish<StoryChange>({
                reads: props.reads,
                client: props.client,
                ref: {kind: "change", id: beatId},
                title: text("ledger.nodeAddedTitle", {name: labelOf(row.id), role: roleLabel}),
                apply: (latest) => {
                    const next = cloneJson(latest) as StoryChange & {told: TellingDraft[]};
                    if (targetTellingId !== NEW_OUTLINE) {
                        const idx = next.told.findIndex((t) => t.id === targetTellingId);
                        if (idx >= 0) {
                            const prev = next.told[idx]!;
                            next.told[idx] = {...prev, marks: [...(prev.marks ?? []), mark]};
                            return {after: next};
                        }
                    }
                    next.told.push({source: "outline", chapter: nodeChapter.value, anchor: anchorText, marks: [mark]});
                    return {after: next};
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
        return;
    }
    if (nodeChapter.value === "") {
        error.value = text("ledger.chapterLabel");
        return;
    }
    const telling: TellingDraft = {source: "outline", chapter: nodeChapter.value, anchor: anchorText, marks: [mark]};
    const draft: StoryChangeDraft = {
        id: "tmp:fs-node",
        text: anchorText,
        ...(props.line !== MAIN_LINE ? {line: props.line} : {}),
        told: [telling],
        involves: [row.id],
        patches: [],
        status: "active",
        by: {kind: "author"},
    };
    setSaving(true);
    error.value = "";
    try {
        const res = await props.reads.write("publish", {
            request: {
                requestId: `fs-add-node-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "creative",
                baseVersion,
                title: text("ledger.nodeAddedTitle", {name: labelOf(row.id), role: roleLabel}),
                puts: [{ref: {kind: "change", id: "tmp:fs-node"}, after: draft}],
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

type StoredTelling = StoryChange["told"][number] & {id?: string; marks?: Mark[]; chapter?: string; source?: string; anchor?: string};

const saveNode = async (): Promise<void> => {
    if (props.target?.kind !== "edit-node" || saving.value || readOnly.value || props.stale || isDerivedNode.value) return;
    const {row, node} = props.target;
    const loc = node.editableTarget;
    if (loc.ownerKind !== "change") {
        error.value = "only change-owned nodes can be updated inline";
        return;
    }
    setSaving(true);
    error.value = "";
    try {
        const res = await rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: loc.ownerId},
            title: text("ledger.nodeUpdatedTitle", {name: labelOf(row.id)}),
            checkBaseline: (latest) => {
                const telling = (latest.told as StoredTelling[]).find((t) => t.id === loc.tellingId);
                const mark = telling?.marks?.[loc.markIndex];
                return mark !== undefined && mark.kind === MARK_IDS.node && mark.foreshadow === row.id;
            },
            apply: (latest) => {
                const next = cloneJson(latest) as StoryChange & {told: StoredTelling[]};
                const tIndex = next.told.findIndex((t) => t.id === loc.tellingId);
                const telling = next.told[tIndex]!;
                const note = nodeNote.value.trim();
                const updatedMark: Mark = {
                    kind: MARK_IDS.node,
                    version: 1,
                    foreshadow: row.id,
                    role: nodeRole.value,
                    ...(note === "" ? {} : {note}),
                };
                const nextMarks = [...(telling.marks ?? [])];
                nextMarks[loc.markIndex] = updatedMark;
                if (canEditChapter.value && telling.source === "outline" && nodeChapter.value !== "") {
                    const anchorText = note !== "" ? note : (telling.anchor ?? next.text);
                    const movedChapter = telling.chapter !== nodeChapter.value;
                    const updated: StoredTelling = {
                        ...telling,
                        chapter: nodeChapter.value,
                        anchor: anchorText,
                        marks: nextMarks,
                    };
                    if (movedChapter) delete (updated as {order?: number}).order;
                    next.told[tIndex] = updated;
                } else {
                    next.told[tIndex] = {...telling, marks: nextMarks};
                }
                return {after: next};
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

const deleteNode = async (): Promise<void> => {
    if (props.target?.kind !== "edit-node" || saving.value || readOnly.value || props.stale || isDerivedNode.value) return;
    const {row, node} = props.target;
    const loc = node.editableTarget;
    if (loc.ownerKind !== "change") return;
    setSaving(true);
    error.value = "";
    try {
        const res = await rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: loc.ownerId},
            title: text("ledger.nodeDeletedTitle", {name: labelOf(row.id)}),
            checkBaseline: (latest) => {
                const telling = (latest.told as StoredTelling[]).find((t) => t.id === loc.tellingId);
                const mark = telling?.marks?.[loc.markIndex];
                return mark !== undefined && mark.kind === MARK_IDS.node && mark.foreshadow === row.id;
            },
            apply: (latest) => {
                const next = cloneJson(latest) as StoryChange & {told: StoredTelling[]};
                const tIndex = next.told.findIndex((t) => t.id === loc.tellingId);
                const telling = next.told[tIndex]!;
                const nextMarks = (telling.marks ?? []).filter((_, idx) => idx !== loc.markIndex);
                next.told[tIndex] = {...telling, marks: nextMarks};
                return {after: next};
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
</script>

<template>
    <Popover
        :open="props.open && props.target !== null"
        :anchor="props.anchor"
        side="bottom"
        align="start"
        :label="popoverLabel"
        content-class="w-80 select-text"
        @update:open="(value: boolean) => { if (!saving) emit('update:open', value); }"
    >
        <div v-if="props.target !== null" class="flex flex-col gap-3 text-[length:var(--text-xs)]" data-foreshadow-popover>
            <div class="flex items-center justify-between gap-2">
                <p class="truncate text-[length:var(--text-sm)] font-medium text-[var(--text-main)]">{{ popoverLabel }}</p>
                <span class="truncate text-[var(--text-muted)]">{{ labelOf(props.target.row.id) }}</span>
            </div>

            <div v-if="props.stale" role="status" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--status-warning)]" data-popover-stale>
                <span>{{ text("decisions.staleNotice") }}</span>
                <Button size="sm" variant="ghost" @click="emit('recheck')">{{ text("decisions.recheck") }}</Button>
            </div>

            <p v-if="readOnly" role="status" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]" data-popover-readonly>{{ props.blockedReason }}</p>

            <template v-if="props.target.kind === 'entry'">
                <div class="grid grid-cols-2 gap-2">
                    <Field :label="text('ledger.kindLabel')">
                        <Select size="sm" :disabled="readOnly || saving" :options="kindOptions" :model-value="kind" @update:model-value="(v: string) => (kind = v)" />
                    </Field>
                    <Field :label="text('ledger.importanceLabel')">
                        <Select size="sm" :disabled="readOnly || saving" :options="importanceOptions" :model-value="importance" @update:model-value="(v: string) => (importance = v)" />
                    </Field>
                    <Field :label="text('ledger.intentLabel')">
                        <Select size="sm" :disabled="readOnly || saving" :options="intentOptions" :model-value="intent" @update:model-value="(v: string) => (intent = v)" />
                    </Field>
                    <Field :label="text('ledger.intervalLabel')">
                        <Input size="sm" :disabled="readOnly || saving" :placeholder="text('ledger.intervalPlaceholder')" :model-value="interval" @update:model-value="(v: string) => (interval = v)" />
                    </Field>
                </div>
                <Field :label="text('ledger.answerLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="pointOptions" :model-value="answer" @update:model-value="(v: string) => (answer = v)" />
                </Field>
                <div class="flex flex-col gap-1.5" data-fs-objects-editor>
                    <span class="font-medium text-[var(--text-secondary)]">{{ text("ledger.objectsLabel") }}</span>
                    <div v-if="objects.length > 0" class="flex flex-wrap gap-1">
                        <Badge v-for="id in objects" :key="id" size="sm" tone="warning">
                            <span class="i-lucide-box mr-1 size-3" aria-hidden="true" />
                            {{ labelOf(id) }}
                            <button v-if="!readOnly" type="button" class="ml-1 opacity-70 hover:opacity-100" :aria-label="text('ledger.removeLink')" @click="removeObject(id)">×</button>
                        </Badge>
                    </div>
                    <div v-if="!readOnly" class="flex items-center gap-1.5">
                        <Select class="min-w-0 flex-1" size="sm" :disabled="saving" :options="availableObjects" :model-value="pickObject" @update:model-value="(v: string) => (pickObject = v)" />
                        <Button size="sm" variant="secondary" :disabled="saving || pickObject === NONE" data-fs-add-object @click="addObject">+</Button>
                    </div>
                </div>
                <div class="flex flex-col gap-1.5" data-fs-related-editor>
                    <span class="font-medium text-[var(--text-secondary)]">{{ text("ledger.relatedLabel") }}</span>
                    <div v-if="related.length > 0" class="flex flex-wrap gap-1">
                        <Badge v-for="item in related" :key="item.id" size="sm" tone="neutral">
                            <span class="i-lucide-link-2 mr-1 size-3" aria-hidden="true" />
                            {{ item.note ? `${labelOf(item.id)} · ${item.note}` : labelOf(item.id) }}
                            <button v-if="!readOnly" type="button" class="ml-1 opacity-70 hover:opacity-100" :aria-label="text('ledger.removeLink')" @click="removeRelated(item.id)">×</button>
                        </Badge>
                    </div>
                    <div v-if="!readOnly" class="flex flex-col gap-1">
                        <div class="flex items-center gap-1.5">
                            <Select class="min-w-0 flex-1" size="sm" :disabled="saving" :options="availableRelated" :model-value="pickRelated" @update:model-value="(v: string) => (pickRelated = v)" />
                            <Button size="sm" variant="secondary" :disabled="saving || pickRelated === NONE" data-fs-add-related @click="addRelated">+</Button>
                        </div>
                        <Input size="sm" :disabled="saving" :placeholder="text('ledger.relatedNotePlaceholder')" :model-value="pickRelatedNote" @update:model-value="(v: string) => (pickRelatedNote = v)" />
                    </div>
                </div>
                <p v-if="error !== ''" role="alert" class="text-[var(--status-danger)]">{{ error }}</p>
                <div class="flex items-center justify-end gap-1.5">
                    <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                    <Button size="sm" :disabled="readOnly || saving || props.stale" data-fs-save-entry @click="saveEntry">{{ text("decisions.save") }}</Button>
                </div>
            </template>

            <template v-else-if="isDerivedNode && props.target.kind === 'edit-node'">
                <p class="text-[var(--text-secondary)]" data-fs-derived-notice>
                    {{ text("ledger.derivedNoticeReveal") }}
                </p>
                <p v-if="props.target.node.editableTarget.ownerKind === 'change'" class="text-[var(--text-muted)]">
                    {{ text("ledger.sourceChangeHint", {id: props.target.node.editableTarget.ownerId}) }}
                </p>
                <div class="flex items-center justify-end gap-1.5">
                    <Button
                        v-if="props.target.node.editableTarget.ownerKind === 'entry'"
                        size="sm"
                        variant="secondary"
                        data-fs-open-source
                        @click="emit('open-entry', props.target.node.editableTarget.ownerId); emit('update:open', false)"
                    >{{ text("ledger.openSource") }}</Button>
                    <Button size="sm" variant="ghost" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                </div>
            </template>

            <template v-else>
                <Field v-if="props.target.kind === 'add-node' && beatOptionsList.length > 0" :label="text('ledger.beatLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="beatOptions" :model-value="nodeBeat" data-fs-node-beat @update:model-value="(v: string) => (nodeBeat = v)" />
                </Field>
                <Field v-if="props.target.kind === 'add-node' && nodeBeat !== NEW_BEAT" :label="text('ledger.tellingLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="tellingOptions" :model-value="nodeTelling" data-fs-node-telling @update:model-value="(v: string) => (nodeTelling = v)" />
                </Field>
                <Field v-if="canEditChapter" :label="text('ledger.chapterLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="chapterOptions" :model-value="nodeChapter" data-fs-node-chapter @update:model-value="(v: string) => (nodeChapter = v)" />
                </Field>
                <Field :label="text('ledger.roleLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="roleOptions" :model-value="nodeRole" data-fs-node-role @update:model-value="(v: string) => (nodeRole = v as Role)" />
                </Field>
                <Field :label="text('ledger.noteLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('ledger.notePlaceholder')" :model-value="nodeNote" data-fs-node-note @update:model-value="(v: string) => (nodeNote = v)" />
                </Field>
                <p v-if="error !== ''" role="alert" class="text-[var(--status-danger)]">{{ error }}</p>
                <div class="flex items-center justify-between gap-1.5">
                    <Button
                        v-if="props.target.kind === 'edit-node'"
                        size="sm"
                        variant="ghost"
                        class="text-[var(--status-danger)]"
                        :disabled="readOnly || saving || props.stale"
                        data-fs-delete-node
                        @click="deleteNode"
                    >{{ text("ledger.deleteNode") }}</Button>
                    <span v-else />
                    <div class="flex items-center gap-1.5">
                        <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                        <Button
                            size="sm"
                            :disabled="readOnly || saving || props.stale"
                            data-fs-save-node
                            @click="props.target.kind === 'add-node' ? addNode() : saveNode()"
                        >{{ text("decisions.save") }}</Button>
                    </div>
                </div>
            </template>
        </div>
    </Popover>
</template>
