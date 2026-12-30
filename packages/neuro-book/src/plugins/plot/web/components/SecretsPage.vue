<script setup lang="ts">
/**
 * “谁知道什么”可写页（docs/specs/plot/author-ui.md 输出 12–13）：
 * canon 交的页头、分段筛选、选要看的人、`+ 新建秘密`、编辑与删除秘密、矩阵（点击角色格与揭示列打开快照绑定的 `KnowingCellPopover`）。
 */
import {computed, nextTick, onBeforeUnmount, shallowRef, watch} from "vue";
import type {Component} from "vue";

import {AlertDialog, Button, FilterBar, FloatingWindow, Field, Input, Select} from "@notnotype/nb-ui/components";
import type {FilterBarOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {Entry, EntryOp} from "@notnotype/nb-canon/schema";
import {MAIN_LINE} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {SecretRow, SecretSegment} from "../../core/author/secrets";
import {COMPONENT_IDS, ENTRY_TYPES, SECRECY} from "../../shared/declarations";
import type {Secrecy} from "../../shared/declarations";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {chapterIndex, degreeLabel, peopleOptions, secrecyLabel} from "../labels";
import {NARROW_WIDTH, pagedNames, useContainerWidth} from "../page-shell";
import type {SecretsPageState} from "../pages";
import {useHubActive, useHubWindow, useKeptHubRead} from "../hub-pane";
import {usePlotText} from "../text";
import {useBoundPopover, writeFailureText} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";
import HubBar from "./HubBar.vue";
import KnowingCellPopover from "./KnowingCellPopover.vue";
import type {KnowingPopoverTarget} from "./KnowingCellPopover.vue";
import KnowingMark from "./KnowingMark.vue";
import PeoplePicker from "./PeoplePicker.vue";
import ReadFailure from "./ReadFailure.vue";
import SecretsMatrix from "./SecretsMatrix.vue";
import type {SecretRowAction} from "./SecretsMatrix.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: SecretsPageState;
    open: (id: string) => void;
    /** 打开新建条目的窗口：一个人都没有时从“选要看的人”里用。 */
    newEntry?: () => void;
    /** 在因果景的枢纽里：工具在岛头，“在看”在正文上面，不画页头。 */
    hub?: boolean;
    /** 从别处跳到这个秘密：滚到那一行、亮一下。`token` 变了就再来一次。 */
    reveal?: {readonly point: string; readonly token: number} | null;
}>();

const text = usePlotText();
const port = useText();
const state = props.state;
const active = useHubActive("secrets");
const PageHead = props.reads.PageHead;
const position = props.reads.usePosition(() => state.position);
const chaptersRead = useKeptHubRead(props.reads.useRead("chapters", () => (active.value ? {} : null)));
const chapterItems = computed(() => chaptersRead.value?.data?.items ?? []);
const chapters = computed(() => chapterIndex(chapterItems.value));
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["secrets"];
const list = props.reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly segment: SecretSegment; readonly people?: string[]}, Page>(
    "secrets",
    () => (!active.value || position.value === null ? null : {position: position.value.position, mode: mode.value, segment: state.segment, ...(state.people === null ? {} : {people: state.people})}),
    (input, cursor, limit) => props.client.call("secrets", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    200,
);
const listState = useKeptHubRead(() => list.state.value);
const data = computed(() => listState.value?.data);
const rows = computed(() => listState.value?.items ?? []);
const people = computed(() => state.people ?? [...(data.value?.people ?? [])]);
const names = computed(() => pagedNames(listState.value));
const candidates = computed(() => peopleOptions(data.value?.candidates ?? [], names.value));
const SEGMENT_META: Readonly<Record<SecretSegment, {readonly label: "secrets.segments.all" | "secrets.segments.readerOnly" | "secrets.segments.readerUnaware" | "secrets.segments.noPlan"; readonly iconClass: string}>> = {
    all: {label: "secrets.segments.all", iconClass: "i-lucide-layout-grid"},
    readerOnly: {label: "secrets.segments.readerOnly", iconClass: "i-lucide-eye"},
    readerUnaware: {label: "secrets.segments.readerUnaware", iconClass: "i-lucide-eye-off"},
    noPlan: {label: "secrets.segments.noPlan", iconClass: "i-lucide-circle-dashed"},
};
const segments = computed<FilterBarOption[]>(() => (["all", "readerOnly", "readerUnaware", "noPlan"] as const).map((value) => ({
    value,
    label: text(SEGMENT_META[value].label),
    iconClass: SEGMENT_META[value].iconClass,
    count: data.value?.counts[value] ?? 0,
})));
const now = computed(() => {
    const at = position.value?.position;
    return at === undefined || at.kind !== "chapter" ? 0 : (chapters.value.get(at.chapter) ?? 0);
});
const failure = computed(() => listState.value?.error ?? null);
const remaining = computed(() => {
    const total = data.value?.counts[state.segment];
    return total === undefined ? null : Math.max(0, total - rows.value.length);
});

const root = shallowRef<HTMLElement | null>(null);
const width = useContainerWidth(root);
const compact = computed(() => width.value < NARROW_WIDTH);
const LEGEND = ["knows", "misbelieves", "suspects", "forgot"] as const;
const setPosition = (value: string): void => {
    state.position = value;
};
const setPlanned = (value: boolean): void => {
    state.planned = value;
};
/** 枢纽里是岛头，单独一页是 canon 的页头；工具条插槽两边一样。 */
const head = computed<{readonly is: Component; readonly props: Record<string, unknown>}>(() => props.hub
    ? {is: HubBar, props: {label: text("hub.tabs.secrets")}}
    : {is: PageHead, props: {title: text("editorPages.secrets.title"), position: state.position, planned: state.planned, wide: true, "onUpdate:position": setPosition, "onUpdate:planned": setPlanned}});

/* ---------- 从目标表跳过来 ---------- */
const highlight = shallowRef<string | null>(null);
let highlightTimer: ReturnType<typeof setTimeout> | null = null;
/** 还没处理的跳转：表还在读，或那一行被分段筛掉了要等重读。 */
const pendingReveal = shallowRef<string | null>(null);
watch(() => props.reveal?.token, () => {
    if (props.reveal == null) return;
    pendingReveal.value = props.reveal.point;
    if (state.segment !== "all" && !rows.value.some((row) => row.point === props.reveal?.point)) state.segment = "all";
}, {immediate: true});
watch([pendingReveal, rows], async () => {
    const point = pendingReveal.value;
    if (point === null || !rows.value.some((row) => row.point === point)) return;
    pendingReveal.value = null;
    await nextTick();
    root.value?.querySelector(`[data-secret-id="${CSS.escape(point)}"]`)?.scrollIntoView({block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
    highlight.value = point;
    if (highlightTimer !== null) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => (highlight.value = null), 2200);
}, {immediate: true, flush: "post"});
onBeforeUnmount(() => {
    if (highlightTimer !== null) clearTimeout(highlightTimer);
});

const blockedReason = computed(() => {
    if (state.planned) return text("secrets.plannedReadOnly");
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canWrite = computed(() => blockedReason.value === "");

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

const popover = useBoundPopover<KnowingPopoverTarget>(
    () => currentSnapshot.value,
    (target) => {
        const exists = rows.value.some((item) => item.point === target.row.point);
        if (!exists) return false;
        return target.kind === "plan" || people.value.includes(target.person);
    },
);

const openCell = (row: SecretRow, person: string, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({kind: "cell", row, person}, anchor, snap);
};
const openPlan = (row: SecretRow, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot.value;
    if (snap === null) return;
    popover.show({kind: "plan", row}, anchor, snap);
};
const recheckPopover = (): void => {
    const snap = currentSnapshot.value;
    const prev = popover.target.value;
    if (snap === null || prev === null) return;
    const found = rows.value.find((item) => item.point === prev.row.point);
    if (found === undefined) {
        popover.close();
        return;
    }
    popover.rebind(snap, {...prev, row: found});
};

/* ---------- 新建与编辑秘密窗口 ---------- */
const NONE = "__none__";
const createOpen = shallowRef(false);
/** 正在编辑的秘密；null 是新建。 */
const editing = shallowRef<string | null>(null);
const createSaving = shallowRef(false);
const createError = shallowRef("");
const createName = shallowRef("");
const createSecrecy = shallowRef<Secrecy>("secret");
const createSubject = shallowRef(NONE);
const createQuestion = shallowRef("");
const createRules = shallowRef("");
const createManifest = shallowRef("");
const subjectEntries = shallowRef<readonly {readonly id: string; readonly name: string; readonly kind: string}[]>([]);

const createWindow = shallowRef<{raise: () => void; confirmDiscard: () => Promise<boolean>} | null>(null);
interface SecretForm {
    readonly name: string;
    readonly secrecy: Secrecy;
    readonly subject: string;
    readonly question: string;
    readonly rules: string;
    readonly manifest: string;
}
const BLANK: SecretForm = {name: "", secrecy: "secret", subject: NONE, question: "", rules: "", manifest: ""};
/** 打开时的样子：改没改过、编辑时写哪几项都与它比。 */
const formStart = shallowRef<SecretForm>(BLANK);
/** 编辑的秘密打开时读到的世界版本。 */
let editVersion = 0;
const formNow = (): SecretForm => ({name: createName.value, secrecy: createSecrecy.value, subject: createSubject.value, question: createQuestion.value, rules: createRules.value, manifest: createManifest.value});
const fillForm = (form: SecretForm): void => {
    formStart.value = form;
    createName.value = form.name;
    createSecrecy.value = form.secrecy;
    createSubject.value = form.subject;
    createQuestion.value = form.question;
    createRules.value = form.rules;
    createManifest.value = form.manifest;
    createError.value = "";
};

/** 与打开时的初值比较：改过任一项就算有没保存的改动，关窗先问“放弃没保存的修改？”。 */
const createDirty = computed(() => JSON.stringify(formNow()) !== JSON.stringify(formStart.value));

const createShown = useHubWindow({tab: "secrets", open: () => createOpen.value, dirty: () => createDirty.value || createSaving.value, close: () => (createOpen.value = false)});

const openCreate = async (): Promise<void> => {
    if (!canWrite.value) return;
    if (createOpen.value) {
        createWindow.value?.raise();
        if (editing.value === null || await createWindow.value?.confirmDiscard() === false) return;
    }
    editing.value = null;
    fillForm(BLANK);
    createOpen.value = true;
    await loadSubjects();
};

const openEdit = async (point: string): Promise<void> => {
    if (!canWrite.value || position.value === null) return;
    if (createOpen.value) {
        createWindow.value?.raise();
        if (editing.value === point || await createWindow.value?.confirmDiscard() === false) return;
    }
    const [view, stored] = await Promise.all([
        props.client.canonRead("entry", {id: point, position: position.value.position, mode: "actual"}),
        props.client.canonRead("object", {ref: {kind: "entry", id: point}}),
        loadSubjects(),
    ]);
    const shown = view.ok ? view.value.view : null;
    // 读不出来（刚被别处删了、断开了）：不开一个填着空白的编辑窗口；页面自己会重读并写出原因。
    if (!view.ok || shown === null || !stored.ok || stored.value.object === null) return;
    const fields = shown.namespaces.point?.fields ?? {};
    const textOf = (field: string): string => (typeof fields[field]?.value === "string" ? fields[field].value : "");
    const level = fields.保密?.value;
    editVersion = view.value.version;
    editing.value = point;
    fillForm({
        name: shown.name,
        secrecy: (SECRECY as readonly unknown[]).includes(level) ? (level as Secrecy) : "secret",
        subject: (stored.value.object as Entry).parent ?? NONE,
        question: textOf("读者问题"),
        rules: textOf("规则"),
        manifest: textOf("表现"),
    });
    createOpen.value = true;
};

const loadSubjects = async (): Promise<void> => {
    const res = await props.client.canonRead("findEntries", {query: "", limit: 200, ...(position.value === null ? {} : {position: position.value.position})});
    if (res.ok) subjectEntries.value = res.value.items.map((item) => ({id: item.id, name: item.name, kind: item.kind}));
};

const secrecyOptions = computed(() => SECRECY.map((value) => ({value, label: secrecyLabel(value, text)})));
const subjectOptions = computed(() => [
    {value: NONE, label: text("secrets.subjectNone")},
    // 主体不能是它自己。
    ...subjectEntries.value.filter((item) => item.id !== editing.value).map((item) => ({value: item.id, label: `${item.name} (${item.kind})`})),
]);

const orNull = (value: string): string | null => (value.trim() === "" ? null : value.trim());

/** 只写改过的几项；改的是设定（不记成剧情里的变化）。 */
const submitEdit = async (point: string, name: string): Promise<void> => {
    const start = formStart.value;
    const now = formNow();
    const set = (path: string, value: string | null): EntryOp => ({op: "set", at: {entry: point, path}, value});
    const ops: EntryOp[] = [
        ...(name === start.name ? [] : [set("entry.name", name)]),
        ...(now.secrecy === start.secrecy ? [] : [set("point.保密", now.secrecy)]),
        ...(orNull(now.question) === orNull(start.question) ? [] : [set("point.读者问题", orNull(now.question))]),
        ...(orNull(now.rules) === orNull(start.rules) ? [] : [set("point.规则", orNull(now.rules))]),
        ...(orNull(now.manifest) === orNull(start.manifest) ? [] : [set("point.表现", orNull(now.manifest))]),
        ...(now.subject === start.subject ? [] : [{op: "place" as const, entry: point, parent: now.subject === NONE ? null : now.subject}]),
    ];
    if (ops.length === 0) {
        createOpen.value = false;
        return;
    }
    createSaving.value = true;
    createError.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `secret-edit-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                baseVersion: editVersion,
                title: text("secrets.editedTitle", {name}),
                intent: "creative",
                position: position.value?.position ?? {kind: "initial"},
                ops,
            },
        });
        if (!res.ok) {
            createError.value = writeFailureText(res.failure, text);
            return;
        }
        createOpen.value = false;
    } finally {
        createSaving.value = false;
    }
};

const submitCreate = async (): Promise<void> => {
    if (createSaving.value || !canWrite.value) return;
    const trimmed = createName.value.trim();
    if (trimmed === "") {
        createError.value = text("secrets.nameRequired");
        return;
    }
    if (editing.value !== null) {
        await submitEdit(editing.value, trimmed);
        return;
    }
    createSaving.value = true;
    createError.value = "";
    try {
        const res = await props.reads.write("editEntries", {
            input: {
                requestId: `secret-create-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                title: text("secrets.createdTitle", {name: trimmed}),
                intent: "creative",
                position: position.value?.position ?? {kind: "initial"},
                ops: [{
                    op: "create",
                    id: "tmp:sec",
                    entry: {
                        name: trimmed,
                        kind: ENTRY_TYPES.point,
                        parent: createSubject.value === NONE ? null : createSubject.value,
                        components: [{
                            type: COMPONENT_IDS.point,
                            fields: {
                                保密: createSecrecy.value,
                                规则: orNull(createRules.value),
                                表现: orNull(createManifest.value),
                                揭穿: null,
                                读者问题: orNull(createQuestion.value),
                            },
                        }],
                    },
                }],
            },
        });
        if (!res.ok) {
            createError.value = writeFailureText(res.failure, text);
            return;
        }
        createOpen.value = false;
    } finally {
        createSaving.value = false;
    }
};

/* ---------- 删除秘密 ---------- */
const deleting = shallowRef<{readonly point: string; readonly name: string} | null>(null);
/** 与 `deleting` 分开：确认框退场时还要写着原来的名字。 */
const deleteOpen = shallowRef(false);
watch(active, (now) => {
    if (now) return;
    if (!popover.saving.value) popover.close();
    deleteOpen.value = false;
});
const onRowAction = (row: SecretRow, action: SecretRowAction): void => {
    if (action === "open") props.open(row.point);
    else if (!canWrite.value) return;
    else if (action === "edit") void openEdit(row.point);
    else {
        deleting.value = {point: row.point, name: names.value[row.point]?.name ?? row.point};
        deleteOpen.value = true;
    }
};
/** 确认框的 `run`：删掉了交回 null，没删成交回原因，写在框里。 */
const confirmDelete = async (): Promise<string | null> => {
    const target = deleting.value;
    const baseVersion = props.reads.version.value ?? data.value?.version;
    if (target === null || baseVersion === undefined) return null;
    const res = await props.reads.write("editEntries", {
        input: {
            requestId: `secret-delete-${crypto.randomUUID()}`,
            by: {kind: "author"},
            what: "edit",
            // 按确认这一刻看到的世界删：别处又改了什么，作者要删的还是它。
            baseVersion,
            title: text("secrets.deletedTitle", {name: target.name}),
            intent: "creative",
            position: position.value?.position ?? {kind: "initial"},
            ops: [{op: "delete", entry: target.point}],
        },
    });
    return res.ok ? null : writeFailureText(res.failure, text);
};
</script>

<template>
    <div ref="root" class="sp" :class="props.hub ? 'is-hub' : 'min-h-full'" data-plot-page="secrets">
        <component :is="head.is" v-bind="head.props">
            <template #toolbar>
                <div v-if="data !== undefined" class="sp-tools" :class="{'is-compact': width < 560}">
                    <FilterBar
                        class="sp-filter"
                        size="sm"
                        hide-empty
                        :aria-label="text('secrets.segments.label')"
                        :options="segments"
                        :model-value="state.segment"
                        data-secrets-filter
                        @update:model-value="(value) => (state.segment = value as SecretSegment)"
                    />
                    <span class="sp-tools-end">
                        <PeoplePicker :candidates="candidates" :model-value="people" :creatable="canWrite && props.newEntry !== undefined" @create="props.newEntry?.()" @update:model-value="(value: string[]) => (state.people = value)" />
                        <Button size="sm" variant="primary" icon-class="i-lucide-plus" :disabled="!canWrite" :title="blockedReason || undefined" data-secrets-create @click="openCreate">{{ text("secrets.create") }}</Button>
                    </span>
                </div>
            </template>
        </component>
        <div class="sp-body" :class="{'is-list': compact}">
            <div class="sp-column">
                <p v-if="props.reads.connection.value === 'no-project'" class="sp-note">{{ text("page.unbound") }}</p>
                <template v-else>
                    <div v-if="props.hub || rows.length > 0" class="sp-meta">
                        <PageHead v-if="props.hub" bare :title="text('hub.tabs.secrets')" :position="state.position" :planned="state.planned" @update:position="setPosition" @update:planned="setPlanned" />
                        <ul v-if="rows.length > 0 && !compact" class="sp-legend" :aria-label="text('secrets.legend')">
                            <li v-for="degree in LEGEND" :key="degree"><KnowingMark quiet :degree="degree" :label="degreeLabel(degree, true, text)" /></li>
                        </ul>
                    </div>
                    <p v-if="listState === null || listState.loading" role="status" aria-busy="true" class="sp-note">{{ text("page.loading") }}</p>
                    <template v-else-if="listState.data !== undefined">
                        <p v-if="rows.length === 0" class="sp-note">{{ text((data?.counts.all ?? 0) === 0 ? "secrets.empty" : "secrets.segmentEmpty") }}</p>
                        <SecretsMatrix
                            v-else
                            class="sp-matrix"
                            :rows="rows"
                            :people="people"
                            :names="names"
                            :chapters="chapters"
                            :now="now"
                            :compact="compact"
                            :highlight="highlight"
                            interactive
                            :blocked-reason="blockedReason"
                            @open="props.open"
                            @edit-cell="openCell"
                            @edit-plan="openPlan"
                            @row-action="onRowAction"
                        />
                        <Button v-if="listState.more" class="self-start" size="sm" variant="ghost" @click="list.more()">{{ remaining === null ? text("page.moreUnknown") : text("page.more", {count: remaining}) }}</Button>
                    </template>
                    <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
                    <ReadFailure v-if="failure !== null" :failure="failure" @retry="props.reads.retry()" />
                </template>
            </div>
        </div>

        <KnowingCellPopover
            :open="popover.open.value"
            :anchor="popover.anchor.value"
            :target="popover.target.value"
            :snapshot="popover.snapshot.value"
            :stale="popover.stale.value"
            :blocked-reason="blockedReason"
            :position="position?.position ?? {kind: 'initial'}"
            :line="position?.line ?? MAIN_LINE"
            :chapters="chapterItems"
            :chapter-index="chapters"
            :candidates="candidates"
            :names="names"
            :reads="props.reads"
            :client="props.client"
            @update:open="(v: boolean) => { if (!v) popover.close(); }"
            @saving="(v: boolean) => { popover.saving.value = v; }"
            @recheck="recheckPopover"
        />

        <FloatingWindow
            ref="createWindow"
            :open="createShown"
            size="md"
            :title="text(editing === null ? 'secrets.createTitle' : 'secrets.editTitle')"
            :busy="createSaving"
            :dirty="createDirty"
            @update:open="(v: boolean) => (createOpen = v)"
        >
            <div class="flex flex-col gap-3 text-[length:var(--text-sm)]" data-secrets-create-dialog>
                <Field :label="text('secrets.nameLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('secrets.namePlaceholder')" :model-value="createName" data-secrets-create-name @update:model-value="(v: string) => (createName = v)" />
                </Field>
                <div class="grid grid-cols-2 gap-2 max-[480px]:grid-cols-1">
                    <Field :label="text('secrets.secrecyLabel')">
                        <Select size="sm" :disabled="createSaving" :options="secrecyOptions" :model-value="createSecrecy" @update:model-value="(v: string) => (createSecrecy = v as Secrecy)" />
                    </Field>
                    <Field :label="text('secrets.subjectLabel')">
                        <Select size="sm" :disabled="createSaving" :options="subjectOptions" :model-value="createSubject" @update:model-value="(v: string) => (createSubject = v)" />
                    </Field>
                </div>
                <Field :label="text('secrets.questionLabel')">
                    <Input size="sm" :disabled="createSaving" :placeholder="text('secrets.questionPlaceholder')" :model-value="createQuestion" @update:model-value="(v: string) => (createQuestion = v)" />
                </Field>
                <div class="grid grid-cols-2 gap-2 max-[480px]:grid-cols-1">
                    <Field :label="text('secrets.rulesLabel')">
                        <Input size="sm" :disabled="createSaving" :model-value="createRules" @update:model-value="(v: string) => (createRules = v)" />
                    </Field>
                    <Field :label="text('secrets.manifestLabel')">
                        <Input size="sm" :disabled="createSaving" :model-value="createManifest" @update:model-value="(v: string) => (createManifest = v)" />
                    </Field>
                </div>
                <p v-if="createError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ createError }}</p>
            </div>
            <template #footer="{cancel}">
                <Button variant="ghost" :disabled="createSaving" @click="cancel()">{{ text("decisions.cancel") }}</Button>
                <Button :disabled="createSaving" data-secrets-create-submit @click="submitCreate">{{ text("decisions.save") }}</Button>
            </template>
        </FloatingWindow>

        <AlertDialog
            :open="deleteOpen"
            tone="danger"
            :title="text('secrets.deleteTitle', {name: deleting?.name ?? ''})"
            :description="text('secrets.deleteDescription')"
            :confirm-label="text('secrets.deleteConfirm')"
            :cancel-label="text('decisions.cancel')"
            :run="confirmDelete"
            data-secret-delete-dialog
            @update:open="(value: boolean) => (deleteOpen = value)"
        />
    </div>
</template>

<style scoped>
.sp {
    min-height: 100%;
    background: var(--panel-surface);
}
/* 因果景里：岛头不动，表格在自己的纸里滚，列表在下面整块滚 */
.sp.is-hub {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-direction: column;
}
.sp-tools {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    align-items: center;
    justify-content: space-between;
    gap: 6px 10px;
}
.sp-filter {
    flex: 1 1 0;
    min-width: 0;
}
.sp-tools-end {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
}
.sp-tools.is-compact {
    flex-direction: column;
    align-items: stretch;
}
.sp-tools.is-compact .sp-filter {
    flex: none;
    width: 100%;
}
.sp-tools.is-compact .sp-tools-end {
    justify-content: flex-end;
}
.sp-body {
    padding: 20px 28px 28px;
}
.is-hub .sp-body {
    min-height: 0;
    flex: 1 1 auto;
}
.is-hub .sp-body.is-list {
    overflow: hidden auto;
}
.sp-column {
    display: flex;
    max-width: 1280px;
    flex-direction: column;
    gap: 14px;
    margin: 0 auto;
}
.is-hub .sp-body:not(.is-list) .sp-column {
    height: 100%;
    min-height: 0;
}
.sp-matrix {
    min-height: 0;
}
.sp:not(.is-hub) .sp-matrix[data-secrets-table] {
    max-height: 72vh;
}
.sp-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
}
.sp-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    margin: 0 0 0 auto;
    padding: 0;
    list-style: none;
    font-size: var(--text-xs);
}
.sp-note {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
}
@media (width <= 480px) {
    .sp-body {
        padding: 14px 16px 24px;
    }
}
</style>
