<script setup lang="ts">
/**
 * 一个标签的内容（同名 .md）：内容层里每个标签一块，空的编辑组一块。标签移到别的组时这块内容不重建，`groupId` 跟着变。面包屑、进度条与状态条只有组此刻显示的那块才画；
 * 其余的只留控件，由内容层停放。提示条与标签条在 `EditorGroupHead`。
 */
import {Button, Kbd, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {computed, inject, nextTick, onMounted, provide, ref, useTemplateRef, watch} from "vue";

import {playContentEnter} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";
import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";
import FailureDetail from "nbook/ui/failure/FailureDetail.vue";
import {filesFailureText} from "nbook/web/files-failure-text";

import type {EditorArea, EditorControlHandle} from "../area";
import type {EditorState} from "../editor-registry";
import {BINARY_TAB_EDITOR} from "../editors";
import type {EmptyTip} from "../empty-tips";
import {pageIdOf} from "../pages";
import type {EditorPageSource} from "../pages";
import {useEditorText} from "../text";
import {fileIconForName} from "nbook/ui/file-icons/file-icons";

import {schemeTitle} from "nbook/plugins/files/shared/contracts";
import {sceneSwitchingKey} from "nbook/plugins/workbench/web/contracts";
import {CODE_EDITOR, editorEdgeTakenKey, editorImmersiveKey, editorMarginSheetKey, editorMenusKey, editorToolbarSlotKey, MARKDOWN_EDITOR} from "../../shared/contracts";
import type {EditorMarginSheet} from "../../shared/contracts";
import {createWheelAccumulator} from "nbook/shared/wheel-steps";
import {editorWheelZoomKey, wheelZoomTarget} from "../wheel-zoom";

import {addressAt, addressOf} from "../documents/address";
import {openFailureText, saveFailureText} from "../documents/save-outcome";
import {fileLabel} from "../tab-label";
import {LOST_TAB_ADDRESS} from "../groups/groups";
import EditorBreadcrumbs from "./EditorBreadcrumbs.vue";
import EditorPageBreadcrumbs from "./EditorPageBreadcrumbs.vue";
import type {BreadcrumbListing, BreadcrumbSegment} from "./EditorBreadcrumbs.vue";
import {useEditorGroupRoot} from "./useEditorGroupRoot";
import type {EditorIntent} from "./useEditorGroupRoot";

const props = withDefaults(defineProps<{
    area: EditorArea;
    /** 这个标签现在所在的编辑组。 */
    groupId: string;
    /** 这块内容属于哪个标签；null 是空的编辑组。 */
    tabId: string | null;
    /** 编辑器此刻的组件：不在、未交付或已交付（docs/specs/workbench/editor.md 输出 40）。 */
    control: (editor: string) => EditorState;
    pages?: EditorPageSource | null;
    /** 组里没有标签时显示的提示（已按可用性筛好）。 */
    emptyTips?: ReadonlyArray<EmptyTip>;
    /** 面包屑（设置 `nbook.editor/breadcrumbs`，输出 60）；缺省开。 */
    breadcrumbs?: boolean;
    /** 沉浸写作（场景模式的写作景）：收起面包屑与格式工具条这一整条，只留标签与稿面；缺省关。 */
    focus?: boolean;
    /** 场景交来的页边薄纸；只在活动的编辑组里盖上，并排两组时不会各盖一张。 */
    marginSheet?: EditorMarginSheet | null;
    /** 稿面右缘被场景里别的东西占着：控件自己的页边先不画。 */
    edgeTaken?: boolean;
    /** 作品名（面包屑的第一段）；未绑定作品时为 null，写“作品”。 */
    workTitle?: string | null;
}>(), {pages: null, emptyTips: () => [], breadcrumbs: true, focus: false, marginSheet: null, edgeTaken: false, workTitle: null});
const port = useText();
const t = useEditorText();

/** 点了空态里的一条提示：交出它的命令，由宿主执行（组件不执行命令）。 */
const emit = defineEmits<{(event: "intent", intent: EditorIntent): void; (event: "run-tip", command: string): void}>();

/**
 * 这块内容真正所在的组：组级的读取都按它。属性 `groupId` 是它此刻画在哪块面板上，实时布局预览时是预览的组，那边的活动文档不是这个标签的。
 */
const ownGroup = computed(() => (props.tabId === null ? props.groupId : props.area.groups.find(props.tabId)?.group.id ?? props.groupId));

const root = useEditorGroupRoot({area: () => props.area, groupId: () => ownGroup.value, intent: (intent) => emit("intent", intent)});

// 这几个值都比引用或布尔：别的标签变了（切换、记光标）时这块内容不重画。开着几十个标签时这一点要紧。
const tab = computed(() => (props.tabId === null ? null : props.area.groups.find(props.tabId)?.tab ?? null));
/** 这块内容是组此刻显示的那块：它是组的活动标签，或者组是空的。 */
const current = computed(() => props.tabId === null || props.area.groups.find(props.tabId)?.group.active === props.tabId);
/** 下面的面包屑、状态条、失败原因都只为组此刻显示的那块算：不活动的标签不读文档状态，也不画。 */
const activeTab = computed(() => (current.value ? tab.value : null));
const document = computed(() => (current.value ? props.area.documentOf(ownGroup.value) : null));
/** 活动文件标签的文件条目：字节标签也有（删除、订阅结束的提示用它）。 */
const file = computed(() => (current.value ? props.area.fileOf(ownGroup.value) : null));
/** 只为留着控件的标签取绑定：取绑定会打开文档，恢复出来、没活动过的标签不读。 */
const mounted = computed(() => props.tabId !== null && props.area.mountedControls.value.has(props.tabId));
const binding = computed(() => (props.tabId !== null && mounted.value ? props.area.tabBinding(props.tabId) : null));
const writable = computed(() => props.tabId !== null && mounted.value && props.area.tabWritable(props.tabId));
const active = computed(() => props.area.groups.activeGroup.value === ownGroup.value);

const editorMenus = inject(editorMenusKey, null);
/** Markdown 文件默认收起面包屑以保持 2 层极简顶栏（70px）；打开工具栏或经命令聚焦面包屑时轻呈现。 */
const markdownBreadcrumbsRevealed = ref(false);
const showFileBreadcrumbs = computed(() => {
    if (!props.breadcrumbs) return false;
    const currentTab = activeTab.value;
    if (currentTab === null || currentTab.kind === "page") return false;
    if (currentTab.editor !== MARKDOWN_EDITOR) return true;
    // 未经编辑器插件注入 menus（组件单测）时保持显示；运行时跟随工具栏开关或显式聚焦面包屑命令。
    if (editorMenus === null) return true;
    return editorMenus.toolbarVisible.value || markdownBreadcrumbsRevealed.value;
});

/** 面包屑的段（输出 60）：活动标签是文件时，根 › 目录 › 文件；页面标签与空组没有。 */
const crumbs = computed((): {segments: BreadcrumbSegment[]; parent: string | null} => {
    const tab = activeTab.value;
    if (!showFileBreadcrumbs.value || tab === null || tab.kind === "page") return {segments: [], parent: null};
    const {scheme, path} = addressOf(tab.address);
    const parts = path.split("/");
    const rootLabel = scheme === "project" ? (props.workTitle ?? t("root.project")) : scheme === "user" ? t("root.user") : port.t(schemeTitle(scheme));
    const segments: BreadcrumbSegment[] = [{kind: "root", label: rootLabel, address: addressAt(scheme, "")}];
    for (let index = 0; index < parts.length - 1; index += 1) segments.push({kind: "dir", label: parts[index] as string, address: addressAt(scheme, parts.slice(0, index + 1).join("/"))});
    segments.push({kind: "file", label: parts.at(-1) ?? "", address: tab.address, icon: fileIconForName(parts.at(-1) ?? "")});
    return {segments, parent: segments.at(-2)?.address ?? null};
});
const outline = computed(() => (props.breadcrumbs && current.value ? props.area.handleOf(ownGroup.value)?.outline?.value ?? null : null));
const listCrumb = async (address: string, signal: AbortSignal): Promise<BreadcrumbListing> => {
    const {scheme, path} = addressOf(address);
    // 挂载方案的根是虚拟目录：条目都是挂载点，显示注册方给的标题（会话名），地址由服务端给。
    if (path === "" && scheme !== "project" && scheme !== "user") {
        const root = await props.area.listRoot(scheme, signal);
        if (!root.ok) return {ok: false, reason: port.t(filesFailureText(root.code))};
        return {ok: true, entries: root.value.entries.map((entry) => ({name: entry.title ?? entry.name, kind: "directory", address: entry.address}))};
    }
    const result = await props.area.list(address, signal);
    if (!result.ok) return {ok: false, reason: port.t(filesFailureText(result.code))};
    // 内容根的清单文件不列（资源管理器缺省也不显示它）。
    return {ok: true, entries: result.value.entries.filter((entry) => entry.role !== "manifest").map((entry) => ({name: entry.name, kind: entry.kind, address: addressAt(scheme, path === "" ? entry.name : `${path}/${entry.name}`)}))};
};
/** 页面标签的内容容器：页面的面包屑交还焦点时落在这里（页面没有控件句柄）。 */
const pageHost = useTemplateRef<HTMLElement>("pageHost");
/** 面包屑交还焦点：给本组的编辑器；页面标签给页面的容器；控件还没交出句柄（还在加载）时给本组的活动标签，不让焦点掉到页面根上。 */
const returnFocus = (): void => {
    const handle = props.area.handleOf(ownGroup.value);
    if (handle !== null) handle.focus();
    else if (pageHost.value !== null) pageHost.value.focus();
    else window.document.querySelector<HTMLElement>(`[data-editor-group-head="${CSS.escape(ownGroup.value)}"] [data-editor-tab][aria-selected="true"]`)?.focus();
};
const crumbFocus = computed(() => (props.area.breadcrumbFocus.value?.group === ownGroup.value ? props.area.breadcrumbFocus.value.seq : 0));
watch(crumbFocus, (next, previous) => {
    if (next !== previous && next > 0) markdownBreadcrumbsRevealed.value = true;
});
watch(() => activeTab.value?.id ?? null, () => {
    markdownBreadcrumbsRevealed.value = false;
});
const onBreadcrumbEscape = (): void => {
    markdownBreadcrumbsRevealed.value = false;
    returnFocus();
};

type GroupBanner = {readonly tone: "warning" | "danger"; readonly text: string; /** 诊断原文，收在“详情”里。 */ readonly detail?: string; readonly actions: ReadonlyArray<{readonly id: string; readonly label: string; readonly run: () => void}>};

const banner = computed((): GroupBanner | null => {
    const current = file.value;
    if (current === null) return null;
    if (binding.value?.kind === "text" && binding.value.unresolved()) {
        return {tone: "warning", text: t("banner.unresolved"), actions: [
            {id: "adopt", label: t("banner.adopt"), run: () => props.area.resolve(ownGroup.value, "adopt-current")},
            {id: "keep", label: t("banner.keep"), run: () => props.area.resolve(ownGroup.value, "keep-view")},
        ]};
    }
    const blocked = binding.value?.kind === "text" ? current.blocked.value.get(binding.value.token) : undefined;
    if (blocked !== undefined) {
        const excerpt = blocked.excerpt === "" ? "" : t("banner.unrepresentableExcerpt", {excerpt: blocked.excerpt});
        return {tone: "danger", text: t("banner.unrepresentable", {index: blocked.index, excerpt}), actions: [
            {id: "locate", label: t("banner.locate"), run: () => props.area.locate(ownGroup.value)},
            {id: "adopt", label: t("banner.adopt"), run: () => props.area.unblock(ownGroup.value)},
        ]};
    }
    if (current.conflict.value !== null) {
        return {tone: "danger", text: t("banner.conflict"), actions: [
            {id: "reload", label: t("banner.reload"), run: () => void props.area.revert()},
            {id: "overwrite", label: t("banner.overwrite"), run: () => void props.area.overwrite()},
        ]};
    }
    if (current.ended.value !== null) return {tone: "danger", text: t("banner.ended"), detail: current.ended.value, actions: []};
    if (current.status.value === "deleted") return {tone: "warning", text: current.dirty.value ? t("banner.deleted") : t("banner.deletedClean"), actions: []};
    if (current.diskChanged.value) return {tone: "warning", text: t("banner.diskChanged"), actions: [{id: "reload", label: t("banner.reload"), run: () => void props.area.revert()}]};
    const problem = current.saveProblem.value;
    if (problem !== null) return {tone: "danger", text: problem.code === "unknown-outcome" ? t("banner.saveUnknown") : t("banner.saveFailed", {reason: port.t(saveFailureText(problem.code))}), detail: problem.detail, actions: problem.code === "unknown-outcome" ? [] : [{id: "retry", label: t("banner.retrySave"), run: () => void props.area.save()}]};
    return null;
});

/**
 * 一条状态条直接换成另一种色调的（磁盘已变化之后保存得到冲突）：两条分在两个播报区里，各自展开、收起的话会有一会儿上下叠着两条，
 * 说法还互相矛盾。这时两边都直接到位；从没有到有、从有到没有才展开、收起。
 */
const bannerReplaced = ref(false);
watch(() => banner.value?.tone ?? null, (tone, before) => {
    bannerReplaced.value = tone !== null && before !== null;
});

/** 读取失败：不是 UTF-8 文本时说明原因、不给重试（输出 37 第 3 步），其余给重试。 */
const failure = computed((): {readonly text: string; readonly detail: string; readonly retry: boolean} | null => {
    const current = document.value;
    if (current === null || current.status.value !== "failed") return null;
    if (current.failure.value?.code === "not-text") return {text: t("document.notText", {name: fileLabel(props.area, current.target.value.path, port)}), detail: "", retry: false};
    const problem = current.failure.value;
    return {text: t("document.openFailed", {name: fileLabel(props.area, current.target.value.path, port), reason: port.t(openFailureText(problem?.code ?? ""))}), detail: problem?.detail ?? "", retry: true};
});

/**
 * 活动文件标签的编辑器不能渲染的原因：已知二进制（输出 37 第 1 步）、编辑器不在了、还没交付（输出 40）。能渲染为 null。
 */
const unavailable = computed((): "binary" | "gone" | "pending" | null => {
    const tab = activeTab.value;
    if (tab === null || tab.kind === "page") return null;
    if (tab.editor === BINARY_TAB_EDITOR) return "binary";
    const state = props.control(tab.editor).kind;
    return state === "ready" ? null : state;
});

/** 活动标签是页面时的页面 id；文件标签为 null。 */
const pageId = computed(() => (activeTab.value === null ? null : pageIdOf(activeTab.value.address)));
/** 铺场景图的状态（docs/specs/theme/skins.md 输出 4）：没开文件，或活动页声明了要。主题没有场景时这一层不显示。 */
const showsScene = computed(() => props.tabId === null || (pageId.value !== null && props.pages?.scene(pageId.value) === true));
const pageComponent = computed(() => (pageId.value === null ? null : props.pages?.component(pageId.value) ?? null));
/** 页面的声明在、实现还没交付（刷新后恢复、贡献方还没激活）：显示“正在加载页面”，不当成页面已经不在了。 */
const pagePending = computed(() => pageId.value !== null && pageComponent.value === null && props.pages?.pending(pageId.value) === true);
/** 这个标签自己的 `context`（输出 33）：同一个标签每次是同一个对象，页面组件卸载再挂上时 `state` 还在。 */
const pageContext = computed(() => (activeTab.value?.kind === "page" ? props.pages?.context(activeTab.value) ?? null : null));
/** 页面给的面包屑；页面没给、关了面包屑的设置时是空的。 */
const pageCrumbs = computed(() => (props.breadcrumbs && activeTab.value?.kind === "page" ? props.pages?.crumbs(activeTab.value, port) ?? [] : []));
/**
 * 工具条、面包屑与状态条只在这块内容一直显示着的时候展开、收起：换标签时它们跟着内容直接到位，不从 0 长出来推着正文走。
 * 变成当前那一轮刷新里它们才画出来，所以晚一轮才打开过渡；让位的那一轮 `current` 已经是假。
 */
const settled = ref(false);
onMounted(() => {
    settled.value = current.value;
});
const content = useTemplateRef<HTMLElement>("content");
watch(current, (shown) => {
    if (!shown) {
        settled.value = false;
        return;
    }
    void nextTick(() => {
        settled.value = current.value;
    });
});
const chromeMotion = computed(() => current.value && settled.value);
/** 正文还没读出来就点了稿面：作者要写字，等正文到了把焦点交过去，这期间敲的字先收着（输出 29）。 */
const onContentDown = (event: MouseEvent): void => {
    if (event.button !== 0 || !current.value || document.value?.status.value !== "loading") return;
    event.preventDefault();
    props.area.focusView();
};
/**
 * 换标签、正文读完换上来时，内容原地淡入，不带位移。
 * 看得到内容（控件有绑定、是页面、是空组）才算换上来，还在读取时不放，免得对着空白淡入一次、正文出来时又是一跳。
 */
const contentShown = computed(() => current.value && (props.tabId === null || pageId.value !== null || binding.value !== null));
const isSceneSwitching = inject(sceneSwitchingKey, null);
watch(contentShown, (shown) => {
    // 场景/模式切换期间由工作台统一的切景动画接管（含 none 直切档位），避免与 140ms 原地淡入叠加冲突。
    if (shown && content.value !== null && isSceneSwitching?.() !== true) playContentEnter(content.value);
}, {flush: "post"});

/** 这个标签的记录丢了（docs/specs/ui/workbench-layout.md 输出 34）：说明原因，关掉就好。 */
const lost = computed(() => activeTab.value?.address === LOST_TAB_ADDRESS);

/**
 * 这个标签的控件：编辑器已交付、标签在留着控件的范围里才挂。换编辑器时换一个控件。写成至多一项的列表，模板里 `v-for` 的变量是这一项：
 * 控件卸载时才发的 `ready(null)` 要记到它挂上时的标签与编辑器，这时这个计算值可能已经是空的或已经换了。
 */
const controls = computed(() => {
    const shown = tab.value;
    if (props.tabId === null || !mounted.value || shown === null || shown.kind === "page" || shown.editor === BINARY_TAB_EDITOR) return [];
    const state = props.control(shown.editor);
    return state.kind === "ready" ? [{tabId: props.tabId, editor: shown.editor, component: state.component, label: fileLabel(props.area, shown.address, port)}] : [];
});

/**
 * 桌面里 Ctrl+滚轮在编辑器上改字号（监听在捕获阶段，理由见 `../wheel-zoom.ts`）：累积满一档才换。在这块内容里按下 Ctrl+滚轮
 * 就拦下，不管落在哪：认不出是哪种编辑器（图片、页面标签、空组）时只拦不改，免得页面缩放与字号时有时无。
 */
const wheelZoom = inject(editorWheelZoomKey, null);
const wheelSteps = createWheelAccumulator();
function onWheel(event: WheelEvent): void {
    if (wheelZoom === null || !wheelZoom.enabled || !event.ctrlKey) return;
    event.preventDefault();
    const editor = controls.value[0]?.editor;
    const target = wheelZoomTarget(event.target instanceof Element ? event.target : null, editor === MARKDOWN_EDITOR ? "markdown" : editor === CODE_EDITOR ? "code" : null);
    const direction = wheelSteps(event.deltaY);
    if (target !== null && direction !== null) wheelZoom.step(target, direction === "in" ? 1 : -1);
}

const toolbarSlot = useTemplateRef<HTMLElement>("toolbarSlot");
provide(editorToolbarSlotKey, toolbarSlot);
provide(editorImmersiveKey, computed(() => props.focus));
provide(editorEdgeTakenKey, computed(() => props.edgeTaken));
provide(editorMarginSheetKey, computed(() => (props.marginSheet === null || (active.value && current.value) ? props.marginSheet : {...props.marginSheet, open: false})));
</script>

<template>
    <section
        class="flex h-full min-h-0 w-full min-w-0 flex-col bg-[var(--panel-surface)]"
        :class="active ? '' : 'opacity-[0.98]'"
        :aria-label="t('area.label')"
        :data-editor-group="current ? ownGroup : undefined"
        :data-editor-group-active="current && active ? '' : undefined"
        @wheel.capture="onWheel"
        @keydown="root.onKeydown"
        @focusin="root.onFocusIn"
        @focusout="root.onFocusOut"
        @pointerdown="root.onPointerDown"
    >
        <!-- 沉浸写作只隐藏不卸载：工具条槽是控件的传送目标，切回 IDE 时面包屑与槽保持原样。无面包屑且工具栏收起时退为 0px，保证默认 2 层极简顶栏（70px）。 -->
        <div
            v-show="!focus"
            class="editor-group__chrome flex min-w-0 shrink-0 items-center bg-[var(--panel-surface)]"
            :data-editor-chrome-hidden="focus ? '' : undefined"
            data-crumb-room
        >
            <Transition name="nb-ui-expand" :css="chromeMotion">
                <div v-if="crumbs.segments.length > 0 || pageCrumbs.length > 0" class="nb-ui-expand min-w-0 flex-[1_0_auto]">
                    <EditorBreadcrumbs
                        v-if="crumbs.segments.length > 0"
                        :segments="crumbs.segments"
                        :parent="crumbs.parent"
                        :outline="outline"
                        :list="listCrumb"
                        :focus-seq="crumbFocus"
                        @open="(address: string) => void area.open(address, {mode: 'preview', group: ownGroup, reveal: 'cursor'})"
                        @reveal="(binding: string, version: number, id: string) => void area.handleOf(ownGroup)?.revealHeading?.(binding, version, id)"
                        @escape="onBreadcrumbEscape"
                    />
                    <EditorPageBreadcrumbs v-else :items="pageCrumbs" :focus-seq="crumbFocus" @escape="returnFocus" />
                </div>
            </Transition>
            <div ref="toolbarSlot" class="flex min-w-0 shrink" data-editor-toolbar-slot></div>
        </div>
        <!-- 进度条本身只是装饰：同一时刻给读屏一句可播报的“正在读取”。 -->
        <p v-if="current && area.progress(ownGroup)" class="sr-only" role="status">{{ t("area.loading") }}</p>
        <div ref="content" class="relative min-h-7 flex-1" @mousedown="onContentDown" :aria-busy="current && area.progress(ownGroup) ? 'true' : undefined" data-editor-content>
            <div v-if="current && area.progress(ownGroup)" class="pointer-events-none absolute inset-x-0 top-0 z-[2] h-0.5 overflow-hidden" aria-hidden="true">
                <div class="editor-group__progress absolute inset-y-0 w-1/3 bg-[var(--accent-main)]" data-editor-progress></div>
            </div>
            <div v-if="showsScene" class="editor-group__scene" aria-hidden="true" data-editor-scene></div>
            <div v-if="tabId === null" class="editor-group__empty" data-editor-empty>
                <NeuroBookMark class="editor-group__mark" decorative />
                <div v-if="emptyTips.length > 0" class="editor-group__tips">
                    <button v-for="tip in emptyTips" :key="tip.command" type="button" class="editor-group__tip nb-ui-focus-ring" :data-editor-empty-tip="tip.command" @click="emit('run-tip', tip.command)">
                        <span class="editor-group__tip-label">{{ tip.label }}</span>
                        <span v-if="tip.keys !== null" class="editor-group__tip-keys"><Kbd v-for="key in tip.keys" :key="key">{{ key }}</Kbd></span>
                        <span v-else class="editor-group__tip-hint">{{ tip.hint }}</span>
                    </button>
                </div>
            </div>
            <div v-else-if="unavailable === 'binary' || unavailable === 'gone'" class="flex flex-col items-start gap-2 p-6 text-sm" role="alert" :data-editor-unavailable="unavailable">
                <p>{{ t(unavailable === "binary" ? "document.binary" : "document.editorGone", {name: activeTab === null ? "" : fileLabel(area, activeTab.address, port)}) }}</p>
                <Button v-if="unavailable === 'gone'" size="sm" variant="secondary" data-editor-reopen-default @click="area.reopenWithDefault()">{{ t("document.reopenDefault") }}</Button>
            </div>
            <!-- 编辑器还没交付：800 毫秒内空白，之后才说明（与读取的进度条同一规则，输出 6、40）。 -->
            <p v-else-if="unavailable === 'pending'" class="editor-group__pending" role="status" data-editor-pending>{{ t("document.editorLoading") }}</p>
            <div v-else-if="failure !== null" class="flex flex-col items-start gap-2 p-6 text-sm" role="alert" data-editor-failure>
                <p>{{ failure.text }}</p>
                <FailureDetail :key="failure.detail" :detail="failure.detail" align="start" />
                <Button v-if="failure.retry" size="sm" variant="secondary" @click="document !== null && area.documents.retry(document)">{{ t("document.retry") }}</Button>
            </div>
            <!-- 页面标签：渲染页面贡献的组件；贡献方停了时说明，不显示别的。滚动条叠在内容上（`OverlayScrollbar`，同工作台视图）：
                 页面内容会在要滚与不要滚之间来回变（换分页、展开来历），原生滚动条一出现就占宽度、内容整体左移；预留滚动条的位置
                 （`scrollbar-gutter: stable`）又让每个页面一直少十来像素，剧情表格这类按宽度换版式的页面在两侧栏都开时会掉到窄版
                 （nb-ui 界面开发规范“滚动条”）。 -->
            <div v-if="pageId !== null" class="absolute inset-0">
                <div ref="pageHost" tabindex="-1" class="absolute inset-0 overflow-auto outline-none" :class="showsScene ? 'editor-group__on-scene' : ''" :data-editor-page="pageId">
                    <component :is="pageComponent" v-if="pageComponent !== null && pageContext !== null" :context="pageContext" />
                    <p v-else-if="lost" class="flex h-full items-center justify-center px-6 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]" data-editor-tab-lost>{{ t("tab.lostBody") }}</p>
                    <p v-else-if="pagePending" role="status" aria-busy="true" class="flex h-full items-center justify-center px-6 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]" data-editor-page-pending>{{ t("page.loading") }}</p>
                    <p v-else class="flex h-full items-center justify-center px-6 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]" data-editor-page-missing>{{ t("page.missing") }}</p>
                </div>
                <OverlayScrollbar :target="pageHost" />
            </div>
            <div v-for="item in controls" v-show="binding !== null" :key="item.editor" class="absolute inset-0" :data-editor-kind="item.editor">
                <component
                    :is="item.component"
                    :binding="binding"
                    :host="area.tabControlSlot(item.tabId, item.editor)"
                    :readonly="!writable"
                    :visible="current && binding !== null"
                    :label="item.label"
                    :locale="port.locale.value"
                    @ready="(handle: EditorControlHandle | null) => area.registerTabHandle(item.tabId, item.editor, handle)"
                    @focus="(focused: boolean) => (area.focused.value = focused)"
                    @leave="() => area.viewLeft(item.tabId)"
                />
            </div>
        </div>
        <!-- 状态条停在内容下面：出现、消失时只改内容区的高度，正文不上下移动。两个播报区一直挂着（出错立即播报）。 -->
        <div v-for="live in (['alert', 'status'] as const)" :key="live" :role="live" class="shrink-0">
            <Transition name="nb-ui-expand" :css="chromeMotion && !bannerReplaced">
                <div v-if="banner !== null && (banner.tone === 'danger') === (live === 'alert')" class="nb-ui-expand">
                    <div
                        class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--divider)] px-3 py-1.5 text-[length:var(--text-xs)] text-[var(--text-main)]"
                        :class="banner.tone === 'danger' ? 'bg-[var(--status-danger-bg)]' : 'bg-[var(--status-warning-bg)]'"
                        data-editor-banner
                    >
                        <span class="flex min-w-[min(12em,100%)] flex-1 items-start gap-2">
                            <span class="mt-px size-3.5 shrink-0" :class="banner.tone === 'danger' ? 'i-lucide-circle-x text-[var(--status-danger)]' : 'i-lucide-alert-triangle text-[var(--status-warning)]'" aria-hidden="true" />
                            <span class="min-w-0 break-words">{{ banner.text }}</span>
                        </span>
                        <FailureDetail v-if="banner.detail !== undefined" :key="banner.detail" :detail="banner.detail" align="start" />
                        <span v-if="banner.actions.length > 0" class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                            <Button v-for="action in banner.actions" :key="action.id" size="sm" variant="secondary" :data-editor-banner-action="action.id" @click="action.run()">{{ action.label }}</Button>
                        </span>
                    </div>
                </div>
            </Transition>
        </div>
    </section>
</template>

<style scoped>
/* 变量名见 src/ui/theme/skin-vars.ts。没有场景的主题不写 data-nb-skin-scene，这一层不占地方。 */
.editor-group__scene {
    display: none;
}

:global([data-nb-skin-scene] .editor-group__scene) {
    position: absolute;
    inset: 0;
    display: block;
    background-image: var(--skin-scene);
    background-position: var(--skin-empty-position, center);
    background-repeat: no-repeat;
    background-size: cover;
    pointer-events: none;
}

@media (prefers-contrast: more), (forced-colors: active) {
    :global([data-nb-skin-scene] .editor-group__scene) {
        display: none;
    }
}

/* 空态（docs/specs/workbench/editor.md 输出 32）：正中一个淡色的图形标志，下面几行提示，说明靠右、按键或位置靠左。 */
.editor-group__empty {
    /* 场景层是定位元素，不定位的内容会被它盖住。 */
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 36px;
    height: 100%;
    padding: 24px;
    overflow: hidden;
}

/* 内容往场景的留白上偏（输出 4）。要写在 `.editor-group__empty` 之后：两条特异性相同，它的 padding 简写会盖掉这里。 */
:global([data-nb-skin-scene] .editor-group__on-scene),
:global([data-nb-skin-scene] .editor-group__empty) {
    padding-inline-end: var(--skin-empty-shift, 0);
}

/* 组被拆得很矮时标志先缩（宽随高），提示不被挤掉。 */
.editor-group__mark {
    flex: 0 1 132px;
    min-height: 32px;
    height: auto;
    color: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.editor-group__tips {
    display: grid;
    grid-template-columns: auto auto;
    column-gap: 14px;
    row-gap: 2px;
    font-size: var(--text-sm);
}

/* 每行是一个按钮：跨两列并沿用外层的列（subgrid），两列在各行之间对齐，按钮本身仍可聚焦。 */
.editor-group__tip {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    padding: 4px 8px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-align: left;
}

.editor-group__tip:hover {
    background: var(--bg-hover);
}

.editor-group__tip-label {
    text-align: right;
}

.editor-group__tip-keys {
    display: flex;
    gap: 3px;
}

.editor-group__tip-hint {
    color: var(--text-muted);
}

.editor-group__pending {
    padding: 24px;
    font-size: var(--text-sm);
    color: var(--text-muted);
    opacity: 0;
    animation: editor-group-reveal 1ms linear 800ms forwards;
}

@keyframes editor-group-reveal {
    to {
        opacity: 1;
    }
}

.editor-group__progress {
    animation: editor-group-progress 1.2s var(--ease-loop) infinite;
}

@keyframes editor-group-progress {
    from {
        left: -33%;
    }

    to {
        left: 100%;
    }
}

@media (prefers-reduced-motion: reduce) {
    .editor-group__progress {
        animation: none;
        left: 0;
        width: 100%;
        opacity: 0.6;
    }
}
</style>
