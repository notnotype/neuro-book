<script setup lang="ts">
/**
 * 目标表全局页（docs/specs/plot/author-ui.md 输出 16）：
 * 经命令 `nbook.plot.open-goals` 或人物页「目标」分页右上入口打开。
 * 按主要角色分组列出进行/受挫目标（含隐秘标记、对称冲突、前提知识点与动过章数），支持“也列达成与放弃的”开关、
 * 按持有者筛选、`+ 新建目标` 对话框与快照绑定的锚定浮层就地编辑。
 */
import {computed, shallowRef} from "vue";

import type {EntryOp} from "@notnotype/nb-canon/schema";
import {Button, FloatingWindow, Field, Input, Popover, Select, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorGoal} from "../../core/author/goals";
import type {GoalStatus} from "../../core/goals";
import {COMPONENT_IDS, ENTRY_TYPES} from "../../shared/declarations";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {chapterIndex} from "../labels";
import {pagedNames} from "../page-shell";
import type {GoalsPageState} from "../pages";
import {usePlotText} from "../text";
import {formatCanonFailure, useBoundPopover} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";
import GoalGroup from "./GoalGroup.vue";
import ReadFailure from "./ReadFailure.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: GoalsPageState;
    open: (id: string) => void;
}>();

const text = usePlotText();
const port = useText();
const state = props.state;
const PageHead = props.reads.PageHead;
const position = props.reads.usePosition(() => state.position);
const chaptersRead = props.reads.useRead("chapters", () => ({}));
const chapters = computed(() => chapterIndex(chaptersRead.value?.data?.items));
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["goals"];
const list = props.reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly finished: boolean}, Page>(
    "goals",
    () => (position.value === null ? null : {position: position.value.position, mode: mode.value, finished: state.finished}),
    (input, cursor, limit) => props.client.call("goals", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    50,
);
const data = computed(() => list.state.value?.data);
const allGroups = computed(() => list.state.value?.items ?? []);
const names = computed(() => pagedNames(list.state.value));
const nameOf = (id: string): string => names.value[id]?.name ?? id;
const ALL = "all";
const holders = computed(() => [{value: ALL, label: text("goals.all")}, ...allGroups.value.map((group) => ({value: group.holder, label: nameOf(group.holder)}))]);
const holder = computed(() => (state.holder !== null && allGroups.value.some((group) => group.holder === state.holder) ? state.holder : null));
const groups = computed(() => allGroups.value.filter((group) => holder.value === null || group.holder === holder.value));
const collapsed = (id: string): boolean => state.collapsed.includes(id);
const toggle = (id: string): void => {
    state.collapsed = collapsed(id) ? state.collapsed.filter((item) => item !== id) : [...state.collapsed, id];
};
const failure = computed(() => list.state.value?.error ?? null);

const blockedReason = computed(() => {
    if (state.planned) return text("charGoals.plannedReadOnly");
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canWrite = computed(() => blockedReason.value === "");

const statusOptions = computed(() => (["active", "blocked", "achieved", "abandoned"] as const).map((value) => ({value, label: text(`goals.status.${value}`)})));
const weightOptions = computed(() => (["major", "minor"] as const).map((value) => ({value, label: text(`charGoals.weight.${value}`)})));
const layerOptions = computed(() => (["want", "need"] as const).map((value) => ({value, label: text(`charGoals.layer.${value}`)})));

const currentSnapshot = computed<PopoverSnapshot | null>(() => {
    const stamp = data.value;
    if (stamp === undefined || position.value === null) return null;
    return {
        version: stamp.version,
        inputDigest: stamp.inputDigest,
        line: stamp.line,
        position: state.position,
        mode: mode.value,
    };
});

/* ---------- 锚定编辑浮层 ---------- */
const popover = useBoundPopover<AuthorGoal>(
    () => currentSnapshot.value,
    (target) => allGroups.value.some((g) => g.goals.some((item) => item.id === target.id)),
);
const editName = shallowRef("");
const editStatus = shallowRef<GoalStatus>("active");
const editWeight = shallowRef<"major" | "minor">("major");
const editLayer = shallowRef<"want" | "need">("want");
const editWhy = shallowRef("");
const editError = shallowRef("");

const openEditGoal = (goal: AuthorGoal, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    editName.value = goal.name;
    editStatus.value = goal.状态 ?? "active";
    editWeight.value = goal.轻重 ?? "major";
    editLayer.value = goal.层次 ?? "want";
    editWhy.value = goal.为什么 ?? "";
    editError.value = "";
    popover.show(goal, anchor, snap);
};
const recheckPopover = (): void => {
    const snap = currentSnapshot.value;
    const prev = popover.target.value;
    if (snap === null || prev === null) return;
    const found = allGroups.value.flatMap((g) => g.goals).find((item) => item.id === prev.id);
    if (found === undefined) {
        popover.close();
        return;
    }
    popover.rebind(snap, found);
    editName.value = found.name;
    editStatus.value = found.状态 ?? "active";
    editWeight.value = found.轻重 ?? "major";
    editLayer.value = found.层次 ?? "want";
    editWhy.value = found.为什么 ?? "";
};
const saveEditGoal = async (): Promise<void> => {
    const target = popover.target.value;
    if (target === null || !canWrite.value || popover.saving.value || popover.stale.value) return;
    const trimmed = editName.value.trim();
    if (trimmed === "") {
        editError.value = text("charGoals.nameRequired");
        return;
    }
    const ops: EntryOp[] = [];
    if (trimmed !== target.name) ops.push({op: "set", at: {entry: target.id, path: "entry.name"}, value: trimmed});
    if (editStatus.value !== (target.状态 ?? "active")) ops.push({op: "set", at: {entry: target.id, path: "goal.状态"}, value: editStatus.value});
    if (editWeight.value !== (target.轻重 ?? "major")) ops.push({op: "set", at: {entry: target.id, path: "goal.轻重"}, value: editWeight.value});
    if (editLayer.value !== (target.层次 ?? "want")) ops.push({op: "set", at: {entry: target.id, path: "goal.层次"}, value: editLayer.value});
    if (editWhy.value.trim() !== (target.为什么 ?? "").trim()) ops.push({op: "set", at: {entry: target.id, path: "goal.为什么"}, value: editWhy.value.trim() === "" ? null : editWhy.value.trim()});
    if (ops.length === 0) {
        popover.close();
        return;
    }
    popover.saving.value = true;
    editError.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `goals-edit-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("charGoals.updatedTitle", {name: trimmed}),
                ...(popover.snapshot.value === null ? {} : {baseVersion: popover.snapshot.value.version}),
                intent: "creative",
                position: position.value?.position ?? {kind: "initial"},
                ops,
            },
        });
        if (!res.ok) {
            editError.value = formatCanonFailure(res.failure);
            return;
        }
        popover.close();
    } finally {
        popover.saving.value = false;
    }
};

/* ---------- 新建目标窗口 ---------- */
const createOpen = shallowRef(false);
const createSaving = shallowRef(false);
const createError = shallowRef("");
const createHolder = shallowRef("");
const createName = shallowRef("");
const createWeight = shallowRef<"major" | "minor">("major");
const createLayer = shallowRef<"want" | "need">("want");
const createWhy = shallowRef("");
const createHolderInitial = shallowRef("");
const createWindow = shallowRef<{raise: () => void} | null>(null);
const holderCandidates = shallowRef<readonly {readonly id: string; readonly name: string}[]>([]);

/** 与打开时的初值比较：改过任一项就算有没保存的改动，关窗先问“放弃没保存的修改？”。 */
const createDirty = computed(
    () => createName.value !== "" || createWhy.value !== "" || createWeight.value !== "major" || createLayer.value !== "want" || createHolder.value !== createHolderInitial.value,
);

const openCreate = async (): Promise<void> => {
    if (!canWrite.value) return;
    if (createOpen.value) {
        createWindow.value?.raise();
        return;
    }
    createName.value = "";
    createWeight.value = "major";
    createLayer.value = "want";
    createWhy.value = "";
    createError.value = "";
    createOpen.value = true;
    const res = await props.client.canonRead("findEntries", {
        query: "",
        kinds: [ENTRY_TYPES.person, ENTRY_TYPES.organization],
        limit: 200,
        ...(position.value === null ? {} : {position: position.value.position}),
    });
    if (res.ok) {
        holderCandidates.value = res.value.items.map((item) => ({id: item.id, name: item.name}));
        createHolder.value = holder.value ?? holderCandidates.value[0]?.id ?? "";
        createHolderInitial.value = createHolder.value;
    }
};
const holderSelectOptions = computed(() => holderCandidates.value.map((c) => ({value: c.id, label: c.name})));
const submitCreate = async (): Promise<void> => {
    if (createSaving.value || !canWrite.value) return;
    const trimmed = createName.value.trim();
    if (trimmed === "" || createHolder.value === "") {
        createError.value = text("charGoals.nameRequired");
        return;
    }
    createSaving.value = true;
    createError.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `goals-create-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("charGoals.createdTitle", {name: trimmed}),
                intent: "creative",
                position: position.value?.position ?? {kind: "initial"},
                ops: [{
                    op: "create",
                    id: "tmp:goal",
                    entry: {
                        name: trimmed,
                        kind: ENTRY_TYPES.goal,
                        parent: createHolder.value,
                        components: [{
                            type: COMPONENT_IDS.goal,
                            fields: {
                                状态: "active",
                                轻重: createWeight.value,
                                层次: createLayer.value,
                                为什么: createWhy.value.trim() === "" ? null : createWhy.value.trim(),
                                基于: [],
                                冲突: [],
                                后继: null,
                                隐秘: null,
                            },
                        }],
                    },
                }],
            },
        });
        if (!res.ok) {
            createError.value = formatCanonFailure(res.failure);
            return;
        }
        createOpen.value = false;
    } finally {
        createSaving.value = false;
    }
};
</script>

<template>
    <div class="min-h-full" data-plot-page="goals">
        <PageHead :title="text('editorPages.goals.title')" :position="state.position" :planned="state.planned" @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
        <div class="mx-auto max-w-[760px] px-8 py-5 max-[480px]:px-4">
            <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
            <template v-else>
                <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                <template v-else-if="list.state.value.data !== undefined">
                    <div class="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
                        <div class="flex min-w-0 max-w-full flex-wrap items-center gap-3">
                            <Select class="w-48 min-w-0 max-w-full" size="sm" :aria-label="text('goals.holderLabel')" :options="holders" :model-value="holder ?? ALL" @update:model-value="(value: string) => (state.holder = value === ALL ? null : value)" />
                            <label class="flex min-w-0 flex-wrap items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                <Switch size="sm" :model-value="state.finished" :aria-label="text('goals.finished')" @update:model-value="(value: boolean) => (state.finished = value)" />{{ text("goals.finished") }}
                            </label>
                        </div>
                        <Button size="sm" variant="secondary" :disabled="!canWrite" :title="blockedReason || undefined" data-goals-create @click="openCreate">
                            <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                            <span>{{ text("goals.add") }}</span>
                        </Button>
                    </div>
                    <p v-if="groups.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("goals.empty") }}</p>
                    <section v-for="group in groups" :key="group.holder" class="mb-6" data-goal-group>
                        <h2 class="flex items-center gap-2 text-[length:var(--text-md)] font-semibold">
                            <button type="button" class="i-lucide-chevron-down size-4 text-[var(--text-muted)] transition-transform motion-reduce:transition-none" :class="collapsed(group.holder) ? '-rotate-90' : ''" :aria-expanded="!collapsed(group.holder)" :aria-label="text(collapsed(group.holder) ? 'goals.expand' : 'goals.collapse', {name: nameOf(group.holder)})" @click="toggle(group.holder)" />
                            <button type="button" class="text-[var(--accent-main)] hover:underline nb-ui-focus-ring" @click="props.open(group.holder)">{{ nameOf(group.holder) }}</button>
                        </h2>
                        <GoalGroup v-if="!collapsed(group.holder)" class="mt-2" :goals="group.goals" :attitudes="group.attitudes" :names="names" :chapters="chapters" interactive @open="props.open" @edit-goal="openEditGoal" />
                    </section>
                    <Button v-if="list.state.value.more" size="sm" variant="ghost" @click="list.more()">{{ text("page.moreUnknown") }}</Button>
                </template>
                <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
                <ReadFailure v-if="failure !== null" class="mt-4" :failure="failure" @retry="props.reads.retry()" />
            </template>
        </div>

        <Popover
            :open="popover.open.value && popover.target.value !== null"
            :anchor="popover.anchor.value"
            side="bottom"
            align="end"
            :label="text('charGoals.editTitle')"
            content-class="w-80 select-text"
            @update:open="(v: boolean) => { if (!v && !popover.saving.value) popover.close(); }"
        >
            <div v-if="popover.target.value !== null" class="flex flex-col gap-3 text-[length:var(--text-xs)]" data-goal-popover>
                <p class="text-[length:var(--text-sm)] font-medium text-[var(--text-main)]">{{ text("charGoals.editTitle") }}</p>
                <div v-if="popover.stale.value" role="status" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--status-warning)]">
                    <span>{{ text("decisions.staleNotice") }}</span>
                    <Button size="sm" variant="ghost" @click="recheckPopover">{{ text("decisions.recheck") }}</Button>
                </div>
                <p v-if="!canWrite" role="status" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]">{{ blockedReason }}</p>
                <Field :label="text('charGoals.nameLabel')">
                    <Input size="sm" :disabled="!canWrite || popover.saving.value" :model-value="editName" data-goal-edit-name @update:model-value="(v: string) => (editName = v)" />
                </Field>
                <div class="grid grid-cols-3 gap-2">
                    <Field :label="text('charGoals.statusLabel')">
                        <Select size="sm" :disabled="!canWrite || popover.saving.value" :options="statusOptions" :model-value="editStatus" data-goal-edit-status @update:model-value="(v: string) => (editStatus = v as GoalStatus)" />
                    </Field>
                    <Field :label="text('charGoals.weightLabel')">
                        <Select size="sm" :disabled="!canWrite || popover.saving.value" :options="weightOptions" :model-value="editWeight" @update:model-value="(v: string) => (editWeight = v as 'major' | 'minor')" />
                    </Field>
                    <Field :label="text('charGoals.layerLabel')">
                        <Select size="sm" :disabled="!canWrite || popover.saving.value" :options="layerOptions" :model-value="editLayer" @update:model-value="(v: string) => (editLayer = v as 'want' | 'need')" />
                    </Field>
                </div>
                <Field :label="text('charGoals.whyLabel')">
                    <Input size="sm" :disabled="!canWrite || popover.saving.value" :placeholder="text('charGoals.whyPlaceholder')" :model-value="editWhy" @update:model-value="(v: string) => (editWhy = v)" />
                </Field>
                <p v-if="editError !== ''" role="alert" class="text-[var(--status-danger)]">{{ editError }}</p>
                <div class="flex items-center justify-end gap-1.5">
                    <Button size="sm" variant="ghost" :disabled="popover.saving.value" @click="popover.close()">{{ text("charGoals.cancel") }}</Button>
                    <Button size="sm" :disabled="!canWrite || popover.saving.value || popover.stale.value" data-goal-edit-save @click="saveEditGoal">{{ text("charGoals.save") }}</Button>
                </div>
            </div>
        </Popover>

        <FloatingWindow ref="createWindow" :open="createOpen" size="md" :title="text('charGoals.createTitle')" :busy="createSaving" :dirty="createDirty" @update:open="(v: boolean) => (createOpen = v)">
            <div class="flex flex-col gap-3 text-[length:var(--text-sm)]" data-goals-create-dialog>
                <Field :label="text('goals.holderSelectLabel')">
                    <Select size="sm" :disabled="createSaving" :options="holderSelectOptions" :model-value="createHolder" data-goals-create-holder @update:model-value="(v: string) => (createHolder = v)" />
                </Field>
                <Field :label="text('charGoals.nameLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('charGoals.namePlaceholder')" :model-value="createName" data-goals-create-name @update:model-value="(v: string) => (createName = v)" />
                </Field>
                <div class="grid grid-cols-2 gap-2">
                    <Field :label="text('charGoals.weightLabel')">
                        <Select size="sm" :disabled="createSaving" :options="weightOptions" :model-value="createWeight" @update:model-value="(v: string) => (createWeight = v as 'major' | 'minor')" />
                    </Field>
                    <Field :label="text('charGoals.layerLabel')">
                        <Select size="sm" :disabled="createSaving" :options="layerOptions" :model-value="createLayer" @update:model-value="(v: string) => (createLayer = v as 'want' | 'need')" />
                    </Field>
                </div>
                <Field :label="text('charGoals.whyLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('charGoals.whyPlaceholder')" :model-value="createWhy" @update:model-value="(v: string) => (createWhy = v)" />
                </Field>
                <p v-if="createError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ createError }}</p>
            </div>
            <template #footer="{cancel}">
                <Button variant="ghost" :disabled="createSaving" @click="cancel()">{{ text("charGoals.cancel") }}</Button>
                <Button :disabled="createSaving || createHolder === ''" data-goals-create-submit @click="submitCreate">{{ text("charGoals.save") }}</Button>
            </template>
        </FloatingWindow>
    </div>
</template>
