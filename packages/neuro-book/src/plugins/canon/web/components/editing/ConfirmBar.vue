<script setup lang="ts">
/**
 * 就地改的编辑卡（docs/specs/canon/author-ui.md 输出 16、29、30、51）：输入控件、选着剧情里变了时的“发生了什么”、有别的变化时
 * 一条提示（或原因）、最下面一行是意图二选一与取消、保存。意图写成落点（“从最初起 | 从第 3 章起”），由宿主按值的来源算好给。
 * 受控：填的值、意图、发生了什么、预览与原因都由宿主给，交互时发出新值。挂上时焦点进输入控件；Escape 等同取消（输入法组字里的不算）。
 * `bar` 是页面顶上的确认条（变更详情页），`drawer` 是条目页右侧抽屉里的编辑（`EditDrawer`），`inline` 是放进宿主给的浮层或原处的编辑卡（输出 51）。
 */
import {computed, nextTick, onMounted, ref} from "vue";

import {Button, Input, SegmentedControl} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import type {ConfirmBarKind, EditIntent} from "./confirm-bar";
import type {EntryResults} from "../entries/entry-picker";
import FieldInput from "./FieldInput.vue";
import SameNameHint from "./SameNameHint.vue";

const props = withDefaults(defineProps<{
    label: string;
    kind: ConfirmBarKind;
    /** 选项字段的选项。 */
    options?: readonly string[];
    unit?: string;
    /** 填的值：数、文字、选项是字符串，是否是布尔，引用是条目 id 或 null，图片是 `{图片, 说明}` 或 null。 */
    value: unknown;
    /** 引用：条目选择器这一次的查找结果（宿主用 `useEntryFind`）与当前值的名字。 */
    refResults?: EntryResults;
    refName?: string;
    /** 可选的意图；只有一项时不显示选择。 */
    intents: readonly EditIntent[];
    intent: EditIntent;
    /** 两项意图的写法（“从最初起”“从第 3 章起”，宿主按值的来源与所选位置算）；缺省是“改设定”“剧情里变了”。 */
    intentLabels?: {readonly creative: string; readonly story: string} | null;
    /** 选着剧情里变了时的“发生了什么”（选填）；null 时这一处不给写。 */
    note?: string | null;
    /** 不填“发生了什么”时用的那一句（写在占位里）。 */
    noteFallback?: string;
    /** 预览：写回哪里与带来的变化（没有别的变化时宿主给空的 `impact`）；没有预览（还没填、正在预览、预览失败）时为 null。 */
    preview?: {readonly route: string; readonly impact: readonly string[]} | null;
    /** 抽屉的预览槽里“变动”一行：旧值、新值与差额；说不出（图片、还没填成形）时为 null，这一行写横线。 */
    change?: {readonly before: string; readonly after: string; readonly delta?: string} | null;
    previewing?: boolean;
    /** 失败或说明（`role="alert"`）；没有时为空。 */
    error?: string;
    /** 改名时同一种类里已有的同名条目：输入下面写一句，保存写成“仍然改名”（只在 `inline` 里画）。 */
    sameName?: {readonly id: string; readonly name: string; readonly kind: string} | null;
    /** 结局不明：给“再查一次”。 */
    recheck?: boolean;
    /** 保存中：保存不可用。 */
    saving?: boolean;
    /** 保存不可用（例如累出来的数，输出 16）。“这个值刚刚变了”这类原因不锁：作者再点一次保存就行（输出 29）。 */
    locked?: boolean;
    /** `bar`：页面顶上的确认条（缺省）；`drawer`：条目页右侧的编辑抽屉；`inline`：放进就地改的浮层或编辑层。 */
    variant?: "bar" | "drawer" | "inline";
    /** 文字输入的行数（成段的文字从原文的行数起步）；缺省 2。 */
    rows?: number;
    /** 填的值与打开时一样（宿主算）：保存不可用，回车也不保存（输出 16）。 */
    pristine?: boolean;
}>(), {options: () => [], unit: "", refResults: () => ({kind: "idle"}), refName: undefined, intentLabels: null, note: null, noteFallback: "", preview: null, change: null, previewing: false, sameName: null, error: "", recheck: false, saving: false, locked: false, variant: "bar", rows: 2, pristine: false});

const emit = defineEmits<{
    (event: "update:value", value: unknown): void;
    /** 引用的条目选择器打开或打字：宿主按字段的 `targets` 查。 */
    (event: "search-ref", query: string): void;
    (event: "update:intent", value: EditIntent): void;
    (event: "update:note", value: string): void;
    (event: "save"): void;
    (event: "cancel"): void;
    (event: "recheck"): void;
    (event: "open-same", id: string): void;
}>();

const text = useCanonText();
const root = ref<HTMLElement | null>(null);
const canSave = computed(() => props.preview !== null && !props.previewing && !props.saving && !props.locked && !props.pristine);
/** 预览还在等时按下的保存也发出（宿主等预览回来再定存不存，输出 51）；值没变、保存中、锁着时不发。 */
const canRequestSave = computed(() => canSave.value || (props.previewing && !props.saving && !props.locked && !props.pristine));

/** 回车就是保存的几种：`inline` 时它们是单行的输入框（短文字、有建议值的文字、数）。 */
const ENTER_SAVES: ReadonlySet<ConfirmBarKind> = new Set(["text", "suggest", "number"]);

const intentOptions = computed(() => props.intents.map((intent) => ({
    value: intent,
    label: intent === "creative" ? (props.intentLabels?.creative ?? text("edit.creative")) : (props.intentLabels?.story ?? text("edit.story")),
})));
/** “发生了什么”只在选着剧情里变了时出：它是这一条剧情变更的文字（输出 16）。 */
const noteShown = computed(() => props.note !== null && props.intent === "story" && props.intents.includes("story"));
/**
 * 编辑卡里能选“从第 N 章起”时，这一行一直占着位置，选“从最初起”时只是藏起来：切换意图时卡片高度不变（输出 16；nb-ui 界面开发规范
 * “几何、排版与动效”第 4 条，同一组件几种状态的外框不变）。页顶的确认条照旧按需出现。
 */
const noteReserved = computed(() => props.variant !== "bar" && props.note !== null && props.intents.includes("story"));
/** 有别的变化才写（宿主在没有别的变化时给空的 `impact`）；多于一条时写第一条与“还有 N 项”，整句在悬停提示里。 */
const impact = computed(() => props.preview?.impact ?? []);
const impactText = computed(() => (impact.value.length === 1 ? impact.value[0]! : text("edit.moreImpact", {first: impact.value[0] ?? "", count: impact.value.length - 1})));
/** 保存键上写快捷键：单行的回车，成段文字的 Ctrl+回车。 */
const multiline = computed(() => props.kind === "text" && props.rows > 1);
/** Mac 上写 ⌘，别处写 Ctrl（两个都认）。 */
const MODIFIER = typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘" : "Ctrl";
const saveHint = computed(() => (multiline.value ? `${MODIFIER} ↵` : props.variant === "inline" && props.rows === 1 && ENTER_SAVES.has(props.kind) ? "↵" : ""));

const saveLabel = computed(() => text(props.sameName === null ? "edit.save" : "sameName.saveAnyway"));

const focusInput = (): void => {
    root.value?.querySelector<HTMLElement>("input, textarea, [role='combobox'], [role='switch']")?.focus();
};

onMounted(() => {
    void nextTick(focusInput);
});

/**
 * 用指针点了意图的一项以后，焦点回到值的输入框（点按钮会把焦点留在分段上，两个输入框看着都像不能填）。只认指针点的：`detail` 为 0
 * 的 click 是键盘（空格、回车）触发的，用方向键在分段里走时焦点留在原处。
 */
const onIntentClick = (event: MouseEvent): void => {
    if (event.detail > 0) void nextTick(focusInput);
};


const onKeydown = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
        event.preventDefault();
        emit("cancel");
        return;
    }
    // 只认单行的输入框（成段的文字回车照常换行）；建议值的列表接走了这一下（选中高亮的那条）时不保存。
    // 预览还在等（刚填完就按回车）也发出：宿主先等预览回来，没有别的变化才保存（输出 51），不把这一下吞掉。
    // 成段的文字：Ctrl（或 ⌘）加回车保存，回车照常换行。
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && multiline.value && canRequestSave.value) {
        event.preventDefault();
        emit("save");
        return;
    }
    if (event.key === "Enter" && props.variant === "inline" && props.rows === 1 && ENTER_SAVES.has(props.kind) && !event.defaultPrevented && (event.target as Element | null)?.tagName === "INPUT" && canRequestSave.value) {
        event.preventDefault();
        emit("save");
    }
};
</script>

<template>
    <section
        ref="root"
        class="text-[length:var(--text-sm)]"
        :class="props.variant === 'bar' ? 'sticky top-0 z-[1] mb-3 rounded-[var(--radius-panel)] border border-[var(--accent-main)] bg-[var(--panel-surface)] p-3' : ''"
        :aria-label="text('edit.heading', {label: props.label})"
        :data-confirm-bar="props.variant === 'inline' ? undefined : ''"
        :data-confirm-drawer="props.variant === 'drawer' ? '' : undefined"
        :data-inline-editor="props.variant === 'inline' ? '' : undefined"
        :data-previewed="props.preview !== null && !props.previewing ? '' : undefined"
        @keydown="onKeydown"
    >
        <h3 v-if="props.variant === 'bar'" class="mb-2 font-semibold text-[var(--text-main)]">{{ text("edit.heading", {label: props.label}) }}</h3>
        <FieldInput :kind="props.kind" :value="props.value" :label="props.label" :options="props.options" :unit="props.unit" :ref-results="props.refResults" :ref-name="props.refName" :rows="props.rows" :inline="props.variant === 'inline'" :prose="props.variant === 'inline' && multiline" @update:value="(value: unknown) => emit('update:value', value)" @search-ref="(query: string) => emit('search-ref', query)" />
        <!-- 页顶的确认条（通用字段表、变更详情页）照旧的排法：意图一行、预览写回哪里与带来的变化、原因，按钮靠右。 -->
        <div v-if="props.variant === 'bar' && intentOptions.length > 1" class="mt-2 flex items-center gap-2" data-edit-intent>
            <span class="text-[var(--text-secondary)]">{{ text("edit.intent") }}</span>
            <SegmentedControl size="sm" :aria-label="text('edit.intent')" :model-value="props.intent" :options="intentOptions" @update:model-value="(value) => emit('update:intent', value as EditIntent)" />
        </div>
        <!--
            抽屉：输入下面是意图二选一、“发生了什么”与一块预览槽（写入位置、变动、连带三行）。“发生了什么”的位置一直留着、槽里的行数
            不变，切换意图与预览回来时高度不变（nb-ui 开发规范“几何、排版与动效”第 4 条）。
        -->
        <div v-if="props.variant === 'drawer'" class="confirm-bar__well" data-confirm-well>
            <div v-if="intentOptions.length > 1" data-edit-intent @click="onIntentClick">
                <p class="confirm-bar__caption" aria-hidden="true">{{ text("edit.intent") }}</p>
                <SegmentedControl full-width size="sm" :aria-label="text('edit.intent')" :model-value="props.intent" :options="intentOptions" @update:model-value="(value) => emit('update:intent', value as EditIntent)" />
            </div>
            <div v-if="noteReserved" class="confirm-bar__note" :class="noteShown ? '' : 'confirm-bar__note--hidden'" :inert="!noteShown" :data-edit-note="noteShown ? '' : undefined" data-edit-note-slot>
                <Input size="sm" :model-value="props.note ?? ''" :aria-label="text('edit.note')" :placeholder="text('edit.notePlaceholder', {fallback: props.noteFallback})" @update:model-value="(value: string) => emit('update:note', value)" />
            </div>
            <div class="confirm-bar__slot" :data-tone="props.error !== '' ? 'danger' : undefined" data-confirm-preview>
                <Transition name="nb-ui-switch" mode="out-in">
                    <p v-if="props.error !== ''" key="error" class="confirm-bar__reason" role="alert" :title="props.error">
                        <span class="i-lucide-circle-alert mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span class="confirm-bar__reason-text">{{ props.error }}</span>
                        <Button v-if="props.recheck" size="sm" variant="ghost" @click="emit('recheck')">{{ text("failure.recheck") }}</Button>
                    </p>
                    <p v-else-if="props.previewing" key="previewing" class="confirm-bar__reason text-[var(--text-muted)]">{{ text("edit.previewing") }}</p>
                    <dl v-else-if="props.preview !== null" key="preview" class="confirm-bar__lines">
                        <dt>{{ text("edit.slotWhere") }}</dt>
                        <dd class="truncate" :title="props.preview.route" data-edit-route>{{ props.preview.route }}</dd>
                        <dt>{{ text("edit.slotChange") }}</dt>
                        <dd class="confirm-bar__change" data-edit-change>
                            <template v-if="props.change !== null">
                                <del class="min-w-0 truncate" :title="props.change.before">{{ props.change.before }}</del>
                                <span class="i-lucide-arrow-right size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                                <ins class="min-w-0 truncate" :title="props.change.after">{{ props.change.after }}</ins>
                                <span v-if="props.change.delta !== undefined" class="shrink-0" :class="props.change.delta.startsWith('−') ? 'text-[var(--status-danger)]' : 'text-[var(--status-success)]'">{{ props.change.delta }}</span>
                            </template>
                            <span v-else class="text-[var(--text-muted)]" aria-hidden="true">—</span>
                        </dd>
                        <dt>{{ text("edit.slotImpact") }}</dt>
                        <dd v-if="impact.length > 0" class="truncate text-[var(--status-warning)]" :title="impact.join('\n')" data-edit-impact>{{ impactText }}</dd>
                        <dd v-else class="truncate text-[var(--text-muted)]">{{ text("edit.noImpact") }}</dd>
                    </dl>
                </Transition>
            </div>
        </div>
        <div v-if="props.variant === 'drawer'" class="mt-3 flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" @click="emit('cancel')">{{ text("edit.cancel") }}</Button>
            <Button variant="primary" class="confirm-bar__save" size="sm" :disabled="!canSave" :aria-label="text('edit.save')" :data-shortcut="saveHint === '' ? undefined : saveHint" @click="emit('save')">{{ text("edit.save") }}</Button>
        </div>
        <!-- 编辑卡：位置一直留着，选“从最初起”时藏起来（`inert` 让它不进 Tab 顺序与读屏）；`data-edit-note` 只在看得见时有。 -->
        <div v-else-if="noteReserved" class="confirm-bar__note mt-2" :class="noteShown ? '' : 'confirm-bar__note--hidden'" :inert="!noteShown" :data-edit-note="noteShown ? '' : undefined" data-edit-note-slot>
            <Input size="sm" :model-value="props.note ?? ''" :aria-label="text('edit.note')" :placeholder="text('edit.notePlaceholder', {fallback: props.noteFallback})" @update:model-value="(value: string) => emit('update:note', value)" />
        </div>
        <Transition v-else-if="props.variant === 'bar'" name="nb-ui-switch">
            <div v-if="noteShown" class="mt-2" data-edit-note>
                <Input size="sm" :model-value="props.note ?? ''" :aria-label="text('edit.note')" :placeholder="text('edit.notePlaceholder', {fallback: props.noteFallback})" @update:model-value="(value: string) => emit('update:note', value)" />
            </div>
        </Transition>
        <template v-if="props.variant === 'bar'">
            <div class="mt-2 min-h-[1.5rem] text-[var(--text-secondary)]" data-confirm-preview>
                <p v-if="props.previewing">{{ text("edit.previewing") }}</p>
                <template v-else-if="props.preview !== null">
                    <p class="text-[var(--text-main)]">{{ props.preview.route }}</p>
                    <ul v-if="impact.length > 0" class="m-0 list-none p-0 text-[length:var(--text-xs)]" data-edit-impact>
                        <li v-for="(line, index) in impact" :key="index">{{ line }}</li>
                    </ul>
                </template>
            </div>
            <p v-if="props.error !== ''" role="alert" class="mt-1 flex flex-wrap items-center gap-2 text-[var(--status-danger)]">
                {{ props.error }}
                <Button v-if="props.recheck" size="sm" variant="ghost" @click="emit('recheck')">{{ text("failure.recheck") }}</Button>
            </p>
            <div class="mt-3 flex justify-end gap-2">
                <Button size="sm" variant="ghost" @click="emit('cancel')">{{ text("edit.cancel") }}</Button>
                <Button variant="primary" size="sm" :disabled="!canSave" @click="emit('save')">{{ text("edit.save") }}</Button>
            </div>
        </template>
        <template v-else-if="props.variant === 'inline'">
            <!-- 编辑卡：原因优先（它是这时最要紧的）；没有原因时，有别的变化才写一条。没有别的变化时这一行不占地方。 -->
            <Transition name="nb-ui-switch" mode="out-in">
                <p v-if="props.error !== ''" key="error" class="confirm-bar__notice confirm-bar__notice--danger" role="alert" :title="props.error">{{ props.error }}</p>
                <p v-else-if="!props.previewing && impact.length > 0" key="impact" class="confirm-bar__notice confirm-bar__notice--warning" :title="impact.join('\n')" data-edit-impact>
                    <span class="i-lucide-triangle-alert mt-0.5 size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
                    <span class="min-w-0">{{ impactText }}</span>
                </p>
            </Transition>
            <SameNameHint v-if="props.error === ''" :found="props.sameName" @open="(id: string) => emit('open-same', id)" />
            <div class="mt-2 flex flex-wrap items-center gap-1">
                <div v-if="intentOptions.length > 1" class="min-w-0" data-edit-intent @click="onIntentClick">
                    <SegmentedControl variant="raised" size="xs" :aria-label="text('edit.intent')" :model-value="props.intent" :options="intentOptions" @update:model-value="(value) => emit('update:intent', value as EditIntent)" />
                </div>
                <Button v-if="props.error !== '' && props.recheck" size="sm" variant="ghost" @click="emit('recheck')">{{ text("failure.recheck") }}</Button>
                <span class="flex-1" />
                <Button size="sm" variant="ghost" @click="emit('cancel')">{{ text("edit.cancel") }}</Button>
                <!-- 快捷键提示画在伪元素里；伪元素的字会算进读屏名，所以读屏名另写成“保存”。 -->
                <Button variant="primary" class="confirm-bar__save" size="sm" :disabled="!canSave" :aria-label="saveLabel" :data-shortcut="saveHint === '' ? undefined : saveHint" @click="emit('save')">{{ saveLabel }}</Button>
            </div>
        </template>
    </section>
</template>

<style scoped>
/* “发生了什么”藏起来时占位不变，淡出淡入（`visibility` 在淡出结束时才切换）。 */
.confirm-bar__note {
    transition: opacity var(--motion-fast) var(--ease-layout), visibility var(--motion-fast) var(--ease-layout);
}
.confirm-bar__note--hidden {
    opacity: 0;
    visibility: hidden;
}
/* 原因与变化：一条浅底的提示，变化用警告色、原因用危险色的字。 */
.confirm-bar__notice {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 8px 0 0;
    padding: 6px 8px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    line-height: 1.5;
}
.confirm-bar__notice--warning {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: var(--text-main);
}
.confirm-bar__notice--danger {
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--status-danger);
}
.confirm-bar__well {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 14px;
}
.confirm-bar__caption {
    margin: 0 0 6px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
/* 预览槽：往下压一层的浅纸，不画框；三行的高度一直留着，等预览、出原因时换字不换高。 */
.confirm-bar__slot {
    min-height: 92px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    padding: 10px 12px;
    font-size: var(--text-xs);
}
.confirm-bar__slot[data-tone="danger"] {
    background: var(--status-danger-bg);
}
.confirm-bar__lines {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0 12px;
    margin: 0;
    line-height: 24px;
}
.confirm-bar__lines dt {
    color: var(--text-muted);
}
.confirm-bar__lines dd {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
}
.confirm-bar__change {
    display: flex;
    align-items: center;
    gap: 6px;
    font-variant-numeric: tabular-nums;
}
.confirm-bar__change del {
    color: var(--text-muted);
}
.confirm-bar__change ins {
    font-weight: var(--weight-strong);
    text-decoration: none;
}
.confirm-bar__reason {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 0;
    line-height: 1.6;
}
.confirm-bar__slot[data-tone="danger"] .confirm-bar__reason {
    color: var(--status-danger);
}
.confirm-bar__reason-text {
    display: -webkit-box;
    min-width: 0;
    flex: 1;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
}
.confirm-bar__save[data-shortcut]::after {
    content: attr(data-shortcut);
    margin-left: 6px;
    font-size: var(--text-xs);
    opacity: 0.7;
}
</style>
