<script setup lang="ts">
import type {CompactionSetting, ModelConfig} from "@notnotype/nb-models/config";
import type {ModelRow} from "@notnotype/nb-models/contract";
import {Collapsible, FloatingWindow, Input, NumberInput, Select, Switch} from "@notnotype/nb-ui/components";
import {computed, reactive, ref, watch} from "vue";

import {useModelsText} from "../text";
import HeadersEditor from "./HeadersEditor.vue";

/**
 * 编辑模型的窗口（docs/specs/models/settings-pages.md 输出 9）；`model` 为 null 时是“手动添加”（只有自定义服务商有）。
 * 表单是这里的草稿，“保存”时校验，合格才交出模型配置，关闭不写；草稿与打开时不同时关窗先问（`dirty`）。目录模型的能力、上限与单价来自目录，只读。
 */
const props = withDefaults(defineProps<{
    open: boolean;
    /** 编辑的模型；null 是手动添加。 */
    model: ModelRow | null;
    /** 这家已有的模型 id，手动添加时查重。 */
    takenIds?: readonly string[];
    /** 所属服务商是登录型订阅账号（`key.kind === "login"`）：单价节显示“订阅包含”，不编辑美元单价。 */
    includedInPlan?: boolean;
    /** 保存进行中（父组件在写）。 */
    busy?: boolean;
    /** 保存失败的原因，显示在页脚。 */
    error?: string;
}>(), {takenIds: () => [], includedInPlan: false, busy: false, error: ""});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    /** 合格的模型配置；父组件写入成功后关掉对话框。 */
    (e: "save", model: ModelConfig): void;
}>();

const text = useModelsText();
const adding = computed(() => props.model === null);
type Overridable = ModelRow["overridden"][number];
const blank = (value: number | null | undefined): string => (value === null || value === undefined ? "" : String(value));
/**
 * 来源值在表单里的写法。“恢复来源值”就是把它填回表单：服务端存条目时去掉与来源值相同的字段，保存之后这个覆盖就没了，
 * 来源值以后随目录更新。
 */
const sourceForm = computed(() => {
    const source = props.model?.source ?? null;
    if (source === null || props.model === null) return null;
    return {
        name: source.name === props.model.id ? "" : source.name,
        contextWindow: blank(source.contextWindow),
        maxOutput: blank(source.maxOutput),
        vision: source.vision,
        reasoning: source.reasoning,
        price: source.price === null ? ["", "", "", ""] : source.price.map(String),
    };
});
/** 这个字段改过（行的 `overridden`），而且表单里现在还不是来源值；来源没给窗口时不能恢复成“不明”。 */
function canRestore(field: Overridable): boolean {
    const source = sourceForm.value;
    if (source === null || !(props.model?.overridden ?? []).includes(field)) return false;
    if (field === "contextWindow" && source.contextWindow === "") return false;
    return JSON.stringify(form[field]) !== JSON.stringify(source[field]);
}
function restore(field: Overridable): void {
    const source = sourceForm.value;
    if (source === null) return;
    if (field === "price") form.price = [...source.price];
    else Object.assign(form, {[field]: source[field]});
}
const form = reactive({id: "", name: "", group: "", contextWindow: "", maxOutput: "", vision: false, reasoning: false, compactMode: "follow" as "follow" | CompactionSetting["mode"], compactValue: "", price: ["", "", "", ""] as string[]});
const headers = ref<Record<string, string>>({});
/** 请求头里有没填完的行：保存要拦住，不悄悄丢掉它们。 */
const headersPending = ref(false);
const touched = ref(false);

/** 草稿的可比较形状：请求头按名称排序，交出的顺序不同不算改动。 */
const draftKey = (): string => JSON.stringify([{...form}, Object.entries(headers.value).sort(([a], [b]) => (a < b ? -1 : 1))]);
/** 打开时的草稿；有没保存的改动是现在的草稿与它不同，或请求头里还有没填完的行。 */
const baseline = ref("");
const dirty = computed(() => headersPending.value || draftKey() !== baseline.value);
const frame = ref<InstanceType<typeof FloatingWindow> | null>(null);
/** 宿主在同一个模型上再点编辑时把已开着的窗口提到最上；`dirty` 给宿主判断换模型前要不要先问。 */
defineExpose({raise: () => frame.value?.raise(), confirmDiscard: (): Promise<boolean> => frame.value?.confirmDiscard() ?? Promise.resolve(true), dirty});

// 只在打开时从当前的模型填一次（关掉再开丢掉没保存的改动）；开着时别处改了这个模型不打断正在填的表单（输出 16）。
watch(() => props.open, (open) => {
    if (!open) return;
    const model = props.model;
    touched.value = false;
    Object.assign(form, {
        id: model?.id ?? "",
        name: model === null || model.name === model.id ? "" : model.name,
        group: model?.group ?? "",
        contextWindow: blank(model?.contextWindow),
        maxOutput: blank(model?.maxOutput),
        vision: model?.vision ?? false,
        reasoning: model?.reasoning ?? false,
        compactMode: model?.compaction?.mode ?? "follow",
        compactValue: blank(model?.compaction?.value),
        price: model?.price === null || model?.price === undefined ? ["", "", "", ""] : model.price.map(String),
    });
    headers.value = {...model?.headers};
    headersPending.value = false;
    baseline.value = draftKey();
}, {immediate: true});

/** 三种模式的数值不是同一种量（窗口大小、百分比、token 数）：换模式时清掉，不让上一种模式的数字当成下一种的值通过校验。 */
function setCompactMode(mode: string): void {
    form.compactMode = mode as typeof form.compactMode;
    form.compactValue = "";
}

const positive = (value: string): boolean => /^[1-9]\d*$/u.test(value.trim());
const PRICE = /^\d+(\.\d+)?$/u;

const problems = computed(() => {
    const found: Partial<Record<"id" | "contextWindow" | "maxOutput" | "compactValue" | "price" | "headers", string>> = {};
    if (adding.value) {
        if (form.id.trim() === "") found.id = text("edit.required");
        else if (props.takenIds.includes(form.id.trim())) found.id = text("edit.idTaken");
    }
    // 窗口不明（目录没给、也没填）时必填。
    if (form.contextWindow.trim() === "") found.contextWindow = text("edit.required");
    else if (!positive(form.contextWindow)) found.contextWindow = text("edit.positive");
    if (form.maxOutput.trim() !== "" && !positive(form.maxOutput)) found.maxOutput = text("edit.positive");
    if (!props.includedInPlan && form.price.some((value) => value.trim() !== "" && !PRICE.test(value.trim()))) found.price = text("edit.nonNegative");
    // 预留量的基数可以留空（按窗口）；百分比与固定值要填，百分比不超过 100。
    const value = form.compactValue.trim();
    if (form.compactMode === "percent" && (!positive(value) || Number(value) > 100)) found.compactValue = text("edit.percent");
    else if (form.compactMode === "tokens" && !positive(value)) found.compactValue = text("edit.positive");
    else if (form.compactMode === "reserve" && value !== "" && !positive(value)) found.compactValue = text("edit.positive");
    if (headersPending.value) found.headers = text("edit.headersPending");
    return found;
});

const shown = (key: keyof typeof problems.value): string | undefined => (touched.value ? problems.value[key] : undefined);

function save(): void {
    touched.value = true;
    if (Object.keys(problems.value).length > 0) return;
    const name = form.name.trim();
    const group = form.group.trim();
    const optional = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> => (value === undefined ? {} : {[key]: value} as Record<K, V>);
    const base: ModelConfig = {
        id: adding.value ? form.id.trim() : props.model!.id,
        enabled: props.model?.enabled ?? true,
        ...optional("name", name === "" ? undefined : name),
        ...optional("group", group === "" ? undefined : group),
        ...optional("compaction", form.compactMode === "follow" ? undefined : {mode: form.compactMode, ...(form.compactValue.trim() === "" ? {} : {value: Number(form.compactValue)})} as CompactionSetting),
        ...optional("headers", Object.keys(headers.value).length === 0 ? undefined : headers.value),
    };
    const prices = form.price.map((value) => value.trim());
    emit("save", {
        ...base,
        // 来源模型的字段照表单交出：服务端存条目时去掉与来源值相同的，只留用户改过的。
        contextWindow: Number(form.contextWindow),
        ...(form.maxOutput.trim() === "" ? {} : {maxOutput: Number(form.maxOutput)}),
        vision: form.vision,
        reasoning: form.reasoning,
        // 推理档对话框里不编辑，原样带回（整条替换写入，漏了就丢了）。
        ...optional("efforts", props.model === null || props.model.efforts.length === 0 || props.model.origin === "source" ? undefined : [...props.model.efforts]),
        // 订阅模型运行时不按美元计价，保存时原样保留已有单价字段；其余模型全部留空是“未知”、填一部分时没填的按 0。
        price: props.includedInPlan
            ? (props.model?.price ?? null)
            : prices.every((value) => value === "") ? null : prices.map((value) => (value === "" ? 0 : Number(value))) as [number, number, number, number],
    });
}

/** 窗口不明的模型（行里的“缺上下文窗口”点进来）：打开就把焦点放在窗口字段，补完能直接保存。 */
const WINDOW_FIELD = "[data-field='contextWindow'] input, input[data-field='contextWindow']";
const windowMissing = computed(() => props.model !== null && props.model.contextWindow === null);
const COMPACT_MODES = computed(() => (["follow", "reserve", "percent", "tokens"] as const).map((value) => ({value, label: text(`edit.compactMode.${value}`)})));
const PRICE_LABELS = ["edit.priceInput", "edit.priceOutput", "edit.priceCacheRead", "edit.priceCacheWrite"] as const;
const title = computed(() => (props.model === null ? text("edit.addTitle") : text("edit.title", {name: props.model.name})));
</script>

<template>
    <FloatingWindow
        ref="frame"
        :open="open"
        size="md"
        :title="title"
        show-cancel
        closable
        :confirm-label="text('edit.save')"
        :cancel-label="text('edit.cancel')"
        :dirty="dirty"
        :busy="busy"
        :status="error"
        :initial-focus="windowMissing ? WINDOW_FIELD : undefined"
        data-model-edit-dialog
        @update:open="(value: boolean) => emit('update:open', value)"
        @confirm="save"
    >
        <div class="model-edit">
            <section class="model-edit__section">
                <h4>{{ text("edit.basic") }}</h4>
                <div class="model-edit__grid">
                    <label class="model-edit__field">
                        <span>{{ text("edit.id") }}</span>
                        <Input v-model="form.id" size="sm" :readonly="!adding" :invalid="shown('id') !== undefined" data-field="id" />
                        <small v-if="shown('id')" class="model-edit__problem">{{ shown("id") }}</small>
                    </label>
                    <label class="model-edit__field">
                        <span>{{ text("edit.name") }}<button v-if="canRestore('name')" type="button" class="model-edit__restore" data-restore="name" @click.prevent="restore('name')">{{ text("models.restoreSource") }}</button></span>
                        <Input v-model="form.name" size="sm" :placeholder="text('edit.namePlaceholder')" data-field="name" />
                    </label>
                    <label class="model-edit__field">
                        <span>{{ text("edit.group") }}</span>
                        <Input v-model="form.group" size="sm" :placeholder="text('edit.namePlaceholder')" data-field="group" />
                    </label>
                </div>
            </section>
            <section class="model-edit__section">
                <h4>{{ text("edit.capabilities") }}</h4>
                <div class="model-edit__grid">
                    <label class="model-edit__field">
                        <span>{{ text("edit.contextWindow") }}<button v-if="canRestore('contextWindow')" type="button" class="model-edit__restore" data-restore="contextWindow" @click.prevent="restore('contextWindow')">{{ text("models.restoreSource") }}</button></span>
                        <NumberInput v-model="form.contextWindow" :placeholder="text('edit.required')" :invalid="shown('contextWindow') !== undefined" data-field="contextWindow" />
                        <small v-if="shown('contextWindow')" class="model-edit__problem">{{ shown("contextWindow") }}</small>
                    </label>
                    <label class="model-edit__field">
                        <span>{{ text("edit.maxOutput") }}<button v-if="canRestore('maxOutput')" type="button" class="model-edit__restore" data-restore="maxOutput" @click.prevent="restore('maxOutput')">{{ text("models.restoreSource") }}</button></span>
                        <NumberInput v-model="form.maxOutput" :invalid="shown('maxOutput') !== undefined" data-field="maxOutput" />
                        <small v-if="shown('maxOutput')" class="model-edit__problem">{{ shown("maxOutput") }}</small>
                    </label>
                    <div class="model-edit__switch"><Switch v-model="form.vision" size="sm" :aria-label="text('caps.vision')" /><span>{{ text("caps.vision") }}</span><button v-if="canRestore('vision')" type="button" class="model-edit__restore" data-restore="vision" @click.prevent="restore('vision')">{{ text("models.restoreSource") }}</button></div>
                    <div class="model-edit__switch"><Switch v-model="form.reasoning" size="sm" :aria-label="text('caps.reasoning')" /><span>{{ text("caps.reasoning") }}</span><button v-if="canRestore('reasoning')" type="button" class="model-edit__restore" data-restore="reasoning" @click.prevent="restore('reasoning')">{{ text("models.restoreSource") }}</button></div>
                </div>
            </section>
            <section class="model-edit__section">
                <h4>{{ text("edit.price") }}</h4>
                <p v-if="includedInPlan" class="model-edit__hint" data-price-included>{{ text("models.priceIncluded") }}</p>
                <template v-else>
                    <p class="model-edit__hint">{{ text("edit.priceHint") }}<button v-if="canRestore('price')" type="button" class="model-edit__restore" data-restore="price" @click.prevent="restore('price')">{{ text("models.restoreSource") }}</button></p>
                    <div class="model-edit__grid model-edit__grid--four">
                        <label v-for="(label, index) in PRICE_LABELS" :key="label" class="model-edit__field" data-price-field>
                            <span>{{ text(label) }}</span>
                            <NumberInput v-model="form.price[index]" :invalid="shown('price') !== undefined" />
                        </label>
                    </div>
                    <small v-if="shown('price')" class="model-edit__problem">{{ shown("price") }}</small>
                </template>
            </section>
            <section class="model-edit__section">
                <h4>{{ text("edit.compaction") }}</h4>
                <div class="model-edit__grid">
                    <div class="model-edit__field">
                        <span>{{ text("edit.compactTrigger") }}</span>
                        <Select :model-value="form.compactMode" :options="COMPACT_MODES" size="sm" :aria-label="text('edit.compactTrigger')" data-field="compactMode" @update:model-value="setCompactMode" />
                    </div>
                    <label v-if="form.compactMode !== 'follow'" class="model-edit__field">
                        <span>{{ text(`edit.compactValue.${form.compactMode}`) }}</span>
                        <NumberInput v-model="form.compactValue" :placeholder="form.compactMode === 'reserve' ? text('edit.compactPlaceholder') : ''" :invalid="shown('compactValue') !== undefined" data-field="compactValue" />
                        <small v-if="shown('compactValue')" class="model-edit__problem">{{ shown("compactValue") }}</small>
                    </label>
                </div>
                <p v-if="form.compactMode === 'reserve'" class="model-edit__hint">{{ text("edit.compactHint") }}</p>
            </section>
            <Collapsible>
                <template #trigger>
                    <button type="button" class="model-edit__advanced"><span class="i-lucide-chevron-right model-edit__advanced-icon" aria-hidden="true" />{{ text("edit.advanced") }}<span class="model-edit__muted">{{ text("connection.headers.label") }}</span></button>
                </template>
                <div class="model-edit__advanced-body">
                    <HeadersEditor :headers="headers" :hint="text('edit.headersHint')" @commit="(next) => (headers = next)" @pending="(value) => (headersPending = value)" />
                    <small v-if="shown('headers')" class="model-edit__problem">{{ shown("headers") }}</small>
                </div>
            </Collapsible>
        </div>
    </FloatingWindow>
</template>

<style scoped>
.model-edit__restore {
    margin-left: var(--space-3);
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-text);
    font-size: var(--text-xs);
    cursor: pointer;
}

.model-edit {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.model-edit__section h4 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.model-edit__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-4) var(--space-5);
}

.model-edit__grid--four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
}

.model-edit__field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.model-edit__switch {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
}

.model-edit__hint {
    margin: 0 0 var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.model-edit__problem {
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.model-edit__advanced {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) 0;
    border: 0;
    background: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    cursor: pointer;
}

.model-edit__advanced-icon {
    transition: transform var(--motion-move) var(--ease-layout);
}

.model-edit__advanced[data-state="open"] .model-edit__advanced-icon {
    transform: rotate(90deg);
}

.model-edit__muted {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.model-edit__advanced-body {
    padding-top: var(--space-3);
}

@container (max-width: 520px) {
    .model-edit__grid,
    .model-edit__grid--four {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
