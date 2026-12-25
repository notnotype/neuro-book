<script setup lang="ts">
/**
 * 待定与约束的锚定处理浮层（docs/specs/plot/author-ui.md 输出 14–15；canon/revisions.md 输出 21）：
 * - 自由修改（无需作者来源）：编辑待定问题（`text`/`due`/`candidates`）；
 * - 受保护转换（需勾选作者确认，携带 `authorConfirm: {previewVersion}` 经宿主进程内临时密钥轻量签发）：
 *   `pending → decided`（拍板定稿）、`pending → dropped`（放弃）、`decided` `edit`（修改已定约束）、
 *   `decided/dropped → pending`（重开为待定）、`decided → superseded`（同次原子创建新已定决策并取代旧决策）。
 * - 绝不改写决策的 `source` 字段（由内核在验签后写入）；遇到版本漂移或 `version-conflict` / `author-source-required`
 *   时重置勾选并提示重新核对。
 */
import {computed, shallowRef, watch} from "vue";

import type {ChapterItem, Decision} from "@notnotype/nb-canon/schema";
import {Button, Checkbox, Field, Input, Popover, SegmentedControl, Select} from "@notnotype/nb-ui/components";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorDecisionItem} from "../../core/author/decisions";
import type {PlotAuthorClient} from "../author";
import {usePlotText} from "../text";
import {cloneJson, rebuildAndPublish, writeFailureText} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";

export type DecisionAction = "edit-pending" | "decide" | "drop" | "edit-decided" | "reopen" | "supersede";

export interface DecisionPopoverTarget {
    readonly item: AuthorDecisionItem;
    readonly initialAction?: DecisionAction;
}

const props = defineProps<{
    open: boolean;
    anchor: HTMLElement | null;
    target: DecisionPopoverTarget | null;
    snapshot: PopoverSnapshot | null;
    stale: boolean;
    blockedReason: string;
    chapters: readonly ChapterItem[];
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

const action = shallowRef<DecisionAction>("decide");
const saving = shallowRef(false);
const error = shallowRef("");
const confirmed = shallowRef(false);
const confirmStale = shallowRef(false);

const editText = shallowRef("");
const editDue = shallowRef(NONE);
const editCandidates = shallowRef("");
const chosenGroup = shallowRef(NONE);
const conclusion = shallowRef("");
const reason = shallowRef("");
const risks = shallowRef("");
const constraints = shallowRef("");
const newText = shallowRef("");
const newConclusion = shallowRef("");

const setSaving = (value: boolean): void => {
    saving.value = value;
    emit("saving", value);
};

const availableActions = computed<{value: DecisionAction; label: string}[]>(() => {
    const status = props.target?.item.status;
    if (status === "pending") {
        return [
            {value: "decide", label: text("decisions.actionDecide")},
            {value: "edit-pending", label: text("decisions.actionEdit")},
            {value: "drop", label: text("decisions.actionDrop")},
        ];
    }
    if (status === "decided") {
        return [
            {value: "edit-decided", label: text("decisions.actionEdit")},
            {value: "supersede", label: text("decisions.actionSupersede")},
            {value: "reopen", label: text("decisions.actionReopen")},
        ];
    }
    if (status === "dropped") {
        return [{value: "reopen", label: text("decisions.actionReopen")}];
    }
    return [];
});

const needsAuthorConfirm = computed(() => action.value !== "edit-pending");
/** 勾选框写的是这一次要做的事，不是一句通用的“我确认”。 */
const CONFIRM_TEXTS = {
    decide: "decisions.confirmDecide",
    "edit-decided": "decisions.confirmEditDecided",
    drop: "decisions.confirmDrop",
    reopen: "decisions.confirmReopen",
    supersede: "decisions.confirmSupersede",
} as const;
const confirmLabel = computed(() => (action.value === "edit-pending" ? "" : text(CONFIRM_TEXTS[action.value])));
const hasGroups = computed(() => (props.target?.item.groups.length ?? 0) > 0);
const groupOptions = computed(() => [
    {value: NONE, label: text("decisions.chosenGroupRequired")},
    ...(props.target?.item.groups ?? []).map((g) => ({value: g.id, label: text("decisions.groupBeats", {label: g.label, count: g.changes.length})})),
]);
const readOnly = computed(() => props.blockedReason !== "");
const isStale = computed(() => props.stale || confirmStale.value);
/** 提交按钮为什么点不了；没停用（或正在保存）时为空。 */
const submitBlocked = computed(() => {
    if (readOnly.value) return props.blockedReason;
    if (isStale.value) return text("decisions.recheckFirst");
    return needsAuthorConfirm.value && !confirmed.value ? text("decisions.confirmFirst") : "";
});

const syncFromTarget = (): void => {
    error.value = "";
    confirmed.value = false;
    confirmStale.value = false;
    const target = props.target;
    if (target === null) return;
    const item = target.item;
    const allowed = availableActions.value.map((opt) => opt.value);
    action.value = target.initialAction !== undefined && allowed.includes(target.initialAction)
        ? target.initialAction
        : (allowed[0] ?? "edit-pending");
    editText.value = item.text;
    editDue.value = item.due ?? NONE;
    editCandidates.value = item.candidates.join("\n");
    chosenGroup.value = item.chosen ?? item.groups[0]?.id ?? NONE;
    conclusion.value = item.conclusion ?? item.suggestion?.conclusion ?? "";
    reason.value = item.reason ?? item.suggestion?.reason ?? "";
    risks.value = item.risks ?? "";
    constraints.value = item.constraints.join("\n");
    newText.value = item.text;
    newConclusion.value = "";
};

watch(
    () => (props.open && props.target !== null ? `${props.target.item.id}:${props.target.initialAction ?? ""}` : null),
    (key, prev) => {
        if (key !== null && key !== prev) syncFromTarget();
    },
    {immediate: true},
);

watch(() => props.stale, (value) => {
    if (value && needsAuthorConfirm.value) {
        confirmed.value = false;
        confirmStale.value = true;
    }
});

watch(action, () => {
    confirmed.value = false;
    error.value = "";
});

const dueOptions = computed(() => [
    {value: NONE, label: text("decisions.dueNone")},
    ...props.chapters.map((ch) => ({value: ch.id, label: ch.title ? `${text("chapter.of", {index: ch.index})} · ${ch.title}` : text("chapter.of", {index: ch.index})})),
]);

const splitLines = (raw: string): string[] => raw.split("\n").map((line) => line.trim()).filter(Boolean);

const handleRecheck = (): void => {
    confirmStale.value = false;
    confirmed.value = false;
    error.value = "";
    emit("recheck");
};

const submit = async (): Promise<void> => {
    if (props.target === null || saving.value || readOnly.value || isStale.value) return;
    if (needsAuthorConfirm.value && !confirmed.value) return;
    const item = props.target.item;
    const previewVersion = props.snapshot?.version ?? props.reads.version.value;
    if (previewVersion === null) return;

    const currentAction = action.value;
    if (currentAction === "edit-pending" && editText.value.trim() === "") {
        error.value = text("decisions.textRequired");
        return;
    }
    if ((currentAction === "decide" || currentAction === "edit-decided") && conclusion.value.trim() === "") {
        error.value = text("decisions.conclusionRequired");
        return;
    }
    if (currentAction === "decide" && hasGroups.value && chosenGroup.value === NONE) {
        error.value = text("decisions.chosenGroupRequired");
        return;
    }
    if (currentAction === "supersede" && (newText.value.trim() === "" || newConclusion.value.trim() === "")) {
        error.value = text(newText.value.trim() === "" ? "decisions.textRequired" : "decisions.conclusionRequired");
        return;
    }

    const short = item.text.slice(0, 24);
    const titleKey =
        currentAction === "edit-pending" ? "decisions.updatedTitle"
            : currentAction === "decide" ? "decisions.decidedTitle"
                : currentAction === "edit-decided" ? "decisions.editedDecidedTitle"
                    : currentAction === "drop" ? "decisions.droppedTitle"
                        : currentAction === "reopen" ? "decisions.reopenedTitle"
                            : "decisions.supersededTitle";

    setSaving(true);
    error.value = "";
    try {
        const res = await rebuildAndPublish<Decision>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "decision", id: item.id},
            title: text(titleKey, {text: short}),
            what: "creative",
            ...(needsAuthorConfirm.value ? {authorConfirm: {previewVersion}} : {}),
            checkBaseline: (latest) => latest.status === item.status,
            apply: (latest) => {
                const next = cloneJson(latest);
                if (currentAction === "edit-pending") {
                    next.text = editText.value.trim();
                    if (editDue.value === NONE) delete next.due;
                    else next.due = editDue.value;
                    // 带 groups（几组设想拍）的决策候选只读，不写 candidates（内核拒收同时写 candidates 与 groups）。
                    if (latest.groups === undefined || latest.groups.length === 0) {
                        const cands = splitLines(editCandidates.value);
                        if (cands.length === 0) delete next.candidates;
                        else next.candidates = cands;
                    }
                    return {after: next};
                }
                if (currentAction === "decide" || currentAction === "edit-decided") {
                    next.status = "decided";
                    if (latest.groups !== undefined && latest.groups.length > 0 && chosenGroup.value !== NONE) {
                        next.chosen = chosenGroup.value;
                    }
                    next.conclusion = conclusion.value.trim();
                    const r = reason.value.trim();
                    if (r === "") delete next.reason;
                    else next.reason = r;
                    const rk = risks.value.trim();
                    if (rk === "") delete next.risks;
                    else next.risks = rk;
                    const cs = splitLines(constraints.value);
                    if (cs.length === 0) delete next.constraints;
                    else next.constraints = cs;
                    return {after: next};
                }
                if (currentAction === "drop") {
                    next.status = "dropped";
                    const r = reason.value.trim();
                    if (r !== "") next.reason = r;
                    return {after: next};
                }
                if (currentAction === "reopen") {
                    next.status = "pending";
                    return {after: next};
                }
                // supersede：同次原子新建已定决策 tmp:next，并把旧决策标为 superseded。
                const replacement: Decision = {
                    id: "tmp:next",
                    text: newText.value.trim(),
                    status: "decided",
                    conclusion: newConclusion.value.trim(),
                    about: cloneJson(latest.about),
                    ...(latest.scope === undefined ? {} : {scope: cloneJson(latest.scope)}),
                    ...(reason.value.trim() === "" ? {} : {reason: reason.value.trim()}),
                    ...(splitLines(constraints.value).length === 0 ? {} : {constraints: splitLines(constraints.value)}),
                    hints: [],
                };
                next.status = "superseded";
                next.supersededBy = "tmp:next";
                return {
                    extraPuts: [{ref: {kind: "decision", id: "tmp:next"}, after: replacement}],
                    after: next,
                };
            },
        });
        if (!res.ok) {
            if (needsAuthorConfirm.value && (res.failure.code === "version-conflict" || res.failure.code === "author-source-required" || res.failure.code === "baseline-conflict")) {
                confirmed.value = false;
                confirmStale.value = true;
            }
            error.value = writeFailureText(res.failure, text);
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
        align="end"
        :label="props.target?.item.text ?? ''"
        content-class="w-96 select-text"
        @update:open="(v: boolean) => { if (!saving) emit('update:open', v); }"
    >
        <div v-if="props.target !== null" class="flex flex-col gap-3 text-[length:var(--text-xs)]" data-decision-popover>
            <p class="text-[length:var(--text-sm)] font-medium text-[var(--text-main)]">{{ props.target.item.text }}</p>

            <SegmentedControl
                v-if="availableActions.length > 1"
                size="sm"
                :options="availableActions"
                :model-value="action"
                @update:model-value="(v) => (action = v as DecisionAction)"
            />

            <div v-if="isStale" role="status" class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--status-warning)]" data-decision-confirm-stale>
                <span>{{ text(needsAuthorConfirm ? "decisions.authorConfirmStale" : "decisions.staleNotice") }}</span>
                <Button size="sm" variant="ghost" @click="handleRecheck">{{ text("decisions.recheck") }}</Button>
            </div>

            <p v-if="readOnly" role="status" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]" data-popover-readonly>{{ props.blockedReason }}</p>

            <template v-if="action === 'edit-pending'">
                <Field :label="text('decisions.textLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :model-value="editText" data-decision-edit-text @update:model-value="(v: string) => (editText = v)" />
                </Field>
                <Field :label="text('decisions.dueLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="dueOptions" :model-value="editDue" @update:model-value="(v: string) => (editDue = v)" />
                </Field>
                <Field v-if="hasGroups" :label="text('decisions.groupsHeading')">
                    <div class="flex flex-col gap-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--text-secondary)]" data-decision-groups-readonly>
                        <p v-for="group in props.target.item.groups" :key="group.id">{{ text("decisions.groupBeats", {label: group.label, count: group.changes.length}) }}</p>
                        <p class="text-[var(--text-muted)]">{{ text("decisions.groupsReadOnly") }}</p>
                    </div>
                </Field>
                <Field v-else :label="text('decisions.candidatesLabel')">
                    <textarea
                        v-model="editCandidates"
                        rows="3"
                        :disabled="readOnly || saving"
                        class="w-full rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--panel-surface)] px-2 py-1 text-[length:var(--text-xs)] text-[var(--text-main)] nb-ui-focus-ring"
                    />
                </Field>
            </template>

            <template v-else-if="action === 'decide' || action === 'edit-decided'">
                <Field v-if="hasGroups && action === 'decide'" :label="text('decisions.chosenGroupLabel')">
                    <Select size="sm" :disabled="readOnly || saving" :options="groupOptions" :model-value="chosenGroup" data-decision-chosen-group @update:model-value="(v: string) => (chosenGroup = v)" />
                </Field>
                <Field :label="text('decisions.conclusionLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('decisions.conclusionPlaceholder')" :model-value="conclusion" data-decision-conclusion @update:model-value="(v: string) => (conclusion = v)" />
                </Field>
                <Field :label="text('decisions.reasonLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('decisions.reasonPlaceholder')" :model-value="reason" data-decision-reason @update:model-value="(v: string) => (reason = v)" />
                </Field>
                <Field :label="text('decisions.risksLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('decisions.risksPlaceholder')" :model-value="risks" @update:model-value="(v: string) => (risks = v)" />
                </Field>
                <Field :label="text('decisions.constraintsLabel')">
                    <textarea
                        v-model="constraints"
                        rows="2"
                        :disabled="readOnly || saving"
                        data-decision-constraints
                        class="w-full rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--panel-surface)] px-2 py-1 text-[length:var(--text-xs)] text-[var(--text-main)] nb-ui-focus-ring"
                    />
                </Field>
            </template>

            <template v-else-if="action === 'drop'">
                <Field :label="text('decisions.reasonLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('decisions.reasonPlaceholder')" :model-value="reason" @update:model-value="(v: string) => (reason = v)" />
                </Field>
            </template>

            <template v-else-if="action === 'supersede'">
                <Field :label="text('decisions.newTextLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :model-value="newText" data-decision-new-text @update:model-value="(v: string) => (newText = v)" />
                </Field>
                <Field :label="text('decisions.newConclusionLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('decisions.conclusionPlaceholder')" :model-value="newConclusion" data-decision-new-conclusion @update:model-value="(v: string) => (newConclusion = v)" />
                </Field>
                <Field :label="text('decisions.reasonLabel')">
                    <Input size="sm" :disabled="readOnly || saving" :placeholder="text('decisions.reasonPlaceholder')" :model-value="reason" @update:model-value="(v: string) => (reason = v)" />
                </Field>
                <Field :label="text('decisions.constraintsLabel')">
                    <textarea
                        v-model="constraints"
                        rows="2"
                        :disabled="readOnly || saving"
                        class="w-full rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--panel-surface)] px-2 py-1 text-[length:var(--text-xs)] text-[var(--text-main)] nb-ui-focus-ring"
                    />
                </Field>
            </template>

            <div v-if="needsAuthorConfirm" class="flex flex-col gap-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-1.5" data-decision-author-confirm>
                <!-- 整行都能点，行高够 24px。 -->
                <Checkbox
                    size="sm"
                    class="w-full py-1"
                    :label="confirmLabel"
                    :model-value="confirmed"
                    :disabled="readOnly || saving || isStale"
                    data-decision-confirm-checkbox
                    @update:model-value="(value: boolean) => (confirmed = value)"
                />
                <p class="text-[var(--text-secondary)]">{{ text("decisions.authorConfirmNotice") }}</p>
            </div>

            <p v-if="error !== ''" role="alert" class="text-[var(--status-danger)]">{{ error }}</p>

            <div class="flex items-center justify-end gap-1.5">
                <Button size="sm" variant="ghost" :disabled="saving" @click="emit('update:open', false)">{{ text("decisions.cancel") }}</Button>
                <Button
                    v-if="availableActions.length > 0"
                    size="sm"
                    :disabled="saving || submitBlocked !== ''"
                    :title="submitBlocked || undefined"
                    data-decision-submit
                    @click="submit"
                >{{ text(needsAuthorConfirm ? "decisions.confirm" : "decisions.save") }}</Button>
            </div>
        </div>
    </Popover>
</template>
