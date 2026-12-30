<script setup lang="ts">
/**
 * 伏笔脉络轴的右侧悬浮编辑抽屉（docs/specs/plot/author-ui.md 输出 11）：首屏展示“伏笔属性”（改名字、种类、重要程度、追踪、参考间隔、答案、
 * 敏感物件与一般关联）并提供“节点编排（N）”子层入口；钻入“节点编排”子层后顶部带返回页头，列出这条伏笔的节点，点一个改它的角色、提示与章，
 * 或新建一个。保存一次写属性、再写节点。
 *
 * 浮在画布上：用 nb-ui 的 `SidePanel`（悬浮外观、宽度恒定 468px、只用位移滑出），左边的脉络轴不让宽；背衬（点空白收起）由页面画在
 * 画布上，抽屉只管自己。草稿在抽屉里，打开或换了伏笔时从行重新取；有没保存的改动时收起先问。
 *
 * 写入经页面给的 `writer`（`foreshadow-writes.ts`），这里只收集意图；失败原因写在底部状态行，不挤动表单。
 */
import {computed, nextTick, shallowRef, useTemplateRef, watch} from "vue";

import type {ChapterItem, StoryChange, Telling} from "@notnotype/nb-canon/schema";
import {AlertDialog, Button, ChoiceGroup, Field, IconButton, Input, NumberInput, SearchSelect, Select, SidePanel, Switch, Textarea} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {AuthorName} from "../../core/author/knowing";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import type {Role} from "../../core/foreshadowing";
import {stageLabel} from "../labels";
import {FORESHADOW_IMPORTANCE, FORESHADOW_KINDS, FORESHADOW_ROLES, chapterIdAt, draftOf, foreshadowOps, nodeEditable, nodeKey, nodeMovable} from "../foreshadow-writes";
import type {EntryOption, ForeshadowDraft, ForeshadowWriter} from "../foreshadow-writes";
import {formatCanonFailure} from "../write-queue";
import {useHubWindow} from "../hub-pane";
import {usePlotText} from "../text";

type Tab = "props" | "nodes";
const NEW = "__new__";
const NONE = "__none__";

const props = withDefaults(defineProps<{
    open: boolean;
    row: AuthorLedgerRow | null;
    /** 打开时先选中的节点（点珠子打开时给）；null 时停在属性页。 */
    focusNode?: AuthorLedgerNode | null;
    names: Readonly<Record<string, AuthorName>>;
    chapters: readonly ChapterItem[];
    entries: readonly EntryOption[];
    /** 不能写的原因；空串是能写。 */
    blockedReason?: string;
    /** 打开以后世界变过。 */
    stale?: boolean;
    /** 打开时读到的世界版本，改属性时作基线。 */
    baseVersion?: number | null;
    writer: ForeshadowWriter;
}>(), {
    focusNode: null,
    blockedReason: "",
    stale: false,
    baseVersion: null,
});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "open-entry", id: string): void;
    (event: "open-chapter", chapter: string): void;
    /** 收起完成、焦点已从抽屉里放出（页面把焦点还给那一行）。 */
    (event: "closed"): void;
}>();

const text = usePlotText();
const readOnly = computed(() => props.blockedReason !== "");
const nameOf = (id: string): string => props.names[id]?.name ?? props.entries.find((item) => item.id === id)?.name ?? id;
const chapterIndexOf = (id: string): number => props.chapters.find((chapter) => chapter.id === id)?.index ?? 0;
const total = computed(() => props.chapters.length);

/* ---------- 草稿 ---------- */
const tab = shallowRef<Tab>("props");
const draft = shallowRef<ForeshadowDraft | null>(null);
const saving = shallowRef(false);
const error = shallowRef("");
const intervalText = shallowRef("");

interface NodeDraft {
    readonly mount: "beat" | "outline";
    readonly beat: string;
    readonly telling: string;
    readonly chapter: string;
    readonly role: Role;
    readonly note: string;
}
const selectedNode = shallowRef<string>(NEW);
/** 新节点只在作者点了“新建节点”或动过新节点的字段后才建：没有节点的伏笔打开时停在新节点上，只改属性时不该顺手建一个。 */
const newTouched = shallowRef(false);
const nodeDraft = shallowRef<NodeDraft | null>(null);
const beats = shallowRef<readonly StoryChange[]>([]);

const sortedNodes = computed(() => [...(props.row?.nodes ?? [])].sort((a, b) => chapterIndexOf(a.chapter) - chapterIndexOf(b.chapter) || Number(b.written) - Number(a.written)));
const currentNode = computed(() => sortedNodes.value.find((node) => nodeKey(node) === selectedNode.value) ?? null);

const nodeDraftOf = (node: AuthorLedgerNode | null, row: AuthorLedgerRow): NodeDraft => {
    if (node !== null) return {mount: "outline", beat: NONE, telling: NEW, chapter: String(chapterIndexOf(node.chapter) || ""), role: node.role, note: node.note ?? ""};
    const last = sortedNodes.value.at(-1);
    const now = Math.max(1, Math.min(total.value, (last === undefined ? 0 : chapterIndexOf(last.chapter)) + 1));
    return {mount: "outline", beat: NONE, telling: NEW, chapter: total.value === 0 ? "" : String(now), role: row.nodes.length === 0 ? "plant" : "echo", note: ""};
};

const selectNode = (key: string): void => {
    const row = props.row;
    if (row === null) return;
    selectedNode.value = key;
    newTouched.value = false;
    nodeDraft.value = nodeDraftOf(key === NEW ? null : (sortedNodes.value.find((node) => nodeKey(node) === key) ?? null), row);
    if (key === NEW && beats.value.length === 0) void props.writer.beats().then((items) => (beats.value = items));
};

/** 打开或换了伏笔时从行重新取草稿；同一条伏笔在打开期间重读（版本变了）不覆盖作者正在改的。 */
watch(
    () => (props.open && props.row !== null ? props.row.id : null),
    (id) => {
        if (id === null || props.row === null) return;
        const row = props.row;
        draft.value = draftOf(row, nameOf(row.id));
        intervalText.value = row.interval === null ? "" : String(row.interval);
        error.value = "";
        const focus = props.focusNode;
        if (focus !== null) {
            tab.value = "nodes";
            selectNode(nodeKey(focus));
        } else {
            tab.value = "props";
            const first = sortedNodes.value[0];
            selectNode(first === undefined ? NEW : nodeKey(first));
        }
    },
    {immediate: true},
);
/** 抽屉开着时点了同一条伏笔的另一颗珠子：换到那个节点。 */
watch(
    () => (props.open && props.focusNode !== null ? nodeKey(props.focusNode) : null),
    (key) => {
        if (key === null || key === selectedNode.value) return;
        tab.value = "nodes";
        selectNode(key);
    },
);

const update = (patch: Partial<ForeshadowDraft>): void => {
    if (draft.value !== null) draft.value = {...draft.value, ...patch};
};
const updateNode = (patch: Partial<NodeDraft>): void => {
    if (nodeDraft.value === null) return;
    nodeDraft.value = {...nodeDraft.value, ...patch};
    if (selectedNode.value === NEW) newTouched.value = true;
};
const startNewNode = (): void => {
    selectNode(NEW);
    newTouched.value = true;
};

const parsedInterval = computed<number | null | "invalid">(() => {
    const raw = intervalText.value.trim();
    if (raw === "") return null;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 1 ? value : "invalid";
});
watch(parsedInterval, (value) => {
    if (value !== "invalid") update({interval: value});
});

const propsOps = computed(() => (props.row === null || draft.value === null ? [] : foreshadowOps(props.row, nameOf(props.row.id), draft.value)));
const nodeChapterIndex = computed(() => {
    const value = Number(nodeDraft.value?.chapter ?? "");
    return Number.isInteger(value) && value >= 1 && value <= total.value ? value : null;
});
const nodeDirty = computed(() => {
    const node = currentNode.value;
    const value = nodeDraft.value;
    if (value === null || props.row === null) return false;
    if (selectedNode.value === NEW) return false;
    if (node === null || !nodeEditable(node)) return false;
    return value.role !== node.role || value.note.trim() !== (node.note ?? "") || (nodeMovable(node) && nodeChapterIndex.value !== chapterIndexOf(node.chapter));
});
const addingNode = computed(() => selectedNode.value === NEW && newTouched.value && nodeDraft.value !== null);
const dirty = computed(() => propsOps.value.length > 0 || nodeDirty.value || addingNode.value);
const shown = useHubWindow({tab: "ledger", open: () => props.open && props.row !== null, dirty: () => dirty.value || saving.value, close: () => emit("update:open", false)});
const nameMissing = computed(() => draft.value !== null && draft.value.name.trim() === "");
const canSave = computed(() => !readOnly.value && !saving.value && !nameMissing.value && parsedInterval.value !== "invalid" && (propsOps.value.length > 0 || nodeDirty.value || addingNode.value) && (!addingNode.value || nodeReady.value));

/* ---------- 选项 ---------- */
const kindOptions = computed(() => FORESHADOW_KINDS.map((value) => ({value, label: text(`ledger.kind.${value}`)})));
const importanceOptions = computed(() => FORESHADOW_IMPORTANCE.map((value) => ({value, label: text(`ledger.importance.${value}`)})));
const roleOptions = computed(() => FORESHADOW_ROLES.map((value) => ({value, label: text(`ledger.role.${value}`).trim()})));
const answerOptions = computed(() => [{value: NONE, label: text("timeline.drawer.answerNone")}, ...props.entries.filter((item) => item.kind === "知识点").map((item) => ({value: item.id, label: item.name}))]);
const pickable = (taken: readonly string[]) => props.entries.filter((item) => item.id !== props.row?.id && !taken.includes(item.id)).map((item) => ({value: item.id, label: item.name, description: item.kind}));
const objectOptions = computed(() => pickable(draft.value?.objects ?? []));
const relatedOptions = computed(() => pickable((draft.value?.related ?? []).map((item) => item.id)));
const mountOptions = computed(() => [
    {value: "outline", label: text("timeline.drawer.mountOutline")},
    {
        value: "beat",
        label: text("timeline.drawer.mountBeat"),
        disabled: beats.value.length === 0,
        ...(beats.value.length === 0 ? {title: text("timeline.drawer.noBeats")} : {}),
    },
]);
const beatOptions = computed(() => beats.value.map((beat) => ({value: beat.id, label: beat.text.slice(0, 32) || beat.id})));
const isStoryTelling = (telling: Telling): boolean => telling.edge === undefined && (telling.source === "chapter" || telling.source === "outline");
const tellingOptions = computed(() => {
    const beat = beats.value.find((item) => item.id === nodeDraft.value?.beat);
    if (beat === undefined) return [];
    return [
        ...beat.told.filter(isStoryTelling).map((telling) => {
            const index = telling.chapter === undefined ? 0 : chapterIndexOf(telling.chapter);
            const detail = (telling.source === "chapter" ? (telling.quote ?? "") : (telling.anchor ?? "")).slice(0, 18);
            const where = index === 0 ? "" : text("chapter.of", {index});
            return {value: telling.id, label: [where, detail].filter((part) => part !== "").join(text("fmt.dot"))};
        }),
        {value: NEW, label: text("timeline.drawer.tellingNew")},
    ];
});
/** 新节点要一个章：挂已有讲述时章跟着讲述，其余要选章。 */
const nodeNeedsChapter = computed(() => nodeDraft.value?.mount === "outline" || nodeDraft.value?.telling === NEW);
const nodeReady = computed(() => {
    const value = nodeDraft.value;
    if (value === null) return false;
    if (value.mount === "beat" && value.beat === NONE) return false;
    return !nodeNeedsChapter.value || nodeChapterIndex.value !== null;
});

/* ---------- 抬头 ---------- */
const subtitle = computed(() => {
    const row = props.row;
    if (row === null) return "";
    const importance = text(`ledger.importance.${(row.importance ?? "side") as "main"}`);
    const kind = text(`ledger.kind.${(row.kind ?? "setupPayoff") as "mystery"}`);
    return [importance, kind, stageLabel(row.stage, row.dropped, text)].join(text("fmt.dot"));
});
const nodeLabel = (node: AuthorLedgerNode): string =>
    text("timeline.drawer.nodeItem", {
        chapter: text("chapter.of", {index: chapterIndexOf(node.chapter)}),
        role: text(`ledger.role.${node.role}`).trim(),
    });
const nodesSummary = computed(() => (sortedNodes.value.length === 0 ? text("timeline.drawer.noNodes") : sortedNodes.value.map(nodeLabel).join(text("fmt.dot"))));
const propsPaneRef = useTemplateRef<HTMLElement>("propsPane");
const nodesPaneRef = useTemplateRef<HTMLElement>("nodesPane");
const goTab = (next: Tab, moveFocus = false): void => {
    if (tab.value === next) return;
    tab.value = next;
    void nextTick(() => {
        const el = next === "nodes" ? nodesPaneRef.value : propsPaneRef.value;
        if (el !== null) {
            playContentEnter(el);
            if (moveFocus) {
                el.querySelector<HTMLElement>(next === "nodes" ? "[data-fs-back-props]" : "[data-fs-enter-nodes]")?.focus({preventScroll: true});
            }
        }
    });
};

/* ---------- 关闭 ---------- */
const discardOpen = shallowRef(false);
const deleteOpen = shallowRef(false);
const requestClose = (): void => {
    if (saving.value) return;
    if (dirty.value && !readOnly.value) {
        discardOpen.value = true;
        return;
    }
    emit("update:open", false);
};
defineExpose({requestClose});

/* ---------- 保存 ---------- */
const save = async (): Promise<void> => {
    const row = props.row;
    if (row === null || draft.value === null || !canSave.value) return;
    saving.value = true;
    error.value = "";
    try {
        if (propsOps.value.length > 0) {
            const res = await props.writer.edit(row, draft.value, props.baseVersion);
            if (!res.ok) {
                error.value = formatCanonFailure(res.failure);
                return;
            }
        }
        const value = nodeDraft.value;
        const node = currentNode.value;
        if (value !== null && addingNode.value) {
            const chapter = nodeNeedsChapter.value && nodeChapterIndex.value !== null ? chapterIdAt(props.chapters, nodeChapterIndex.value) : "";
            const res = await props.writer.addNode(row, {beat: value.mount === "beat" ? value.beat : null, telling: value.mount === "beat" && value.telling !== NEW ? value.telling : null, chapter, role: value.role, note: value.note});
            if (!res.ok) {
                error.value = formatCanonFailure(res.failure);
                return;
            }
        } else if (value !== null && node !== null && nodeDirty.value) {
            const chapter = nodeMovable(node) && nodeChapterIndex.value !== null ? chapterIdAt(props.chapters, nodeChapterIndex.value) : node.chapter;
            const res = await props.writer.editNode(row, node, {chapter, role: value.role, note: value.note});
            if (!res.ok) {
                error.value = formatCanonFailure(res.failure);
                return;
            }
        }
        emit("update:open", false);
    } finally {
        saving.value = false;
    }
};

const removeNode = async (): Promise<void> => {
    const row = props.row;
    const node = currentNode.value;
    if (row === null || node === null || saving.value || readOnly.value) return;
    saving.value = true;
    error.value = "";
    try {
        const res = await props.writer.removeNode(row, node);
        if (!res.ok) error.value = formatCanonFailure(res.failure);
        else selectNode(NEW);
    } finally {
        saving.value = false;
    }
};

const removeForeshadow = async (): Promise<string | null> => {
    const row = props.row;
    if (row === null) return null;
    const res = await props.writer.remove(row, props.baseVersion);
    if (!res.ok) return formatCanonFailure(res.failure);
    emit("update:open", false);
    return null;
};

const addObject = (id: string): void => {
    if (id === "" || draft.value === null || draft.value.objects.includes(id)) return;
    update({objects: [...draft.value.objects, id]});
};
const addRelated = (id: string): void => {
    if (id === "" || draft.value === null || draft.value.related.some((item) => item.id === id)) return;
    update({related: [...draft.value.related, {id, note: null}]});
};
</script>

<template>
    <SidePanel :open="shown" floating :inset="12" width="468px" :label="text('timeline.drawer.label')" @closed="emit('closed')" @update:open="(value: boolean) => { if (!value) requestClose(); }">
        <div v-if="row !== null && draft !== null" class="flex h-full min-h-0 flex-col" data-fs-drawer :data-fs-drawer-id="row.id">
            <header class="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--divider)] px-5 pb-3.5 pt-[18px]">
                <div class="min-w-0 flex-1">
                    <h2 class="truncate text-[length:var(--text-md)] font-semibold leading-[23px] text-[var(--text-main)]" data-fs-drawer-title>{{ nameOf(row.id) }}</h2>
                    <p class="mt-0.5 truncate text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ subtitle }}</p>
                </div>
                <IconButton size="sm" icon-class="i-lucide-x" :aria-label="text('timeline.drawer.close')" :title="text('timeline.drawer.close')" data-fs-drawer-close @click="requestClose" />
            </header>

            <div class="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4">
                <p v-if="readOnly" role="status" class="mb-4 text-[length:var(--text-xs)] text-[var(--text-secondary)]" data-fs-drawer-readonly>{{ blockedReason }}</p>
                <p v-else-if="stale" role="status" class="mb-4 text-[length:var(--text-xs)] text-[var(--status-warning)]" data-fs-drawer-stale>{{ text("timeline.drawer.stale") }}</p>

                <!-- 属性 -->
                <div ref="propsPane" v-show="tab === 'props'" class="flex flex-col gap-4" data-fs-pane="props">
                    <button
                        type="button"
                        class="fs-drill-card nb-ui-focus-ring"
                        data-fs-enter-nodes
                        @click="goTab('nodes', true)"
                    >
                        <span class="fs-drill-icon" aria-hidden="true">
                            <span class="i-lucide-waypoints size-4" />
                        </span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="flex items-center gap-2">
                                <span class="text-[length:var(--text-sm)] font-[var(--weight-strong)] text-[var(--text-main)]">{{ text("timeline.drawer.tabNodes") }}</span>
                                <span class="fs-drill-count tabular-nums">{{ sortedNodes.length }}</span>
                                <span v-if="nodeDirty || addingNode" class="size-1.5 rounded-full bg-[var(--accent-main)]" aria-hidden="true" />
                            </span>
                            <span class="mt-0.5 block truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ nodesSummary }}</span>
                        </span>
                        <span class="i-lucide-chevron-right size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    </button>

                    <Field :label="text('timeline.drawer.name')" :error="nameMissing ? text('ledger.nameRequired') : ''">
                        <Input :model-value="draft.name" :disabled="readOnly || saving" :invalid="nameMissing" data-fs-field="name" @update:model-value="(value: string) => update({name: value})" />
                    </Field>
                    <div class="grid grid-cols-2 gap-3 max-[420px]:grid-cols-1">
                        <Field :label="text('timeline.drawer.kind')">
                            <Select :options="kindOptions" :model-value="draft.kind" :disabled="readOnly || saving" data-fs-field="kind" @update:model-value="(value: string) => update({kind: value})" />
                        </Field>
                        <Field :label="text('timeline.drawer.importance')" group>
                            <ChoiceGroup full-width item-class="px-2" :options="importanceOptions" :model-value="draft.importance" :disabled="readOnly || saving" data-fs-field="importance" @update:model-value="(value) => update({importance: String(value)})" />
                        </Field>
                    </div>
                    <div class="grid grid-cols-2 items-start gap-3 max-[420px]:grid-cols-1">
                        <Field :label="text('timeline.drawer.intent')" group>
                            <div class="flex min-h-[var(--control-h-md)] items-center" data-fs-field="intent">
                                <Switch
                                    :model-value="!draft.dropped"
                                    :label="text('timeline.drawer.keepTracking')"
                                    :disabled="readOnly || saving"
                                    @update:model-value="(active: boolean) => update({dropped: !active})"
                                />
                            </div>
                        </Field>
                        <Field :label="text('timeline.drawer.interval')" :error="parsedInterval === 'invalid' ? text('ledger.intervalPlaceholder') : ''">
                            <div class="flex items-center gap-2">
                                <NumberInput class="w-32" min="1" :placeholder="text('timeline.drawer.intervalNone')" :model-value="intervalText" :disabled="readOnly || saving" :invalid="parsedInterval === 'invalid'" data-fs-field="interval" @update:model-value="(value: string) => (intervalText = value)" />
                                <span class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ text("timeline.drawer.intervalUnit") }}</span>
                            </div>
                        </Field>
                    </div>
                    <Field :label="text('timeline.drawer.answer')">
                        <Select :options="answerOptions" :model-value="draft.answer ?? NONE" :disabled="readOnly || saving" data-fs-field="answer" @update:model-value="(value: string) => update({answer: value === NONE ? null : value})" />
                    </Field>
                    <Field :label="text('timeline.drawer.objects')">
                        <div class="flex flex-col gap-2" data-fs-field="objects">
                            <ul v-if="draft.objects.length > 0" class="flex flex-wrap gap-1.5">
                                <li v-for="id in draft.objects" :key="id" class="fs-chip">
                                    <span class="i-lucide-box size-3 text-[var(--status-warning)]" aria-hidden="true" />
                                    <span class="truncate">{{ nameOf(id) }}</span>
                                    <button v-if="!readOnly" type="button" class="fs-chip-x nb-ui-focus-ring" :aria-label="text('timeline.drawer.remove', {name: nameOf(id)})" @click="update({objects: draft.objects.filter((item) => item !== id)})">
                                        <span class="i-lucide-x size-3" aria-hidden="true" />
                                    </button>
                                </li>
                            </ul>
                            <SearchSelect v-if="!readOnly" model-value="" :options="objectOptions" :placeholder="text('timeline.drawer.objectsAdd')" :empty-text="text('timeline.drawer.noMatch')" :disabled="saving" @update:model-value="addObject" />
                        </div>
                    </Field>
                    <Field :label="text('timeline.drawer.related')">
                        <div class="flex flex-col gap-2" data-fs-field="related">
                            <div v-for="(item, at) in draft.related" :key="item.id" class="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_28px] items-center gap-2">
                                <span class="truncate text-[length:var(--text-sm)] text-[var(--text-main)]" :title="nameOf(item.id)">{{ nameOf(item.id) }}</span>
                                <Input
                                    size="sm"
                                    :placeholder="text('timeline.drawer.relatedNote')"
                                    :model-value="item.note ?? ''"
                                    :disabled="readOnly || saving"
                                    :aria-label="`${nameOf(item.id)} ${text('timeline.drawer.relatedNote')}`"
                                    @update:model-value="(value: string) => update({related: draft!.related.map((entry, index) => (index === at ? {id: entry.id, note: value.trim() === '' ? null : value} : entry))})"
                                />
                                <IconButton v-if="!readOnly" size="sm" icon-class="i-lucide-x" :aria-label="text('timeline.drawer.remove', {name: nameOf(item.id)})" @click="update({related: draft!.related.filter((entry) => entry.id !== item.id)})" />
                            </div>
                            <SearchSelect v-if="!readOnly" model-value="" :options="relatedOptions" :placeholder="text('timeline.drawer.relatedAdd')" :empty-text="text('timeline.drawer.noMatch')" :disabled="saving" @update:model-value="addRelated" />
                        </div>
                    </Field>
                </div>

                <!-- 节点 -->
                <div ref="nodesPane" v-show="tab === 'nodes'" class="flex flex-col gap-4" data-fs-pane="nodes">
                    <div class="fs-subhead" data-fs-nodes-head>
                        <button
                            type="button"
                            class="fs-back nb-ui-focus-ring"
                            data-fs-back-props
                            @click="goTab('props', true)"
                        >
                            <span class="i-lucide-arrow-left size-3.5 shrink-0" aria-hidden="true" />
                            <span>{{ text("timeline.drawer.tabProps") }}</span>
                        </button>
                        <span class="text-[length:var(--text-xs)] text-[var(--text-muted)]" aria-hidden="true">/</span>
                        <span class="text-[length:var(--text-sm)] font-[var(--weight-strong)] text-[var(--text-main)]">{{ text("timeline.drawer.tabNodes") }}</span>
                        <span class="fs-drill-count tabular-nums">{{ sortedNodes.length }}</span>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5" role="listbox" :aria-label="text('timeline.drawer.tabNodes')" data-fs-node-strip>
                        <button
                            v-for="node in sortedNodes"
                            :key="nodeKey(node)"
                            type="button"
                            role="option"
                            class="fs-node-chip nb-ui-focus-ring-offset"
                            :class="{'is-active': selectedNode === nodeKey(node), 'is-planned': !node.written}"
                            :aria-selected="selectedNode === nodeKey(node)"
                            data-fs-node-chip
                            @click="selectNode(nodeKey(node))"
                        >{{ nodeLabel(node) }}</button>
                        <button
                            v-if="!readOnly"
                            type="button"
                            role="option"
                            class="fs-node-chip fs-node-chip--add nb-ui-focus-ring-offset"
                            :class="{'is-active': selectedNode === NEW}"
                            :aria-selected="selectedNode === NEW"
                            data-fs-node-add
                            @click="startNewNode"
                        >
                            <span class="i-lucide-plus size-3.5" aria-hidden="true" />{{ text("timeline.drawer.addNode") }}
                        </button>
                        <span v-if="sortedNodes.length === 0 && readOnly" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("timeline.drawer.noNodes") }}</span>
                    </div>

                    <template v-if="nodeDraft !== null && (selectedNode === NEW ? !readOnly : currentNode !== null)">
                        <div v-if="currentNode !== null && !nodeEditable(currentNode)" class="fs-note" data-fs-node-derived>
                            <span class="i-lucide-info size-4 shrink-0 text-[var(--status-info)]" aria-hidden="true" />
                            <span class="min-w-0 flex-1">{{ text("timeline.drawer.derived") }}</span>
                            <Button v-if="currentNode.editableTarget.ownerKind === 'entry'" size="xs" variant="secondary" data-fs-open-source @click="emit('open-entry', currentNode.editableTarget.ownerId)">{{ text("timeline.drawer.openSource") }}</Button>
                        </div>
                        <Field v-if="selectedNode === NEW" :label="text('timeline.drawer.mount')" :description="beats.length === 0 ? text('timeline.drawer.noBeats') : ''" group>
                            <ChoiceGroup full-width :options="mountOptions" :model-value="nodeDraft.mount" :disabled="saving" data-fs-node-mount @update:model-value="(value) => updateNode({mount: value as 'beat' | 'outline'})" />
                        </Field>
                        <template v-if="selectedNode === NEW && nodeDraft.mount === 'beat'">
                            <Field :label="text('timeline.drawer.beat')">
                                <Select :options="beatOptions" :model-value="nodeDraft.beat === NONE ? '' : nodeDraft.beat" :disabled="saving" data-fs-node-beat @update:model-value="(value: string) => updateNode({beat: value, telling: beats.find((beat) => beat.id === value)?.told.find(isStoryTelling)?.id ?? NEW})" />
                            </Field>
                            <Field v-if="nodeDraft.beat !== NONE" :label="text('timeline.drawer.telling')">
                                <Select :options="tellingOptions" :model-value="nodeDraft.telling" :disabled="saving" data-fs-node-telling @update:model-value="(value: string) => updateNode({telling: value})" />
                            </Field>
                        </template>
                        <div class="grid grid-cols-2 items-start gap-3 max-[420px]:grid-cols-1">
                            <Field
                                v-if="selectedNode !== NEW || nodeNeedsChapter"
                                :label="text('timeline.drawer.chapter')"
                                :description="currentNode !== null && !nodeMovable(currentNode) && nodeEditable(currentNode) ? text('timeline.drawer.chapterLocked') : ''"
                            >
                                <div class="flex items-center gap-2">
                                    <NumberInput
                                        class="w-32"
                                        min="1"
                                        :max="String(Math.max(1, total))"
                                        :model-value="nodeDraft.chapter"
                                        :disabled="saving || readOnly || (currentNode !== null && !nodeMovable(currentNode))"
                                        :invalid="nodeChapterIndex === null"
                                        data-fs-node-chapter
                                        @update:model-value="(value: string) => updateNode({chapter: value})"
                                    />
                                    <span class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ text("timeline.drawer.chapterUnit") }}</span>
                                </div>
                            </Field>
                            <Field :label="text('timeline.drawer.role')">
                                <Select :options="roleOptions" :model-value="nodeDraft.role" :disabled="saving || readOnly || (currentNode !== null && !nodeEditable(currentNode))" data-fs-node-role @update:model-value="(value: string) => updateNode({role: value as Role})" />
                            </Field>
                        </div>
                        <Field :label="text('timeline.drawer.note')">
                            <Textarea :rows="3" :placeholder="text('timeline.drawer.notePlaceholder')" :model-value="nodeDraft.note" :disabled="saving || readOnly || (currentNode !== null && !nodeEditable(currentNode))" data-fs-node-note @update:model-value="(value: string) => updateNode({note: value})" />
                        </Field>
                        <div v-if="currentNode !== null" class="flex items-center justify-between gap-2">
                            <Button size="sm" variant="ghost" data-fs-open-chapter @click="emit('open-chapter', currentNode.chapter)">
                                <span class="i-lucide-arrow-up-right size-3.5" aria-hidden="true" />
                                <span>{{ text("timeline.drawer.openChapter") }}</span>
                            </Button>
                            <Button v-if="nodeEditable(currentNode) && !readOnly" size="sm" variant="danger-ghost" :disabled="saving" data-fs-delete-node @click="removeNode">{{ text("timeline.drawer.deleteNode") }}</Button>
                        </div>
                    </template>
                </div>
            </div>

            <footer class="flex shrink-0 items-center justify-between gap-2.5 border-t border-[var(--divider)] px-5 pb-[15px] pt-3">
                <Button v-if="!readOnly" size="sm" variant="danger-ghost" :disabled="saving" data-fs-delete @click="deleteOpen = true">{{ text("timeline.drawer.delete") }}</Button>
                <span v-else />
                <p role="alert" class="min-w-0 flex-1 truncate text-right text-[length:var(--text-xs)] text-[var(--status-danger)]" :title="error || undefined" data-fs-drawer-error>{{ error }}</p>
                <div class="flex shrink-0 items-center gap-2">
                    <Button size="sm" variant="secondary" :disabled="saving" data-fs-cancel @click="requestClose">{{ text("timeline.drawer.cancel") }}</Button>
                    <Button size="sm" :loading="saving" :disabled="!canSave" data-fs-save @click="save">{{ text("timeline.drawer.save") }}</Button>
                </div>
            </footer>
        </div>
    </SidePanel>

    <AlertDialog
        :open="deleteOpen"
        :title="text('timeline.drawer.deleteTitle', {name: row === null ? '' : nameOf(row.id)})"
        :description="text('timeline.drawer.deleteBody')"
        :confirm-label="text('timeline.drawer.deleteConfirm')"
        :run="removeForeshadow"
        @update:open="(value: boolean) => (deleteOpen = value)"
    />
    <AlertDialog
        :open="discardOpen"
        :title="text('timeline.drawer.discardTitle')"
        :confirm-label="text('timeline.drawer.discardConfirm')"
        :cancel-label="text('timeline.drawer.discardCancel')"
        @update:open="(value: boolean) => (discardOpen = value)"
        @confirm="emit('update:open', false)"
    />
</template>

<style scoped>
.fs-drill-card {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.fs-drill-card:hover {
    border-color: var(--border-strong);
    background: var(--bg-hover);
}
.fs-drill-icon {
    display: flex;
    width: 30px;
    height: 30px;
    flex: none;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
}
.fs-drill-count {
    display: inline-flex;
    min-width: 18px;
    height: 18px;
    align-items: center;
    justify-content: center;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}
.fs-subhead {
    display: flex;
    min-height: 30px;
    align-items: center;
    gap: 6px;
    padding-bottom: 8px;
    border-bottom: var(--border-w) solid var(--divider);
}
.fs-back {
    display: inline-flex;
    min-height: 28px;
    align-items: center;
    gap: 4px;
    margin-left: -6px;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.fs-back:hover,
.fs-back:focus-visible {
    background: var(--bg-hover);
    color: var(--text-main);
}
.fs-chip {
    display: inline-flex;
    max-width: 100%;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 4px 0 9px;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-size: var(--text-xs);
}
.fs-chip-x {
    display: inline-flex;
    width: 20px;
    height: 20px;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-inline);
    color: var(--text-muted);
}
.fs-chip-x:hover {
    color: var(--text-main);
}
.fs-node-chip {
    display: inline-flex;
    height: 28px;
    align-items: center;
    gap: 4px;
    padding: 0 10px;
    border: 1px solid var(--divider);
    border-radius: var(--radius-pill);
    background: var(--panel-surface);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.fs-node-chip:hover {
    border-color: var(--border-strong);
    color: var(--text-main);
}
.fs-node-chip.is-planned {
    border-style: dashed;
}
.fs-node-chip.is-active {
    border-color: var(--accent-main);
    background: var(--accent-bg);
    color: var(--accent-text);
}
.fs-node-chip--add {
    border-style: dashed;
}
.fs-note {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-panel);
    background: var(--status-info-bg);
    color: var(--text-main);
    font-size: var(--text-xs);
    line-height: 18px;
}
</style>
