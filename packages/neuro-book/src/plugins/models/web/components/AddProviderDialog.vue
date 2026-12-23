<script setup lang="ts">
import {BLANK_API} from "@notnotype/nb-models/config";
import type {BlankTemplate, ProviderApi} from "@notnotype/nb-models/config";
import type {Template} from "@notnotype/nb-models/contract";
import {Badge, Button, FloatingWindow, Input, RadioGroup, Select} from "@notnotype/nb-ui/components";
import {computed, nextTick, reactive, ref, useId, watch} from "vue";

import {composing} from "../composing";
import {useModelsText} from "../text";
import ProviderIcon from "./ProviderIcon.vue";

/**
 * “添加服务商”窗口（docs/specs/models/settings-pages.md 输出 3）：按模板添加，模板分组、组内多列，每行有图标、名称、模型数。
 * 空白模板与有地区的模板进第二步（名称、地址、协议，或地区）；别的点一下就加。已添加过的模板不停用（同一个模板可以建多份），
 * 要登录、传输不支持的停用并写原因。
 *
 * 第二步的“返回”是页脚自己的按钮、不经窗口的关闭请求：窗口的取消按钮会随即关窗，退回第一步要的是另一个出口。关闭按钮与 Esc
 * 走窗口的 `dirty`：第二步里填过东西才问。
 */
export type AddInput = {template: string; region?: string; name?: string; baseUrl?: string; api?: ProviderApi};

const props = withDefaults(defineProps<{
    open: boolean;
    /** 模板表；null 是还在读。 */
    templates: readonly Template[] | null;
    /** 已经有实例的模板 id。 */
    added?: readonly string[];
    /** 添加失败或读模板失败的原因。 */
    error?: string;
    busy?: boolean;
}>(), {added: () => [], error: "", busy: false});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "add", input: AddInput): void;
}>();

const text = useModelsText();
/** 端口小字的 id：挂在“接口地址”输入框的 `aria-describedby` 上。 */
const portsId = useId();
const addedSet = computed(() => new Set(props.added));
const query = ref("");
/** 第二步的对象：空白模板或有地区的模板；null 是第一步。 */
const step = ref<Template | null>(null);
const form = reactive({name: "", baseUrl: "", api: "openai-completions" as ProviderApi, region: ""});
const touched = ref(false);
const root = ref<HTMLElement | null>(null);
/** 进第二步时表单的样子：有没保存的改动是现在的表单与它不同。 */
const formAtStep = ref("");
const dirty = computed(() => step.value !== null && JSON.stringify(form) !== formAtStep.value);
const frame = ref<InstanceType<typeof FloatingWindow> | null>(null);
/** 宿主再点“添加服务商”时把已开着的窗口提到最上，不开第二个。 */
defineExpose({raise: () => frame.value?.raise()});

watch(() => props.open, (open) => {
    if (!open) return;
    query.value = "";
    step.value = null;
    touched.value = false;
});

const GROUPS = ["international", "china", "gateway", "other", "custom"] as const;
const BLANK_KEY: Record<BlankTemplate, "openai" | "anthropic" | "gemini" | "local"> = {"blank-openai": "openai", "blank-anthropic": "anthropic", "blank-gemini": "gemini", "blank-local": "local"};
/** 本机服务第二步预填的地址：三个常见服务里 Ollama 最常见；别的两个的端口写在地址下面的小字里。不是模板字段，模板没有地址。 */
const LOCAL_URL = "http://localhost:11434/v1";

/** 模板的显示名：空白模板按界面语言，别的用目录里的名字。 */
function nameOf(template: Template): string {
    return template.blank ? text(`add.blank.${BLANK_KEY[template.id as BlankTemplate]}.name`) : template.name;
}
/** 登录型模板（用 ChatGPT 订阅登录）说明它不要 API Key、用的是订阅额度。 */
const hintOf = (template: Template): string => (template.blank ? text(`add.blank.${BLANK_KEY[template.id as BlankTemplate]}.hint`) : template.access === "login" && template.addable ? text("add.login.hint") : "");
const regionName = (id: string): string => (id === "global" || id === "cn" ? text(`add.region.${id}`) : id);

/** 搜索按名称、id、地区名、提示语与分组名匹配：搜“Ollama”“自定义”都找得到本机服务。 */
function matches(template: Template, needle: string): boolean {
    if (needle === "") return true;
    const haystack = [nameOf(template), template.id, hintOf(template), text(`add.group.${template.group}`), ...template.regions.map((region) => regionName(region.id))];
    return haystack.some((item) => item.toLowerCase().includes(needle));
}

const sections = computed(() => {
    const needle = query.value.trim().toLowerCase();
    const list = (props.templates ?? []).filter((template) => matches(template, needle));
    return GROUPS.map((group) => ({group, templates: list.filter((template) => template.group === group)})).filter((section) => section.templates.length > 0);
});
/** 键盘顺序里第一个能点的（搜索框里回车选它）。 */
const firstAddable = computed(() => sections.value.flatMap((section) => section.templates).find((template) => template.addable) ?? null);

const reasonText = (template: Template): string => {
    switch (template.reason) {
        case "login": return text("add.reason.login");
        case "transport": return text("add.reason.transport");
        case "unsupported-auth": return text("add.reason.unsupportedAuth");
        case "needs-address": return text("add.reason.needsAddress");
        case null: return "";
    }
};

const API_OPTIONS = [
    {value: "openai-completions", label: "OpenAI Chat Completions"},
    {value: "openai-responses", label: "OpenAI Responses"},
    {value: "anthropic-messages", label: "Anthropic Messages"},
    {value: "google-generative-ai", label: "Google Gemini"},
];

/** 地址要以 http:// 或 https:// 开头、能解析；写进去用不了的地址在这里拦住。 */
const urlProblem = computed(() => {
    const value = form.baseUrl.trim();
    if (value === "") return "";
    try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? "" : text("connection.url.invalid");
    } catch {
        return text("connection.url.invalid");
    }
});

let opener: string | null = null;
function choose(template: Template): void {
    if (!template.addable || props.busy) return;
    if (!template.blank && template.regions.length === 0) {
        emit("add", {template: template.id});
        return;
    }
    opener = template.id;
    const local = template.id === "blank-local";
    Object.assign(form, {name: local ? nameOf(template) : "", baseUrl: local ? LOCAL_URL : "", api: template.blank ? BLANK_API[template.id as BlankTemplate] : "openai-completions", region: template.regions[0]?.id ?? ""});
    touched.value = false;
    formAtStep.value = JSON.stringify(form);
    step.value = template;
}

/** 回车选第一个命中的模板（搜索框里）。 */
function pickFirst(event: KeyboardEvent): void {
    if (composing(event)) return;
    event.preventDefault();
    if (firstAddable.value !== null) choose(firstAddable.value);
}

function createOnEnter(event: KeyboardEvent): void {
    if (!composing(event)) create();
}

function create(): void {
    const template = step.value;
    if (template === null) return;
    touched.value = true;
    if (template.blank) {
        if (form.name.trim() === "" || form.baseUrl.trim() === "" || urlProblem.value !== "") return;
        emit("add", {template: template.id, name: form.name.trim(), baseUrl: form.baseUrl.trim(), api: form.api});
        return;
    }
    emit("add", {template: template.id, ...(form.region === "" ? {} : {region: form.region})});
}

// 进第二步：焦点放进第一个输入；返回第一步：焦点回到被点的那个模板。
watch(step, async (value) => {
    await nextTick();
    if (value !== null) {
        root.value?.querySelector<HTMLElement>("input")?.focus();
        return;
    }
    if (opener !== null) document.body.querySelector<HTMLElement>(`[data-add-provider="${CSS.escape(opener)}"]`)?.focus();
});
</script>

<template>
    <FloatingWindow
        ref="frame"
        :open="open"
        size="lg"
        :title="text('add.title')"
        :show-footer="step !== null"
        closable
        :dirty="dirty"
        :busy="busy"
        :status="step !== null ? error : ''"
        data-add-provider-dialog
        initial-focus="[data-add-provider-search] input, input[data-add-provider-search]"
        @update:open="(value: boolean) => emit('update:open', value)"
    >
        <div v-if="step === null" class="add-provider">
            <Input v-model="query" size="sm" icon-class="i-lucide-search" :placeholder="text('add.search')" :aria-label="text('add.search')" data-add-provider-search @keydown.enter="pickFirst" />
            <p v-if="error !== ''" class="add-provider__error" role="alert">{{ error }}</p>
            <p v-if="templates === null" class="add-provider__muted">{{ text("add.loading") }}</p>
            <p v-else-if="sections.length === 0" class="add-provider__muted">{{ text("add.noMatch") }}</p>
            <div v-else class="add-provider__sections">
                <section v-for="section in sections" :key="section.group" class="add-provider__section" :data-add-group="section.group">
                    <h4 class="add-provider__group">{{ text(`add.group.${section.group}`) }}</h4>
                    <ul class="add-provider__list">
                        <li v-for="template in section.templates" :key="template.id">
                            <button
                                type="button"
                                class="add-provider__row nb-ui-focus-ring-inset"
                                :disabled="!template.addable || busy"
                                :data-add-provider="template.id"
                                @click="choose(template)"
                            >
                                <ProviderIcon :icon="null" :template="template.logo ?? template.id" :name="nameOf(template)" :size="20" />
                                <span class="add-provider__name">
                                    <span class="add-provider__title">{{ nameOf(template) }}</span>
                                    <span v-if="hintOf(template) !== ''" class="add-provider__muted">{{ hintOf(template) }}</span>
                                    <span v-else-if="!template.addable" class="add-provider__muted">{{ reasonText(template) }}</span>
                                    <span v-else-if="template.modelCount > 0" class="add-provider__muted">{{ text("add.models", {count: template.modelCount}) }}<template v-if="template.regions.length > 0"> · {{ template.regions.map((region) => regionName(region.id)).join(" / ") }}</template></span>
                                </span>
                                <Badge v-if="template.addable && template.access === 'keyless'" size="sm" variant="soft" tone="success">{{ text("add.keyless") }}</Badge>
                                <span v-if="addedSet.has(template.id)" class="add-provider__added"><Badge size="sm" variant="soft">{{ text("add.added") }}</Badge><span class="add-provider__muted">{{ text("add.another") }}</span></span>
                            </button>
                        </li>
                    </ul>
                </section>
            </div>
        </div>
        <div v-else ref="root" class="add-provider__form">
            <template v-if="step.blank">
                <label class="add-provider__field">
                    <span>{{ text("add.customName") }}</span>
                    <Input v-model="form.name" size="sm" :invalid="touched && form.name.trim() === ''" data-field="name" @keydown.enter="createOnEnter" />
                </label>
                <!-- 说明与错误放在 label 外：放在里面它们会并进输入框的可访问名称；端口小字用 aria-describedby 挂回输入框。 -->
                <div class="add-provider__field">
                    <label class="add-provider__field">
                        <span>{{ text("add.customUrl") }}</span>
                        <Input v-model="form.baseUrl" size="sm" placeholder="https://example.com/v1" :aria-describedby="step.id === 'blank-local' ? portsId : undefined" :invalid="(touched && form.baseUrl.trim() === '') || (touched && urlProblem !== '')" data-field="baseUrl" @keydown.enter="createOnEnter" />
                    </label>
                    <small v-if="touched && urlProblem !== ''" class="add-provider__error" role="alert">{{ urlProblem }}</small>
                    <small v-if="step.id === 'blank-local'" :id="portsId" class="add-provider__muted" data-add-ports>{{ text("add.blank.local.ports") }}</small>
                </div>
                <div class="add-provider__field">
                    <span>{{ text("connection.api.label") }}</span>
                    <Select v-model="form.api" :options="API_OPTIONS" size="sm" :aria-label="text('connection.api.label')" />
                </div>
            </template>
            <fieldset v-else class="add-provider__field add-provider__regions">
                <legend>{{ text("add.region.label") }}</legend>
                <RadioGroup v-model="form.region" :options="step.regions.map((region) => ({value: region.id, label: regionName(region.id), description: region.baseUrl}))" size="sm" :aria-label="text('add.region.label')" data-region-group />
            </fieldset>
        </div>
        <template #footer>
            <Button variant="secondary" :disabled="busy" @click="step = null">{{ text("add.back") }}</Button>
            <Button variant="primary" :disabled="busy" @click="create">{{ text("add.create") }}</Button>
        </template>
    </FloatingWindow>
</template>

<style scoped>
.add-provider {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.add-provider__sections {
    display: flex;
    max-height: 420px;
    flex-direction: column;
    gap: var(--space-4);
    overflow-y: auto;
}

.add-provider__group {
    margin: 0 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

/* 组内多列：对话框装得下两列就两列，窄屏一列。 */
.add-provider__list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
    gap: 0 var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}

.add-provider__row {
    display: flex;
    width: 100%;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
}

.add-provider__row:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.add-provider__row:disabled {
    cursor: not-allowed;
    opacity: 0.6;
}

.add-provider__name {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    font-size: var(--text-sm);
}

.add-provider__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.add-provider__added {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
}

.add-provider__muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.add-provider__error {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.add-provider__form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.add-provider__field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.add-provider__regions {
    margin: 0;
    padding: 0;
    border: 0;
}

</style>
