<script setup lang="ts">
/**
 * 书架页的宿主（同名 .md）：把页面模型的状态交给 BookshelfPage，处理作品信息窗口、目录选择器、移出书架的确认、页面可见性与
 * 窗口焦点带来的刷新。模型由 `bookshelf-home.ts` 按挂载创建。
 */
import {AlertDialog} from "@notnotype/nb-ui/components";
import {useOpenOverlay} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";
import {textOf} from "nbook/shared/localized-text";
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from "vue";
import type {Component} from "vue";

import {EXPORT_BOOK_COMMAND} from "nbook/plugins/export/shared/contracts";
import {ONBOARDING_COMMAND} from "nbook/plugins/onboarding/shared/contracts";
import {TOGGLE_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";

import {projectCoverUrl} from "../../shared/cover";
import {projectDisplayName} from "../../shared/shelf";
import type {ShelfItem} from "../../shared/shelf";
import {useProjectsText} from "../text";
import type {OpeningCreateInput, OpeningCreateOutcome, TemplateInfo} from "../../shared/contracts";
import type {LaunchScene, LibraryInfo, ProjectActionOutcome, ProjectCoverChange, ProjectInfoField, ProjectTemplateChoice, ShelfPage} from "../shelf-page";
import {defaultStartMode, sampleBookTitle} from "../studio-model";
import BookshelfPage from "./BookshelfPage.vue";
import PathPickerDialog from "./PathPickerDialog.vue";
import type {PathPickerSource} from "./PathPickerDialog.vue";
import ProjectInfoDialog from "./ProjectInfoDialog.vue";
import type {ProjectInfoSubmit} from "./ProjectInfoDialog.vue";
import TemplateStudioDialog from "./TemplateStudioDialog.vue";
import type {StudioSubmit} from "./TemplateStudioDialog.vue";

defineOptions({name: "BookshelfHost"});

const props = defineProps<{
    page: ShelfPage;
    /** 本页的设置窗口开着：书架右上角的齿轮画成按下。 */
    settingsOpen: boolean;
    /** 叠在案头看板娘上的贡献组件（`projects.desk`）；没有为 null。 */
    companion?: Component | null;
    /** 右上角的头像位（`projects.account`）；没有为 null，画一枚不可点的占位。 */
    account?: Component | null;
    /** 顶栏里别处功能的入口（`projects.shelf-entry`）；没有为 null，不画。 */
    entry?: Component | null;
    /** “一起开书”的贡献组件（`projects.opening`）；没有为 null，书架上没有这个入口。 */
    opening?: Component | null;
}>();

const text = useProjectsText();
const port = useText();

const shelf = ref<InstanceType<typeof BookshelfPage> | null>(null);
/** 最近一次取到的作品目录：空书架的卡上写它，新建窗口从它开始。 */
const library = ref<LibraryInfo | null>(null);

type InfoState = {readonly mode: "create"} | {readonly mode: "edit"; readonly id: string};
const info = ref<InfoState | null>(null);
const infoBusy = ref(false);
const infoLocation = ref("");
const fieldErrors = ref<Partial<Record<ProjectInfoField, string>>>({});
const editing = computed(() => (info.value?.mode === "edit" ? item(info.value.id) : null));
const infoInitial = computed(() => {
    const current = editing.value;
    if (current === null) return {title: "", description: "", color: null, coverSrc: null};
    return {id: current.id, title: current.title ?? "", description: current.description ?? "", color: current.color, coverSrc: coverSrc(current)};
});

/** 模板建书台：null 为还没取到。取一次放着，建书台与空书架的“体验样书”共用。 */
const templates = ref<ReadonlyArray<TemplateInfo> | null>(null);
const templatesError = ref("");
const studioOpen = ref(false);
const studioBusy = ref(false);
const studioStatus = ref("");
const studioFieldErrors = ref<Partial<Record<ProjectInfoField, string>>>({});
/** 一键装入示例书在进行中：空书架的样书卡据此停用。 */
const sampleBusy = ref(false);
const sampleTemplate = computed(() => templates.value?.find((template) => template.group === "sample") ?? null);

/** “一起开书”铺满窗口：开着时书架不可交互（`inert`），键盘焦点与读屏都不会落到后面去。 */
const openingShown = ref(false);
// 开书页铺满窗口、自己不是对话框组件：登记它，已有的通知才会让位，不盖住它底部的按钮。
useOpenOverlay(() => openingShown.value);

type PickerState = {readonly mode: "project"} | {readonly mode: "directory"; readonly initialPath: string | null};
const picker = ref<PickerState | null>(null);
const pickerBusy = ref(false);
const pickerError = ref("");
const pickerSource: PathPickerSource = {list: (path) => props.page.browse(path)};

/** 问到的那部作品：确认框关闭（Reka 先发 `update:open`，再发 `confirm`）时还要用它，所以不随关闭清空。 */
const removing = ref<ShelfItem | null>(null);
const confirmOpen = ref(false);

const item = (id: string): ShelfItem | null => props.page.items.value.find((entry) => entry.id === id) ?? null;
const coverSrc = (entry: ShelfItem): string | null => (entry.cover === null ? null : projectCoverUrl(entry.id, entry.cover.version));

const onVisibility = (): void => props.page.setVisible(document.visibilityState === "visible");
const onFocus = (): void => props.page.focused();

onMounted(() => {
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    onVisibility();
    void loadLibrary();
    void loadTemplates();
});

onBeforeUnmount(() => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", onFocus);
    props.page.setVisible(false);
});

async function loadLibrary(): Promise<LibraryInfo | null> {
    const current = await props.page.library();
    if (current !== null) library.value = current;
    return current;
}

async function loadTemplates(): Promise<void> {
    templatesError.value = "";
    const result = await props.page.templates();
    if (result.ok) templates.value = result.templates;
    else templatesError.value = result.message;
}

/** 所有“新建作品”入口（顶部按钮、网格末尾占位、空书架的卡、键盘）都呼出模板建书台。 */
async function startCreate(): Promise<void> {
    const current = await loadLibrary();
    infoLocation.value = current?.path ?? library.value?.path ?? "";
    studioStatus.value = "";
    studioFieldErrors.value = {};
    studioOpen.value = true;
    if (templates.value === null) void loadTemplates();
}

function startOpening(): void {
    openingShown.value = true;
    if (templates.value === null) void loadTemplates();
}

async function closeOpening(): Promise<void> {
    openingShown.value = false;
    await nextTick();
    shelf.value?.focusOpening();
}

/** 开书组件的建书请求：建在作品目录下；书名以外的失败由模型发通知，原因同时交回组件原位显示。 */
async function createFromOpening(input: OpeningCreateInput): Promise<OpeningCreateOutcome> {
    const current = await loadLibrary();
    const parent = current?.path ?? library.value?.path ?? "";
    const outcome = await props.page.create({title: input.title, description: input.description, color: null}, parent, input.template === null ? undefined : {id: input.template}, input.sections);
    return outcome.ok ? outcome : {ok: false, field: outcome.field === "title" ? "title" : null, message: outcome.message};
}

/** 建书台里的“快速新建空白作品…”：关掉建书台，开只有书名与简介的对话框（熟练作者的出口）。 */
function startQuickBlank(): void {
    studioOpen.value = false;
    fieldErrors.value = {};
    info.value = {mode: "create"};
}

function startEdit(id: string): void {
    if (item(id) === null) return;
    fieldErrors.value = {};
    info.value = {mode: "edit", id};
}

async function submitInfo(values: ProjectInfoSubmit): Promise<void> {
    const current = info.value;
    if (current === null || infoBusy.value) return;
    infoBusy.value = true;
    fieldErrors.value = {};
    try {
        const outcome = current.mode === "create" ? await props.page.create(values, values.parent ?? "") : await props.page.update(current.id, values);
        if (!outcome.ok) {
            if (outcome.field !== null) fieldErrors.value = {[outcome.field]: outcome.message};
            return;
        }
        info.value = null;
        if (current.mode === "create") await finishCreate(outcome.id, values.cover, values.parent ?? "");
        else if (values.cover.kind !== "keep") await props.page.setCover(outcome.id, values.cover);
    } finally {
        infoBusy.value = false;
    }
}

/**
 * 作品建好之后的收尾：封面与作品目录在作品建好之后再写，它们失败不影响作品本身，各自发通知；两步都成功才打开新作品
 * （docs/specs/workbench/bookshelf.md 输出 11）。打开是整页离开：有一步没写成时留在书架上，不然它们的失败通知随页面一起没了。
 */
async function finishCreate(id: string, cover: ProjectCoverChange, parent: string, scene?: LaunchScene): Promise<void> {
    let settled = cover.kind === "keep" || await props.page.setCover(id, cover);
    if (parent !== "" && parent !== library.value?.path) {
        settled = await props.page.rememberLibrary(parent) && settled;
        await loadLibrary();
    }
    if (settled) props.page.open(id, scene);
}

/** 建书台提交：带模板新建，成功后收尾并按“启程方式”进入作品；失败留在建书台，原因写在页脚状态行。 */
async function submitStudio(values: StudioSubmit): Promise<void> {
    if (studioBusy.value) return;
    studioBusy.value = true;
    studioStatus.value = "";
    studioFieldErrors.value = {};
    try {
        const outcome = await props.page.create({title: values.title, description: values.description, color: values.color}, values.parent, values.template);
        if (!outcome.ok) {
            studioStatus.value = outcome.message;
            if (outcome.field !== null) studioFieldErrors.value = {[outcome.field]: outcome.message};
            return;
        }
        studioOpen.value = false;
        await finishCreate(outcome.id, values.cover, values.parent, values.scene);
    } finally {
        studioBusy.value = false;
    }
}

/**
 * 示例书一键装入（零表单）：书名与简介取模板的声明，建在作品目录下，成功后直接打开；已经装过时打开已有的那一部
 * （`ShelfPage.installSample`）。没有字段可标红，所有失败都发通知。从建书台与空书架的卡进来共用这条。
 */
async function installSample(choice: ProjectTemplateChoice, title: string, template: TemplateInfo | null): Promise<void> {
    if (sampleBusy.value || studioBusy.value) return;
    sampleBusy.value = true;
    studioBusy.value = studioOpen.value;
    studioStatus.value = "";
    try {
        const current = await loadLibrary();
        const parent = current?.path ?? library.value?.path ?? "";
        const outcome: ProjectActionOutcome = await props.page.installSample({title, description: template?.description === undefined ? "" : textOf(template.description, port.locale.value), color: null}, parent, choice);
        if (!outcome.ok) {
            if (outcome.field !== null) props.page.announceFailure(outcome.message);
            else if (studioOpen.value) studioStatus.value = outcome.message;
            return;
        }
        studioOpen.value = false;
        props.page.open(outcome.id, defaultStartMode(template));
    } finally {
        sampleBusy.value = false;
        studioBusy.value = false;
    }
}

const onStudioSample = (values: {readonly template: ProjectTemplateChoice; readonly title: string}): Promise<void> => installSample(values.template, values.title, templates.value?.find((template) => template.id === values.template.id) ?? null);

/** 空书架的“体验样书”卡：书名取示例模板标题里的书名。 */
function onSampleCard(): Promise<void> {
    const template = sampleTemplate.value;
    if (template === null) return Promise.resolve();
    return installSample({id: template.id}, sampleBookTitle(textOf(template.title, port.locale.value)), template);
}

function browseLocation(): void {
    picker.value = {mode: "directory", initialPath: infoLocation.value};
    pickerError.value = "";
}

function startAddExisting(): void {
    picker.value = {mode: "project"};
    pickerError.value = "";
}

async function onPick(path: string): Promise<void> {
    const current = picker.value;
    if (current === null) return;
    // 选目录只从新建窗口的“浏览…”打开（作品目录在设置的“作品”分区里改）：选定的目录填回新建窗口的位置。
    if (current.mode === "directory") {
        picker.value = null;
        infoLocation.value = path;
        return;
    }
    pickerBusy.value = true;
    try {
        const outcome = await props.page.addExisting(path);
        if (outcome.ok) picker.value = null;
        else pickerError.value = outcome.message;
    } finally {
        pickerBusy.value = false;
    }
}

function askRemove(id: string): void {
    const target = item(id);
    if (target === null) return;
    removing.value = target;
    confirmOpen.value = true;
}

async function confirmRemove(): Promise<void> {
    const target = removing.value;
    confirmOpen.value = false;
    if (target === null) return;
    const outcome = await props.page.remove(target.id);
    if (outcome.ok) {
        await nextTick();
        shelf.value?.focusShelf();
    }
}
</script>

<template>
    <!-- 只为挂 inert 包这一层；display: contents，不参与排版。 -->
    <div class="contents" :inert="openingShown">
        <BookshelfPage
            ref="shelf"
            :opening="props.opening !== null && props.opening !== undefined"
            :status="page.status.value"
            :error="page.error.value"
            :items="page.items.value"
            :now="page.now.value"
            :view="page.view.value"
            :companion="props.companion ?? null"
            :account="props.account ?? null"
            :entry="props.entry ?? null"
            :sort="page.sort.value"
            :active-id="page.activeId.value"
            :library="library?.path ?? ''"
            :sample="sampleTemplate !== null"
            :sample-busy="sampleBusy"
            :cover-src="coverSrc"
            :settings-open="settingsOpen"
            @update:view="page.setView"
            @update:sort="page.setSort"
            @update:active-id="page.select"
            @continue="page.continueWriting"
            @open="page.open"
            @open-new-window="page.openInNewWindow"
            @edit="startEdit"
            @export="(id: string) => page.runCommand(EXPORT_BOOK_COMMAND, {projectId: id})"
            @remove="askRemove"
            @create="startCreate"
            @start-opening="startOpening"
            @add-existing="startAddExisting"
            @create-sample="onSampleCard"
            @retry="page.refresh(true)"
            @guide="page.runCommand(ONBOARDING_COMMAND)"
            @open-settings="page.runCommand(TOGGLE_SETTINGS_COMMAND)"
        />
    </div>
    <component
        :is="props.opening"
        v-if="openingShown && props.opening !== null && props.opening !== undefined"
        :templates="templates"
        :create="createFromOpening"
        @close="closeOpening"
        @open="(id: string) => page.open(id, 'writing')"
    />
    <TemplateStudioDialog
        v-model:location="infoLocation"
        :open="studioOpen"
        :templates="templates"
        :templates-error="templatesError"
        :busy="studioBusy"
        :status="studioStatus"
        :field-errors="studioFieldErrors"
        @submit="submitStudio"
        @install-sample="onStudioSample"
        @cancel="studioOpen = false"
        @browse-location="browseLocation"
        @retry-templates="loadTemplates"
        @quick-blank="startQuickBlank"
    />
    <ProjectInfoDialog
        v-model:location="infoLocation"
        :open="info !== null"
        :mode="info?.mode ?? 'create'"
        :initial="infoInitial"
        :busy="infoBusy"
        :field-errors="fieldErrors"
        @submit="submitInfo"
        @cancel="info = null"
        @browse-location="browseLocation"
    />
    <PathPickerDialog
        :open="picker !== null"
        :mode="picker?.mode ?? 'project'"
        :source="pickerSource"
        :initial-path="picker?.mode === 'directory' ? picker.initialPath : null"
        :error="pickerError"
        :busy="pickerBusy"
        @pick="onPick"
        @cancel="picker = null"
    />
    <AlertDialog
        :open="confirmOpen"
        :title="text('bookshelfHost.removeTitle', {title: removing === null ? '' : projectDisplayName(removing)})"
        :description="text('bookshelfHost.removeDescription')"
        :confirm-label="text('bookshelfHost.remove')"
        :cancel-label="text('bookshelfHost.cancel')"
        tone="danger"
        @confirm="confirmRemove"
        @cancel="confirmOpen = false"
        @update:open="(open: boolean) => { if (!open) confirmOpen = false; }"
    />
</template>
