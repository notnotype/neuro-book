<script setup lang="ts">
/**
 * 模板建书台（同名 .md）：新建作品的三步居中模态（择书格、题书名、启程），书架的例外同作品信息对话框。外框宽高在三步里恒定
 * （`STUDIO_WIDTH` 与 `STUDIO_HEIGHT`）：左栏的立体书封与预置资产常驻，右栏只换内容、自己滚动，所以切步不改变框的尺寸。
 * 只收集输入；创建与打开作品交给宿主。《星瑕》这类示例书在步骤 1 就能“一键装入”，不经过后面两步。
 *
 * 校验同作品信息对话框：能事先防住的（没选模板、书名空着）让按钮不可用，提交之后才知道的失败由宿主经 `status` 写在页脚状态行。
 */
import {Button, Field, FilterBar, Input, ModalDialog, Select, Switch} from "@notnotype/nb-ui/components";
import type {FilterBarOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import ColorSwatches from "nbook/ui/color/ColorSwatches.vue";
import {computed, nextTick, ref, useId, watch} from "vue";

import {textOf} from "nbook/shared/localized-text";

import {PROJECT_COLOR_PATTERN, PROJECT_DESCRIPTION_MAX_LENGTH, PROJECT_TITLE_MAX_LENGTH} from "../../shared/contracts";
import type {TemplateInfo} from "../../shared/contracts";
import {projectDirectoryName} from "../../shared/directory-name";
import {coverFileProblem} from "../cover-file";
import type {LaunchScene, ProjectCoverChange, ProjectInfoField, ProjectTemplateChoice} from "../shelf-page";
import {availableFilters, changedOptionValues, defaultStartMode, filterTemplates, initialOptionValues, sampleBookTitle, START_MODES, studioDirty, studioSwatches} from "../studio-model";
import type {StudioFilter} from "../studio-model";
import {useProjectsText} from "../text";
import BookCover from "./BookCover.vue";

defineOptions({name: "TemplateStudioDialog", inheritAttrs: false});

/** 建书台提交的内容：宿主据此新建、传封面、记作品目录、打开作品。`color` 为 null 表示沿用模板的封面预设色（服务端已写）。 */
export interface StudioSubmit {
    readonly template: ProjectTemplateChoice;
    readonly title: string;
    readonly description: string;
    readonly color: string | null;
    readonly parent: string;
    readonly cover: ProjectCoverChange;
    readonly scene: LaunchScene;
}

const props = withDefaults(defineProps<{
    open: boolean;
    /** 可选模板；null 为还在取。 */
    templates: ReadonlyArray<TemplateInfo> | null;
    /** 取模板失败的原因，已按当前语言写好。 */
    templatesError?: string;
    busy?: boolean;
    /** 新作品放在哪个目录下（受控，`update:location`）。 */
    location?: string;
    /** 宿主交回的提交失败原因，写在页脚状态行。 */
    status?: string;
    /** 服务端针对某个字段的拒绝（同名目录、书名或父目录不合规），已按当前语言写好：建书台回到第二步、标红并聚焦那个字段。 */
    fieldErrors?: Partial<Record<ProjectInfoField, string>>;
}>(), {templatesError: "", busy: false, location: "", status: "", fieldErrors: () => ({})});

const emit = defineEmits<{
    (event: "submit", values: StudioSubmit): void;
    /** 示例书一键装入：不经过后两步，书名取模板里的书名。 */
    (event: "install-sample", values: {readonly template: ProjectTemplateChoice; readonly title: string}): void;
    (event: "cancel"): void;
    (event: "update:location", path: string): void;
    (event: "browse-location"): void;
    (event: "retry-templates"): void;
    /** 熟练作者的出口：关掉建书台，打开只有书名与简介的快速新建。 */
    (event: "quick-blank"): void;
}>();

/** 外框尺寸：三步里不变；窄视口收到容器宽高减去边距。 */
const STUDIO_WIDTH = "min(1040px, calc(100cqw - 32px))";
const STUDIO_HEIGHT = "min(640px, calc(100cqh - 32px))";
const STEPS = [1, 2, 3] as const;
const COVER_WIDTH = 168;

const port = useText();
const text = useProjectsText();
const uid = useId();

const step = ref<1 | 2 | 3>(1);
const filter = ref<StudioFilter>("all");
const selectedId = ref<string | null>(null);
const title = ref("");
const description = ref("");
/** null 沿用模板的封面预设色。 */
const color = ref<string | null>(null);
const coverChange = ref<ProjectCoverChange>({kind: "keep"});
const coverPreview = ref<string | null>(null);
const coverProblem = ref("");
const optionValues = ref<Record<string, string | boolean>>({});
const startMode = ref<LaunchScene>("writing");
const locationOpen = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const rootRef = ref<HTMLElement | null>(null);
const opened = ref({location: ""});

const localized = (value: {readonly "zh-CN": string; readonly "en-US": string}): string => textOf(value, port.locale.value);

const FILTER_ICONS: Readonly<Record<StudioFilter, string>> = {
    all: "i-lucide-layout-grid",
    novel: "i-lucide-book-open",
    sample: "i-lucide-book-marked",
    extension: "i-lucide-puzzle",
};

const filters = computed(() => availableFilters(props.templates ?? []));
const filterOptions = computed<FilterBarOption[]>(() =>
    filters.value.map((value) => ({
        value,
        label: filterLabel(value),
        iconClass: FILTER_ICONS[value],
    })),
);
const shown = computed(() => filterTemplates(props.templates ?? [], filter.value));
const selected = computed(() => props.templates?.find((template) => template.id === selectedId.value) ?? null);
const accent = computed(() => selected.value?.accent.color ?? "#6b7280");
const shownColor = computed(() => color.value ?? accent.value);
const swatches = computed(() => studioSwatches(accent.value));
const isSample = computed(() => selected.value?.group === "sample");
const optionEntries = computed(() => Object.entries(selected.value?.options ?? {}));
const previewTitle = computed(() => {
    const typed = title.value.trim();
    if (typed !== "") return typed;
    return selected.value === null ? "" : localized(selected.value.title);
});
const coverSrc = computed(() => (coverChange.value.kind === "remove" ? null : coverPreview.value));
const folderName = computed(() => (title.value.trim() === "" ? "" : projectDirectoryName(title.value.trim())));
const locationValue = computed(() => props.location.replace(/[/\\]+$/u, ""));
const hasCover = computed(() => coverSrc.value !== null);
const stepTitle = (value: 1 | 2 | 3): string => text(value === 1 ? "studio.steps.pick" : value === 2 ? "studio.steps.compose" : "studio.steps.start");
const filterLabel = (value: StudioFilter): string => text(`studio.filters.${value}`);
const caption = computed(() => (selected.value === null ? "" : text(`studio.caption.${selected.value.group}`)));

/** 能提交时的值；不能时为 null，“创建并进入”不可用。规则同作品信息对话框，服务端仍是最终判定。 */
const submittable = computed<StudioSubmit | null>(() => {
    const template = selected.value;
    if (template === null) return null;
    const trimmed = title.value.trim();
    if (trimmed === "" || Array.from(trimmed).length > PROJECT_TITLE_MAX_LENGTH) return null;
    if (Array.from(description.value).length > PROJECT_DESCRIPTION_MAX_LENGTH) return null;
    if (color.value !== null && !PROJECT_COLOR_PATTERN.test(color.value)) return null;
    if (locationValue.value.trim() === "") return null;
    const options = changedOptionValues(template, optionValues.value);
    return {
        template: {id: template.id, ...(options === undefined ? {} : {options})},
        title: trimmed,
        description: description.value.trim(),
        color: color.value,
        parent: locationValue.value,
        cover: coverChange.value,
        scene: startMode.value,
    };
});

const dirty = computed(() => studioDirty({
    step: step.value,
    title: title.value,
    description: description.value,
    colorChanged: color.value !== null,
    coverChanged: coverChange.value.kind !== "keep",
    optionsChanged: selected.value !== null && changedOptionValues(selected.value, optionValues.value) !== undefined,
    locationChanged: props.location !== opened.value.location,
}));
/**
 * 宿主交回的失败原因与字段错误各留一份本地的：用户改了书名、简介或位置，旧的拒绝就不再成立，当场收掉；宿主那边要等下一次提交
 * 才会清，期间界面不能一直挂着过期的红字。
 */
const serverStatus = ref(props.status);
const serverErrors = ref<Partial<Record<ProjectInfoField, string>>>(props.fieldErrors);
const status = computed(() => coverProblem.value || serverStatus.value);
const errorOf = (field: ProjectInfoField): string => serverErrors.value[field] ?? "";
const FIELD_CONTROLS: Record<ProjectInfoField, string> = {
    title: "input[data-project-title], [data-project-title] input",
    description: "input[data-project-description], [data-project-description] input",
    location: "input[data-project-location-input], [data-project-location-input] input",
};

watch([() => props.status, () => props.fieldErrors], ([message, errors]) => {
    serverStatus.value = message;
    serverErrors.value = errors;
    const field = (["title", "location", "description"] as const).find((name) => errors[name] !== undefined);
    if (field === undefined) return;
    // 字段在第二步：人在第三步（创建时才被服务端拒绝）时退回去，别让用户对着看不到的字段猜。
    if (field === "location") locationOpen.value = true;
    if (step.value === 2) void nextTick(() => focusField(field));
    else {
        pendingFocus = field;
        step.value = 2;
    }
});
watch([title, description, () => props.location], () => {
    serverStatus.value = "";
    serverErrors.value = {};
});

/** 退回第二步之后要聚焦的字段；内容进场（`onPaneEntered`）时交出。 */
let pendingFocus: ProjectInfoField | null = null;
function focusField(field: ProjectInfoField): void {
    rootRef.value?.querySelector<HTMLElement>(FIELD_CONTROLS[field])?.focus();
}

// 每次打开按初值重置：上次的输入不带到下一次。
watch(() => props.open, (open) => {
    if (!open) return;
    step.value = 1;
    filter.value = "all";
    selectedId.value = null;
    title.value = "";
    description.value = "";
    color.value = null;
    coverChange.value = {kind: "keep"};
    revokePreview();
    coverProblem.value = "";
    optionValues.value = {};
    startMode.value = "writing";
    locationOpen.value = false;
    opened.value = {location: props.location};
    // 模板在打开之前就取到了（空书架要靠它决定样书卡）：下面按模板到达触发的默认选择不会再来一次，这里补上。
    const first = props.templates?.[0];
    if (first !== undefined) choose(first.id);
}, {immediate: true});

// 模板取到之后默认选第一个；换了分类而选中的不在其中时，选这一类的第一个。
watch([() => props.templates, shown], () => {
    if (props.templates === null || props.templates.length === 0) return;
    if (selectedId.value === null) choose(props.templates[0]!.id);
}, {immediate: true});
watch(filter, () => {
    const first = shown.value[0];
    if (first !== undefined && !shown.value.some((template) => template.id === selectedId.value)) choose(first.id);
});

function choose(id: string): void {
    if (selectedId.value === id) return;
    selectedId.value = id;
    const template = props.templates?.find((entry) => entry.id === id);
    if (template === undefined) return;
    // 换模板：主题色回到新模板的预设，选项回到它的缺省，启程方式回到它声明的起始场景；书名、简介与封面是作者的输入，保留。
    color.value = null;
    optionValues.value = initialOptionValues(template);
    startMode.value = defaultStartMode(template);
}

function revokePreview(): void {
    if (coverPreview.value !== null) URL.revokeObjectURL(coverPreview.value);
    coverPreview.value = null;
}

function onUpdateOpen(open: boolean): void {
    if (!open) emit("cancel");
}

async function go(next: 1 | 2 | 3): Promise<void> {
    if (props.busy || next === step.value) return;
    // 往后走要先选好模板、题好书名；往回走不限。
    if (next >= 2 && selected.value === null) return;
    if (next === 3 && title.value.trim() === "") return;
    step.value = next;
}

/** 新一步的内容进场之后（`out-in`：旧的先退场）把焦点交给它的第一个输入：第二步是书名。 */
function onPaneEntered(): void {
    if (step.value !== 2) return;
    const field = pendingFocus ?? "title";
    pendingFocus = null;
    focusField(field);
}

function chooseCover(): void {
    fileInput.value?.click();
}

function onCoverFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) return;
    const problem = coverFileProblem(file);
    if (problem !== null) {
        coverProblem.value = text(problem === "type" ? "studio.compose.coverType" : "studio.compose.coverTooLarge");
        return;
    }
    coverProblem.value = "";
    revokePreview();
    coverPreview.value = URL.createObjectURL(file);
    coverChange.value = {kind: "set", file};
}

function removeCover(): void {
    revokePreview();
    coverProblem.value = "";
    coverChange.value = {kind: "remove"};
}

function onColor(value: string | null): void {
    color.value = value !== null && value.toLowerCase() === accent.value.toLowerCase() ? null : value;
}

function setOption(key: string, value: string | boolean): void {
    optionValues.value = {...optionValues.value, [key]: value};
}

function onFilter(value: string): void {
    if (filters.value.some((entry) => entry === value)) filter.value = value as StudioFilter;
}

function installSample(): void {
    const template = selected.value;
    if (template === null || props.busy || template.group !== "sample") return;
    emit("install-sample", {template: {id: template.id}, title: sampleBookTitle(localized(template.title))});
}

function onNext(): void {
    if (step.value === 1) void go(2);
    else if (step.value === 2) void go(3);
    else if (submittable.value !== null && !props.busy) emit("submit", submittable.value);
}

/** 当前步能不能往下：步骤 1 要选了模板，步骤 2 要书名与保存位置，步骤 3 要整体能提交。 */
const canNext = computed(() => {
    if (step.value === 1) return selected.value !== null;
    if (step.value === 2) return title.value.trim() !== "" && locationValue.value.trim() !== "";
    return submittable.value !== null;
});
</script>

<template>
    <!-- 挡页面：例外，同作品信息对话框（新建作品保持居中模态）；外框尺寸在三步里恒定，内容在右栏里滚动 -->
    <ModalDialog
        :open="open"
        :title="text('studio.title')"
        :width="STUDIO_WIDTH"
        :height="STUDIO_HEIGHT"
        :max-height="STUDIO_HEIGHT"
        :busy="busy"
        :dirty="dirty"
        :status="status"
        flush
        body-class="studio__body"
        @update:open="onUpdateOpen"
    >
        <div ref="rootRef" class="studio" data-template-studio :data-step="step">
            <aside class="studio__aside" :aria-label="text('studio.preview')">
                <div class="studio__shelf-light" aria-hidden="true"></div>
                <div class="studio__book" data-studio-cover>
                    <BookCover
                        :id="selected?.id ?? 'new'"
                        :title="previewTitle"
                        :color="shownColor"
                        :src="coverSrc"
                        :width="COVER_WIDTH"
                        :caption="caption"
                    />
                </div>
                <p class="studio__mood" data-studio-mood>{{ selected === null ? '' : localized(selected.accent.mood) }}</p>
                <div v-if="selected !== null && selected.preview.length > 0" class="studio__assets" data-studio-assets>
                    <h3 class="studio__assets-title">{{ text('studio.preview') }}</h3>
                    <ul class="studio__asset-list">
                        <li v-for="(line, index) in selected.preview" :key="index">{{ localized(line) }}</li>
                    </ul>
                </div>
            </aside>

            <section class="studio__main">
                <ol class="studio__steps" :aria-label="text('studio.stepsLabel')">
                    <li v-for="entry in STEPS" :key="entry">
                        <button
                            type="button"
                            class="studio__step"
                            :class="{'studio__step--current': step === entry, 'studio__step--done': step > entry}"
                            :aria-current="step === entry ? 'step' : undefined"
                            :disabled="busy || (entry > step && !canNext)"
                            :data-studio-step="entry"
                            @click="go(entry)"
                        >
                            <span class="studio__step-no" aria-hidden="true">{{ entry }}</span>
                            <span>{{ stepTitle(entry) }}</span>
                        </button>
                    </li>
                </ol>

                <div class="studio__content">
                    <Transition name="studio-step" mode="out-in" @after-enter="onPaneEntered">
                        <div v-if="step === 1" key="pick" class="studio__pane" data-studio-pane="pick">
                            <div v-if="templates === null && templatesError === ''" class="studio__quiet" role="status" aria-busy="true">{{ text('studio.loading') }}</div>
                            <div v-else-if="templates === null" class="studio__quiet" role="alert">
                                <p>{{ templatesError }}</p>
                                <Button variant="secondary" size="sm" data-studio-retry @click="emit('retry-templates')">{{ text('studio.retry') }}</Button>
                            </div>
                            <template v-else>
                                <FilterBar
                                    :model-value="filter"
                                    :options="filterOptions"
                                    size="sm"
                                    :aria-label="text('studio.filtersLabel')"
                                    data-studio-filters
                                    @update:model-value="(value) => onFilter(String(value))"
                                />
                                <div v-if="shown.length === 0" class="studio__quiet">{{ text('studio.emptyFilter') }}</div>
                                <div v-else class="studio__list" role="radiogroup" :aria-label="text('studio.listLabel')" data-studio-templates>
                                    <label
                                        v-for="template in shown"
                                        :key="template.id"
                                        class="studio__row"
                                        :class="{'studio__row--on': template.id === selectedId}"
                                        :data-studio-template="template.id"
                                    >
                                        <input type="radio" class="studio__radio" name="studio-template" :value="template.id" :checked="template.id === selectedId" @change="choose(template.id)">
                                        <span class="studio__dot" :style="{background: template.accent.color}" aria-hidden="true"></span>
                                        <span class="studio__row-text">
                                            <span class="studio__row-title">{{ localized(template.title) }}</span>
                                            <span class="studio__row-summary">{{ localized(template.summary) }}</span>
                                        </span>
                                        <span class="studio__row-tag">{{ text(`studio.caption.${template.group}`) }}</span>
                                        <span class="i-lucide-check studio__check" aria-hidden="true"></span>
                                    </label>
                                </div>
                            </template>
                        </div>

                        <form v-else-if="step === 2" key="compose" class="studio__pane" data-studio-pane="compose" @submit.prevent="onNext">
                            <Field :for="`${uid}-title`" :label="text('studio.compose.title')" required :error="errorOf('title')">
                                <Input v-model="title" :maxlength="PROJECT_TITLE_MAX_LENGTH" :disabled="busy" data-project-title />
                            </Field>
                            <Field :label="text('studio.compose.description')" :error="errorOf('description')">
                                <Input v-model="description" :maxlength="PROJECT_DESCRIPTION_MAX_LENGTH" :placeholder="text('studio.compose.descriptionPlaceholder')" :disabled="busy" data-project-description />
                            </Field>
                            <div class="studio__field">
                                <span class="studio__label">{{ text('studio.compose.color') }}</span>
                                <ColorSwatches
                                    :model-value="shownColor"
                                    :colors="swatches"
                                    :custom-label="text('studio.compose.custom')"
                                    :label="text('studio.compose.color')"
                                    :disabled="busy"
                                    data-project-color
                                    @update:model-value="onColor"
                                />
                            </div>
                            <div class="studio__field">
                                <span class="studio__label">{{ text('studio.compose.coverLabel') }}</span>
                                <div class="studio__cover-actions">
                                    <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" hidden data-project-cover-input @change="onCoverFile">
                                    <Button variant="secondary" size="sm" :disabled="busy" data-project-cover-pick @click="chooseCover">{{ text(hasCover ? 'studio.compose.replaceCover' : 'studio.compose.uploadCover') }}</Button>
                                    <Button v-if="hasCover" variant="ghost" size="sm" :disabled="busy" data-project-cover-remove @click="removeCover">{{ text('studio.compose.removeCover') }}</Button>
                                </div>
                            </div>
                            <div v-if="optionEntries.length > 0" class="studio__options" data-studio-options>
                                <span class="studio__label">{{ text('studio.compose.options') }}</span>
                                <template v-for="[key, option] in optionEntries" :key="key">
                                    <Switch
                                        v-if="option.kind === 'boolean'"
                                        :model-value="optionValues[key] === true"
                                        :label="localized(option.title)"
                                        :disabled="busy"
                                        :data-studio-option="key"
                                        @update:model-value="(value: boolean) => setOption(key, value)"
                                    />
                                    <Field v-else :label="localized(option.title)">
                                        <Select
                                            v-if="option.kind === 'choice'"
                                            :model-value="String(optionValues[key] ?? '')"
                                            :options="option.choices.map((choice) => ({value: choice.value, label: localized(choice.title)}))"
                                            :disabled="busy"
                                            :data-studio-option="key"
                                            @update:model-value="(value: string) => setOption(key, value)"
                                        />
                                        <Input v-else :model-value="String(optionValues[key] ?? '')" :disabled="busy" :data-studio-option="key" @update:model-value="(value: string) => setOption(key, value)" />
                                    </Field>
                                </template>
                            </div>
                            <div class="studio__location" data-project-location>
                                <button v-if="!locationOpen" type="button" class="studio__location-line" data-studio-location-toggle @click="locationOpen = true">
                                    <span class="studio__label">{{ text('studio.compose.location') }}</span>
                                    <span class="studio__path" data-project-folder>{{ locationValue }}{{ folderName === '' ? '' : `/${folderName}` }}</span>
                                    <span class="i-lucide-chevron-down" aria-hidden="true"></span>
                                </button>
                                <Field v-else :label="text('studio.compose.location')" :error="errorOf('location')">
                                    <div class="studio__location-edit">
                                        <Input :model-value="location" :disabled="busy" class="studio__path-input" data-project-location-input @update:model-value="emit('update:location', $event)">
                                            <template #suffix>
                                                <span v-if="folderName !== ''" class="studio__folder" data-project-folder>/{{ folderName }}</span>
                                            </template>
                                        </Input>
                                        <Button variant="secondary" :disabled="busy" data-project-browse @click="emit('browse-location')">{{ text('studio.compose.browse') }}</Button>
                                    </div>
                                </Field>
                            </div>
                            <button type="submit" hidden tabindex="-1" aria-hidden="true" />
                        </form>

                        <div v-else key="start" class="studio__pane" data-studio-pane="start">
                            <h3 class="studio__heading">{{ text('studio.start.heading') }}</h3>
                            <div class="studio__list" role="radiogroup" :aria-label="text('studio.start.heading')" data-studio-start>
                                <label v-for="mode in START_MODES" :key="mode" class="studio__row" :class="{'studio__row--on': startMode === mode}" :data-studio-start-mode="mode">
                                    <input type="radio" class="studio__radio" name="studio-start" :value="mode" :checked="startMode === mode" :disabled="busy" @change="startMode = mode">
                                    <span class="studio__row-text">
                                        <span class="studio__row-title">{{ text(`studio.start.${mode}.title`) }}</span>
                                        <span class="studio__row-summary">{{ text(`studio.start.${mode}.text`) }}</span>
                                    </span>
                                    <span class="i-lucide-check studio__check" aria-hidden="true"></span>
                                </label>
                            </div>
                        </div>
                    </Transition>
                </div>
            </section>
        </div>

        <template #footer-leading>
            <Button v-if="step === 1" variant="ghost" :disabled="busy" data-studio-quick-blank @click="emit('quick-blank')">{{ text('studio.quickBlank') }}</Button>
            <Button v-else variant="ghost" :disabled="busy" data-studio-back @click="go(step === 3 ? 2 : 1)">{{ text('studio.back') }}</Button>
        </template>
        <template #footer="{cancel}">
            <Button variant="secondary" :disabled="busy" data-project-cancel @click="cancel">{{ text('projectInfo.cancel') }}</Button>
            <Button v-if="step === 1 && isSample" variant="secondary" :disabled="busy || selected === null" data-studio-install @click="installSample">{{ text('studio.installSample') }}</Button>
            <Button variant="primary" :loading="busy && step === 3" :disabled="!canNext" :data-studio-next="step < 3 ? '' : undefined" :data-project-confirm="step === 3 ? '' : undefined" @click="onNext">{{ text(step === 3 ? 'studio.create' : 'studio.next') }}</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
/* 两栏：左栏是常驻的“案头”——书封、气质与预置资产，右栏是步骤。整体撑满固定尺寸的外框，右栏的内容自己滚动；
   两栏之间只有底色的差别，没有描边与投影（外框只给一层）。 */
.studio {
    display: grid;
    grid-template-columns: 340px minmax(0, 1fr);
    height: 100%;
    min-height: 0;
}

.studio__aside {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    min-height: 0;
    padding: var(--space-8) var(--space-6) var(--space-5);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    overflow: hidden;
}

/* 封面后面一道柔光：像书立在灯下，是光不是颜色，随主题的文字色混出，明暗两态都成立。 */
.studio__shelf-light {
    position: absolute;
    inset: 0 0 auto;
    height: 55%;
    background: radial-gradient(ellipse at 50% 70%, color-mix(in srgb, var(--text-main) 8%, transparent), transparent 70%);
    pointer-events: none;
}

.studio__book {
    position: relative;
    display: flex;
    justify-content: center;
    padding-block: var(--space-2);
    transition: transform var(--motion-base) var(--ease-layout);
}

.studio__mood {
    min-height: 1.6em;
    margin-top: var(--space-4);
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    letter-spacing: 0.08em;
    text-align: center;
}

.studio__assets {
    width: 100%;
    min-height: 0;
    margin-top: auto;
    padding-top: var(--space-4);
    overflow-y: auto;
}

.studio__assets-title {
    margin-bottom: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    letter-spacing: 0.06em;
}

.studio__asset-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.5;
}

.studio__main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.studio__steps {
    display: flex;
    flex: 0 0 auto;
    gap: var(--space-2);
    padding: var(--space-5) var(--space-6) var(--space-3);
}

.studio__step {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3) var(--space-1) var(--space-1);
    border-radius: 999px;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
    transition: background var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.studio__step:disabled {
    cursor: default;
    opacity: 0.55;
}

.studio__step:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
}

.studio__step--current {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.studio__step--done {
    color: var(--text-secondary);
}

.studio__step-no {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border: var(--border-w) solid color-mix(in srgb, currentcolor 45%, transparent);
    border-radius: 50%;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.studio__step--current .studio__step-no {
    background: var(--text-main);
    border-color: var(--text-main);
    color: var(--bg-main);
}

/* 内容区：固定占满外框剩下的高度，内容多了在这里滚，所以切步不改变框的尺寸。 */
.studio__content {
    flex: 1;
    min-height: 0;
    padding: var(--space-2) var(--space-6) var(--space-4);
    overflow-y: auto;
    scrollbar-gutter: stable;
}

.studio__pane {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.studio-step-enter-active,
.studio-step-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.studio-step-enter-from,
.studio-step-leave-to {
    opacity: 0;
}

.studio__quiet {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-6) 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.studio__heading {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: var(--weight-strong);
}

/* 模板与启程方式是同一种列表行：没有描边的卡，选中只换底色与圆点；左边没有色条。 */
.studio__list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.studio__row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-3);
    border-radius: 10px;
    color: var(--text-main);
    cursor: pointer;
    transition: background var(--motion-fast) var(--ease-layout);
}

.studio__row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.studio__row--on {
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.studio__row:has(.studio__radio:focus-visible) {
    box-shadow: var(--focus-ring);
}

/* 单选按钮本身不画：整行就是选项，焦点环画在行上。 */
.studio__radio {
    position: absolute;
    opacity: 0;
    pointer-events: none;
}

.studio__dot {
    flex: 0 0 auto;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.18);
}

.studio__row-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.studio__row-title {
    font-family: var(--font-display);
    font-size: var(--text-md, 15px);
    font-weight: var(--weight-strong);
}

.studio__row-summary {
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 选中不只靠底色：右端的对勾只在选中的行里显示（占位不挪文字）。 */
.studio__check {
    flex: 0 0 auto;
    width: 16px;
    height: 16px;
    color: var(--text-main);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.studio__row--on .studio__check {
    opacity: 1;
}

.studio__row-tag {
    flex: 0 0 auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.studio__field,
.studio__options {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.studio__label {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.studio__cover-actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.studio__location {
    margin-top: auto;
    padding-top: var(--space-3);
}

.studio__location-line {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    padding: var(--space-1) 0;
    color: var(--text-secondary);
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.studio__location-line:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
}

.studio__path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.studio__location-edit {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.studio__path-input {
    flex: 1;
    min-width: 0;
}

.studio__folder {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    white-space: nowrap;
}

/* 窄：只留右栏。三十几个像素宽的书封排不下书名，缩小了反而是裁掉一半字的假预览；窄屏上书封的预览让位给表单。 */
@container (max-width: 700px) {
    .studio {
        grid-template-columns: minmax(0, 1fr);
    }

    .studio__aside {
        display: none;
    }

    .studio__steps {
        padding-inline: var(--space-4);
    }

    .studio__content {
        padding-inline: var(--space-4);
    }
}
</style>

<style>
/* 固定尺寸的外框：正文就是 `.studio`；留白由两栏各自给，面板一处不给。窄屏的容器查询按正文宽度算，容器必须是 `.studio`
   的外层（容器查询改不了容器自己的样式），所以 `container-type` 写在这里。 */
.studio__body {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 0;
    overflow: hidden;
}
</style>
