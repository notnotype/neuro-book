<script setup lang="ts">
/**
 * 人物页的“目标”分页（docs/specs/plot/author-ui.md）：
 * 后端仍保留独立 `目标` 条目（已在默认条目树中 `hiddenInTree: true` 隐藏），此处以人物视角进行新建、编辑、状态推进、
 * 正式删除（墓碑删除，带对称冲突影响确认，可在改动记录还原），并提供右上「查看全部目标」快捷入口。
 */
import {computed, shallowRef} from "vue";

import type {EntryOp} from "@notnotype/nb-canon/schema";
import {AlertDialog, Badge, Button, FloatingWindow, DropdownMenu, Field, IconButton, Input, Select, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {EntryTabContext} from "nbook/plugins/canon/web/component-views";

import type {AuthorGoal} from "../../core/author/goals";
import {COMPONENT_IDS, ENTRY_TYPES} from "../../shared/declarations";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {chapterIndex, chapterLabel} from "../labels";
import {pagedNames} from "../page-shell";
import {usePlotText} from "../text";
import ReadFailure from "./ReadFailure.vue";

const props = defineProps<{
    context: EntryTabContext;
    reads: CanonReads;
    client: PlotAuthorClient;
    openAllGoals?: () => void;
}>();

const text = usePlotText();
const port = useText();

const showFinished = shallowRef(false);
type Page = AuthorOutputs["goals"];
const list = props.reads.useExternalList<{readonly position: EntryTabContext["position"]; readonly mode: "actual" | "planned"; readonly finished: boolean; readonly holder: string}, Page>(
    "goals",
    () => ({position: props.context.position, mode: props.context.mode, finished: showFinished.value, holder: props.context.entry}),
    (input, cursor, limit) => props.client.call("goals", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    50,
);
const chaptersRead = props.reads.useRead("chapters", () => ({}));
const chapters = computed(() => chapterIndex(chaptersRead.value?.data?.items));
const group = computed(() => (list.state.value?.items ?? []).find((item) => item.holder === props.context.entry) ?? null);
const goals = computed<readonly AuthorGoal[]>(() => group.value?.goals ?? []);
const names = computed(() => pagedNames(list.state.value));
const nameOf = (id: string): string => names.value[id]?.name ?? id;

const STATUS_KEYS = {active: "goals.status.active", blocked: "goals.status.blocked", achieved: "goals.status.achieved", abandoned: "goals.status.abandoned"} as const;
type GoalStatus = keyof typeof STATUS_KEYS;
const WEIGHT_KEYS = {major: "charGoals.weight.major", minor: "charGoals.weight.minor"} as const;
const LAYER_KEYS = {want: "charGoals.layer.want", need: "charGoals.layer.need"} as const;

const statusOptions = computed(() => (Object.keys(STATUS_KEYS) as GoalStatus[]).map((value) => ({value, label: port.t(text(STATUS_KEYS[value]))})));
const weightOptions = computed(() => (Object.keys(WEIGHT_KEYS) as (keyof typeof WEIGHT_KEYS)[]).map((value) => ({value, label: port.t(text(WEIGHT_KEYS[value]))})));
const layerOptions = computed(() => (Object.keys(LAYER_KEYS) as (keyof typeof LAYER_KEYS)[]).map((value) => ({value, label: port.t(text(LAYER_KEYS[value]))})));

const blockedReason = computed(() => {
    if (props.context.mode === "planned") return port.t(text("charGoals.plannedReadOnly"));
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canWrite = computed(() => blockedReason.value === "");

const statusTone = (status: string | null): "accent" | "warning" | "success" | "neutral" => {
    if (status === "active") return "accent";
    if (status === "blocked") return "warning";
    if (status === "achieved") return "success";
    return "neutral";
};

const statusLabel = (status: string | null): string => (status !== null && status in STATUS_KEYS ? port.t(text(STATUS_KEYS[status as GoalStatus])) : port.t(text("goals.status.active")));

/* ---------- 新建 / 编辑对话框 ---------- */

interface GoalDraft {
    readonly id: string | null;
    name: string;
    status: GoalStatus;
    weight: "major" | "minor";
    layer: "want" | "need";
    why: string;
    originalName: string;
    originalStatus: GoalStatus;
    originalWeight: "major" | "minor";
    originalLayer: "want" | "need";
    originalWhy: string;
    baseVersion: number;
}

const dialogOpen = shallowRef(false);
const draft = shallowRef<GoalDraft | null>(null);
const saving = shallowRef(false);
const formError = shallowRef("");
const goalWindow = shallowRef<{raise: () => void; confirmDiscard: () => Promise<boolean>} | null>(null);

/** 草稿与打开时的原值逐项比较：有差别才算有没保存的改动，关窗时先问“放弃没保存的修改？”。 */
const draftDirty = computed(() => {
    const d = draft.value;
    return d !== null && (d.name !== d.originalName || d.status !== d.originalStatus || d.weight !== d.originalWeight || d.layer !== d.originalLayer || d.why !== d.originalWhy);
});

/**
 * 窗口已开着时的再次打开（只用一个窗口编辑几个目标，FloatingWindow.md 的“一个对象一个窗口”）：先把窗口提到最上；
 * 同一个目标不换内容；换成别的目标前，草稿有改动就先问“放弃没保存的修改？”，答“不换”就留着。
 */
const mayReplace = async (id: string | null): Promise<boolean> => {
    if (!dialogOpen.value || draft.value === null) return true;
    goalWindow.value?.raise();
    if (draft.value.id === id) return false;
    return (await goalWindow.value?.confirmDiscard()) ?? true;
};

const openCreate = async (): Promise<void> => {
    if (!canWrite.value || !(await mayReplace(null))) return;
    formError.value = "";
    draft.value = {
        id: null,
        name: "",
        status: "active",
        weight: "major",
        layer: "want",
        why: "",
        originalName: "",
        originalStatus: "active",
        originalWeight: "major",
        originalLayer: "want",
        originalWhy: "",
        baseVersion: props.reads.version.value ?? props.context.version,
    };
    dialogOpen.value = true;
};

const openEdit = async (goal: AuthorGoal): Promise<void> => {
    if (!canWrite.value || !(await mayReplace(goal.id))) return;
    formError.value = "";
    const status: GoalStatus = goal.状态 !== null && goal.状态 in STATUS_KEYS ? (goal.状态 as GoalStatus) : "active";
    const weight: "major" | "minor" = goal.轻重 === "minor" ? "minor" : "major";
    const layer: "want" | "need" = goal.层次 === "need" ? "need" : "want";
    const why = goal.为什么 ?? "";
    draft.value = {
        id: goal.id,
        name: goal.name,
        status,
        weight,
        layer,
        why,
        originalName: goal.name,
        originalStatus: status,
        originalWeight: weight,
        originalLayer: layer,
        originalWhy: why,
        baseVersion: props.reads.version.value ?? props.context.version,
    };
    dialogOpen.value = true;
};

const saveGoal = async (): Promise<void> => {
    const current = draft.value;
    if (current === null || saving.value) return;
    const trimmed = current.name.trim();
    if (trimmed === "") {
        formError.value = port.t(text("charGoals.nameRequired"));
        return;
    }
    saving.value = true;
    formError.value = "";
    try {
        let ops: EntryOp[];
        let title: string;
        if (current.id === null) {
            const fields: Record<string, unknown> = {状态: current.status, 轻重: current.weight, 层次: current.layer};
            if (current.why.trim() !== "") fields["为什么"] = current.why.trim();
            ops = [{
                op: "create",
                id: "tmp:goal",
                entry: {
                    name: trimmed,
                    kind: ENTRY_TYPES.goal,
                    parent: props.context.entry,
                    components: [{type: COMPONENT_IDS.goal, fields}],
                },
            }];
            title = port.t(text("charGoals.createdTitle", {name: trimmed}));
        } else {
            ops = [];
            if (trimmed !== current.originalName) ops.push({op: "set", at: {entry: current.id, path: "entry.name"}, value: trimmed});
            if (current.status !== current.originalStatus) ops.push({op: "set", at: {entry: current.id, path: "goal.状态"}, value: current.status});
            if (current.weight !== current.originalWeight) ops.push({op: "set", at: {entry: current.id, path: "goal.轻重"}, value: current.weight});
            if (current.layer !== current.originalLayer) ops.push({op: "set", at: {entry: current.id, path: "goal.层次"}, value: current.layer});
            if (current.why.trim() !== current.originalWhy.trim()) ops.push({op: "set", at: {entry: current.id, path: "goal.为什么"}, value: current.why.trim() === "" ? null : current.why.trim()});
            if (ops.length === 0) {
                dialogOpen.value = false;
                return;
            }
            title = port.t(text("charGoals.updatedTitle", {name: trimmed}));
        }
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `char-goal-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title,
                ...(current.id === null ? {} : {baseVersion: current.baseVersion}),
                intent: "creative",
                position: props.context.position,
                ops,
            },
        });
        if (!res.ok) {
            formError.value = typeof res.failure.detail === "string" ? res.failure.detail : res.failure.code;
            return;
        }
        dialogOpen.value = false;
    } finally {
        saving.value = false;
    }
};

const quickStatus = async (goal: AuthorGoal, next: GoalStatus): Promise<void> => {
    if (!canWrite.value || saving.value || goal.状态 === next) return;
    saving.value = true;
    formError.value = "";
    try {
        const intent = props.context.position.kind === "initial" ? "creative" : "story";
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `char-goal-status-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: port.t(text("charGoals.statusTitle", {name: goal.name, status: statusLabel(next)})),
                baseVersion: props.reads.version.value ?? props.context.version,
                intent,
                position: props.context.position,
                ops: [{op: "set", at: {entry: goal.id, path: "goal.状态"}, value: next}],
            },
        });
        if (!res.ok) formError.value = typeof res.failure.detail === "string" ? res.failure.detail : res.failure.code;
    } finally {
        saving.value = false;
    }
};

/* ---------- 删除目标（含对称冲突影响确认，墓碑删除可还原） ---------- */

const deleting = shallowRef<AuthorGoal | null>(null);
const deleteOpen = computed({
    get: () => deleting.value !== null,
    set: (value: boolean) => { if (!value) deleting.value = null; },
});
const deleteDescription = computed(() => {
    const target = deleting.value;
    if (target === null) return "";
    const conflicts = target.conflicts;
    if (conflicts.length === 0) return port.t(text("charGoals.deleteDescription", {name: target.name}));
    const listText = conflicts.map((c) => nameOf(c.id)).join(port.t(text("fmt.list")));
    return port.t(text("charGoals.deleteWithConflicts", {name: target.name, count: conflicts.length, conflicts: listText}));
});

/** AlertDialog 的 run：成功 resolve null，失败把原因交回写在框里；确认框里没有 formError 的位置。 */
const confirmDelete = async (): Promise<string | null> => {
    const target = deleting.value;
    if (target === null || saving.value) return null;
    saving.value = true;
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `char-goal-del-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: port.t(text("charGoals.deletedTitle", {name: target.name})),
                baseVersion: props.reads.version.value ?? props.context.version,
                intent: "creative",
                position: props.context.position,
                ops: [{op: "delete", entry: target.id}],
            },
        });
        if (!res.ok) return typeof res.failure.detail === "string" ? res.failure.detail : res.failure.code;
        return null;
    } finally {
        saving.value = false;
    }
};

const rowMenu = (goal: AuthorGoal) => {
    const ro = !canWrite.value;
    const title = ro ? blockedReason.value : undefined;
    return [
        {id: "edit", label: port.t(text("charGoals.edit")), disabled: ro, ...(title === undefined ? {} : {title})},
        {id: "open", label: port.t(text("charGoals.openEntry"))},
        ...(goal.状态 !== "active" ? [{id: "status:active", label: port.t(text("charGoals.markAs", {status: statusLabel("active")})), disabled: ro, ...(title === undefined ? {} : {title})}] : []),
        ...(goal.状态 !== "blocked" ? [{id: "status:blocked", label: port.t(text("charGoals.markAs", {status: statusLabel("blocked")})), disabled: ro, ...(title === undefined ? {} : {title})}] : []),
        ...(goal.状态 !== "achieved" ? [{id: "status:achieved", label: port.t(text("charGoals.markAs", {status: statusLabel("achieved")})), disabled: ro, ...(title === undefined ? {} : {title})}] : []),
        ...(goal.状态 !== "abandoned" ? [{id: "status:abandoned", label: port.t(text("charGoals.markAs", {status: statusLabel("abandoned")})), disabled: ro, ...(title === undefined ? {} : {title})}] : []),
        {id: "delete", label: port.t(text("charGoals.delete")), tone: "danger" as const, disabled: ro, ...(title === undefined ? {} : {title})},
    ];
};

const onRowAction = (goal: AuthorGoal, action: string): void => {
    if (action === "edit") void openEdit(goal);
    else if (action === "open") props.context.open({kind: "entry", id: goal.id});
    else if (action === "delete") deleting.value = goal;
    else if (action.startsWith("status:")) void quickStatus(goal, action.slice("status:".length) as GoalStatus);
};
</script>

<template>
    <div class="flex flex-col gap-4 text-[length:var(--text-sm)]" data-character-goals-tab>
        <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="secondary" :disabled="!canWrite" :title="blockedReason || undefined" data-char-goal-add @click="void openCreate()">
                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                    {{ text("charGoals.add") }}
                </Button>
                <label class="flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    <Switch size="sm" :model-value="showFinished" :aria-label="text('goals.finished')" @update:model-value="(value: boolean) => (showFinished = value)" />
                    {{ text("goals.finished") }}
                </label>
            </div>
            <Button v-if="props.openAllGoals !== undefined" size="sm" variant="ghost" data-char-goal-all @click="props.openAllGoals()">
                {{ text("charGoals.viewAll") }}
            </Button>
        </div>

        <p v-if="formError !== '' && !dialogOpen" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ formError }}</p>
        <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[var(--text-muted)]">{{ text("page.loading") }}</p>
        <template v-else-if="list.state.value.data !== undefined">
            <p v-if="goals.length === 0" class="text-[var(--text-muted)]" data-char-goals-empty>{{ text("charGoals.empty") }}</p>
            <ul v-else class="divide-y divide-[var(--divider)] border-y border-[var(--divider)]">
                <li v-for="goal in goals" :key="goal.id" class="flex flex-col gap-1 py-2.5" :data-char-goal="goal.id">
                    <div class="flex items-center gap-2">
                        <Badge size="sm" :tone="statusTone(goal.状态)" class="shrink-0">{{ statusLabel(goal.状态) }}</Badge>
                        <button type="button" class="min-w-0 truncate text-left font-medium text-[var(--text-main)] hover:underline nb-ui-focus-ring" @click="canWrite ? void openEdit(goal) : props.context.open({kind: 'entry', id: goal.id})">{{ goal.name }}</button>
                        <Badge v-if="goal.隐秘 !== null" size="sm" tone="neutral" class="shrink-0">{{ text("goals.hidden") }}</Badge>
                        <span v-if="goal.轻重 === 'minor'" class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("charGoals.weight.minor") }}</span>
                        <span v-if="goal.层次 === 'need'" class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("charGoals.layer.need") }}</span>
                        <span class="ml-auto flex shrink-0 items-center gap-1.5 tabular-nums text-[length:var(--text-xs)] text-[var(--text-muted)]">
                            <span v-if="goal.stalled" class="text-[var(--status-warning)]">{{ text("goals.quiet", {count: goal.quiet ?? 0}) }}</span>
                            <span v-else-if="goal.last !== null">{{ text("goals.moved", {chapter: chapterLabel(goal.last.chapter, chapters, text)}) }}</span>
                            <DropdownMenu :items="rowMenu(goal)" @select="(action: string) => onRowAction(goal, action)">
                                <IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="text('charGoals.more', {name: goal.name})" :data-char-goal-more="goal.id" />
                            </DropdownMenu>
                        </span>
                    </div>
                    <p v-if="goal.为什么" class="text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ goal.为什么 }}</p>
                    <div v-if="goal.conflicts.length > 0" class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]" data-char-goal-conflicts>
                        <span class="text-[var(--text-muted)]">{{ text("goals.conflicts") }}</span>
                        <button v-for="conflict in goal.conflicts" :key="conflict.id" type="button" class="text-[var(--accent-main)] hover:underline" @click="props.context.open({kind: 'entry', id: conflict.id})">{{ nameOf(conflict.id) }}</button>
                    </div>
                    <div v-if="goal.基于.length > 0" class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        <span class="text-[var(--text-muted)]">{{ text("goals.basedOn") }}</span>
                        <button v-for="pt in goal.基于" :key="pt" type="button" class="text-[var(--accent-main)] hover:underline" @click="props.context.open({kind: 'entry', id: pt})">{{ nameOf(pt) }}</button>
                    </div>
                </li>
            </ul>
        </template>
        <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
        <ReadFailure v-if="list.state.value?.error" :failure="list.state.value.error" @retry="props.reads.retry()" />

        <FloatingWindow
            v-if="draft !== null"
            ref="goalWindow"
            :open="dialogOpen"
            size="sm"
            :title="text(draft.id === null ? 'charGoals.createTitle' : 'charGoals.editTitle')"
            show-cancel
            :confirm-label="text('charGoals.save')"
            :busy="saving"
            :dirty="draftDirty"
            data-char-goal-dialog
            @update:open="(value: boolean) => (dialogOpen = value)"
            @confirm="saveGoal"
        >
            <div class="flex flex-col gap-3">
                <Field :label="text('charGoals.nameLabel')">
                    <Input :model-value="draft.name" :placeholder="text('charGoals.namePlaceholder')" data-char-goal-name @update:model-value="(value: string) => (draft = {...draft!, name: value})" />
                </Field>
                <div class="grid grid-cols-3 gap-2">
                    <Field :label="text('charGoals.statusLabel')">
                        <Select size="sm" :options="statusOptions" :model-value="draft.status" @update:model-value="(value: string) => (draft = {...draft!, status: value as GoalStatus})" />
                    </Field>
                    <Field :label="text('charGoals.weightLabel')">
                        <Select size="sm" :options="weightOptions" :model-value="draft.weight" @update:model-value="(value: string) => (draft = {...draft!, weight: value as 'major' | 'minor'})" />
                    </Field>
                    <Field :label="text('charGoals.layerLabel')">
                        <Select size="sm" :options="layerOptions" :model-value="draft.layer" @update:model-value="(value: string) => (draft = {...draft!, layer: value as 'want' | 'need'})" />
                    </Field>
                </div>
                <Field :label="text('charGoals.whyLabel')">
                    <Input :model-value="draft.why" :placeholder="text('charGoals.whyPlaceholder')" @update:model-value="(value: string) => (draft = {...draft!, why: value})" />
                </Field>
                <p v-if="formError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ formError }}</p>
            </div>
        </FloatingWindow>

        <AlertDialog
            v-model:open="deleteOpen"
            :title="text('charGoals.deleteTitle')"
            :description="deleteDescription"
            :confirm-label="text('charGoals.deleteConfirm')"
            :cancel-label="text('charGoals.cancel')"
            :run="confirmDelete"
            data-char-goal-delete-dialog
        />
    </div>
</template>
