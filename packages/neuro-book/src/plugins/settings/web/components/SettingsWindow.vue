<script setup lang="ts">
/**
 * 设置窗口（同名 .md）：窗口模型的呈现。外框是非模态的 Dialog；左栏是 `SettingsSide`，右边是标题区与这一页里的几个分区，都读
 * 模型，操作交回模型（docs/specs/settings/settings-window.md）。
 */
import {AlertDialog, Button, FloatingWindow} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, toValue, watch} from "vue";

import {createPageChrome, SETTINGS_PAGE_CHROME} from "nbook/ui/settings/page-chrome";
import type {SettingsSubViewItem} from "nbook/ui/settings/page-chrome";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import SettingsPageList from "nbook/ui/settings/SettingsPageList.vue";

import {MIN_SETTINGS_WINDOW_SIZE, settingsWindowSize} from "../settings-window";
import type {SettingsLeaveTarget, SettingsPartView, SettingsSpotlight, SettingsWindow, SettingsWindowSize} from "../settings-window";
import {composing, isModKey} from "../keys";
import {layerTextProblemText} from "../layer-text-problem";
import {useSettingsText} from "../text";
import SettingsPart from "./SettingsPart.vue";
import SettingsSectionHeading from "./SettingsSectionHeading.vue";
import type {SettingsSectionNotice, SettingsSectionReplacement} from "./SettingsSectionHeading.vue";
import SettingsSide from "./SettingsSide.vue";

defineOptions({name: "SettingsWindow"});

const props = defineProps<{
    window: SettingsWindow;
}>();

const model = props.window;
/** 窗口自己的文字在 `nbook.settings` 的目录里，经宿主注入的翻译端口翻译。 */
const text = useSettingsText();
const port = useText();

const root = ref<HTMLElement | null>(null);
const side = ref<InstanceType<typeof SettingsSide> | null>(null);
const open = computed(() => model.open.value);
/*
 * 没调过的边按页面大小取缺省尺寸（输出 16），页面大小变化时跟着重算。量的是浏览器窗口：FloatingWindow 传送到 body 时
 * 也按它居中与收窄。传送到别的容器（Lab 的画布）时缺省尺寸可能比容器大，由 FloatingWindow 按容器收窄显示。
 */
const viewport = ref<SettingsWindowSize>({width: window.innerWidth, height: window.innerHeight});
function measureViewport(): void {
    viewport.value = {width: window.innerWidth, height: window.innerHeight};
}
window.addEventListener("resize", measureViewport);
onBeforeUnmount(() => window.removeEventListener("resize", measureViewport));
// 记住的边只在开着时读：记录在第一次打开时才打开（窗口入口的约定）。
const size = computed(() => settingsWindowSize(open.value ? model.rememberedSize.value : {}, viewport.value));

/*
 * 比页面高时收到页面高减 48px，居中后上下各留 24px：FloatingWindow 居中时顶边至少留 24px（useFloatingWindow 的 center），
 * 照宽度那样只减 32px 时顶边被抬到 24、底边只剩 8。FloatingWindow 缺省的上限是 85%，900 高的页面上会把缺省的 804
 * （四周各留 48）压到 765；页面高减 48 仍放得下缺省的页面高减 96。
 */
const MAX_HEIGHT = "calc(100cqh - 48px)";

const current = computed(() => model.current.value);

// 标题区的通道（`page-chrome.ts`）：页面里的 `SettingsPageActions`、`SettingsPageList` 经它与标题区说话。
const chrome = createPageChrome(model.writable, model.bound.value ? (key) => model.showProject(key) : null, (provider, value) => {
    const source = toValue(model.options()[provider]);
    const item = source?.status === "ready" ? source.items.find((candidate) => candidate.value === value) : undefined;
    return item === undefined ? null : port.t(item.label);
});
provide(SETTINGS_PAGE_CHROME, chrome);

// ── 标题区 ──

/**
 * 标题区右侧的层警告（输出 13）：`invalid` 是按钮，悬停写位置与原因、“修复前……”与路径；`unavailable` 是文字；在设置文件视图里
 * 层无效时不再给按钮（那里就是修的地方），改写“第 N 行第 M 列：原因，改好后保存”；视图自己登记了提示（保存被拒）时写它。
 */
const notice = computed((): SettingsSectionNotice | null => {
    const layer = model.layerNotice.value;
    if (layer?.kind === "unavailable") return {kind: "unavailable", text: text("window.unavailable")};
    // 设置文件视图保存被拒时自己写的“未保存：第 N 行第 M 列：原因”：位置是刚保存的那份文本的，比层快照里的更新，盖过它。
    const note = chrome.note.value;
    if (note !== null) return {kind: "fixing", text: note};
    if (layer === null) return null;
    // 没有语法位置的无效是文件读不出来：原文在设置文件视图的“详情”里。
    const reason = layer.problem === null ? text("window.unreadable") : port.t(layerTextProblemText(layer.problem));
    if (current.value?.parts.some((part) => part.kind === "file") === true) {
        return {kind: "fixing", text: layer.position === null ? reason : text("window.fixAt", {line: layer.position.line, column: layer.position.column, reason})};
    }
    const first = layer.position === null ? reason : text("window.invalidAt", {line: layer.position.line, column: layer.position.column, reason});
    return {kind: "invalid", text: text("window.invalid"), action: text("window.openAction"), lines: [first, text("window.cannotSave"), ...(layer.path === null ? [] : [layer.path])]};
});

/** 点层警告：打开这一层的设置文件并定位到出错处（有位置时）；有未保存的改动时先确认。 */
function openFile(): void {
    const layer = model.layerNotice.value;
    if (layer?.kind !== "invalid") return;
    model.openFile(model.layer.value, layer.position ?? undefined);
}

/** 哪个分区替换了标题（打开了自己的下一级）：同页别的分区这时收起、不卸载，退回来还在原处。 */
const claimed = ref<string | null>(null);

/** 进到了下一级：页面登记的标题替换（输出 19），或叠在一页里的整块分区。 */
const replacement = computed((): SettingsSectionReplacement | null => {
    const view = current.value;
    if (view === null) return null;
    const claim = chrome.titleClaim.value;
    if (claim !== null) {
        const from = view.inside?.title ?? view.title;
        return {title: claim.title, backLabel: from, backName: text("window.back", {title: from})};
    }
    if (view.inside !== null) {
        return {title: view.inside.title, backLabel: view.title, backName: text("window.back", {title: view.title})};
    }
    return null;
});

function back(): void {
    const claim = chrome.titleClaim.value;
    if (claim !== null) {
        claim.back();
        return;
    }
    if (current.value?.inside !== null) model.leaveInside();
}

const badge = computed(() => {
    if (model.layer.value !== "project" || current.value === null || current.value.notice === "shared" || current.value.id === "about") return null;
    const title = model.projectTitle.value;
    return title === null ? text("window.onlyBookUntitled") : text("window.onlyBook", {title});
});

const changed = computed(() => {
    const count = model.changed.value.length;
    if (count === 0 || chrome.titleClaim.value !== null) return null;
    return {text: text(model.layer.value === "project" ? "window.changedBook" : "window.changed", {count}), action: text("window.resetAll"), disabled: !model.writable.value};
});

/** “全部还原”确认框里要还原的几项；打开时定下，还原途中改过的项变少时框里的字不跟着变。 */
const resetting = shallowRef<{readonly count: number; readonly titles: string; readonly project: boolean} | null>(null);
const resetOpen = ref(false);
function askReset(): void {
    const settings = model.changed.value;
    resetting.value = {count: settings.length, titles: settings.map((setting) => port.t(setting.definition.declaration.title)).join(text("window.listSeparator")), project: model.layer.value === "project"};
    resetOpen.value = true;
}

// ── 内容 ──

type EntryPart = Extract<SettingsPartView, {kind: "entry"}>;
type Block = {readonly kind: "part"; readonly key: string; readonly part: Exclude<SettingsPartView, EntryPart>} | {readonly kind: "entries"; readonly key: string; readonly entries: ReadonlyArray<EntryPart>};

/** 相邻的几个入口（整块的分区）收进同一张卡片。 */
const blocks = computed<ReadonlyArray<Block>>(() => {
    const list: Block[] = [];
    for (const part of current.value?.parts ?? []) {
        const last = list[list.length - 1];
        if (part.kind !== "entry") list.push({kind: "part", key: part.id, part});
        else if (last?.kind === "entries") list[list.length - 1] = {...last, entries: [...last.entries, part]};
        else list.push({kind: "entries", key: `entry:${part.id}`, entries: [part]});
    }
    return list;
});
const alone = computed(() => current.value !== null && (current.value.inside !== null || current.value.parts.length === 1));

// ── “服务商与模型”与“外部 Agent”页内常驻左栏子视图导航 ──
// 左栏名单始终留在主页面上，平级子视图仅把对应分区 Teleport 到右侧工作区，不钻第二层、不毁既有滚动与挂载态。
type SubViewTabLabelKey =
    | "window.modelsTabs.roles"
    | "window.modelsTabs.protection"
    | "window.externalTabs.access"
    | "window.externalTabs.mcp"
    | "window.externalTabs.codex"
    | "window.externalTabs.antigravity";

interface SubViewTabDef {
    readonly id: string;
    readonly labelKey?: SubViewTabLabelKey;
    readonly icon: string;
    readonly sections: ReadonlySet<string>;
}

interface SubViewPlaceDef {
    readonly hostSection: string;
    readonly defaultTab: string;
    readonly tabs: ReadonlyArray<SubViewTabDef>;
}

const SUBVIEW_PLACE_DEFS: Readonly<Record<string, SubViewPlaceDef>> = {
    models: {
        hostSection: "nbook.models.providers",
        defaultTab: "providers",
        tabs: [
            {id: "providers", icon: "i-lucide-server", sections: new Set(["nbook.models.providers"])},
            {id: "roles", labelKey: "window.modelsTabs.roles", icon: "i-lucide-cpu", sections: new Set(["nbook.models.roles"])},
            {id: "protection", labelKey: "window.modelsTabs.protection", icon: "i-lucide-shield", sections: new Set(["nbook.agent.reliability", "nbook.models.compaction"])},
        ],
    },
    external: {
        hostSection: "nbook.agent.external-usage",
        defaultTab: "usage",
        tabs: [
            {id: "usage", icon: "i-lucide-gauge", sections: new Set(["nbook.agent.external-usage"])},
            {id: "access", labelKey: "window.externalTabs.access", icon: "i-lucide-folder-pen", sections: new Set(["nbook.agent.external", "nbook.mcp-server.local-service"])},
            {id: "mcp", labelKey: "window.externalTabs.mcp", icon: "i-lucide-plug", sections: new Set(["nbook.mcp-server"])},
            {id: "codex", labelKey: "window.externalTabs.codex", icon: "i-lucide-square-terminal", sections: new Set(["nbook.agent.codex"])},
            {id: "antigravity", labelKey: "window.externalTabs.antigravity", icon: "i-lucide-rocket", sections: new Set(["nbook.agent.antigravity"])},
        ],
    },
};

const activeSubTabByPlace = ref<Record<string, string>>({models: "providers", external: "usage"});
const subViewPlaceDef = computed((): SubViewPlaceDef | null => {
    const view = current.value;
    if (view === null || view.inside !== null || view.parts.length <= 1) return null;
    const def = SUBVIEW_PLACE_DEFS[view.id];
    if (def === undefined) return null;
    const present = new Set(view.parts.map((part) => part.id));
    if (!present.has(def.hostSection)) return null;
    return def;
});
const placeSubTabs = computed<ReadonlyArray<SubViewTabDef>>(() => {
    const view = current.value;
    const def = subViewPlaceDef.value;
    if (view === null || def === null) return [];
    const present = new Set(view.parts.map((part) => part.id));
    const available = def.tabs.filter((tab) => [...tab.sections].some((id) => present.has(id)));
    return available.length >= 2 ? available : [];
});
const activePlaceTab = computed((): SubViewTabDef | null => {
    const view = current.value;
    const tabs = placeSubTabs.value;
    if (view === null || tabs.length === 0) return null;
    const wanted = activeSubTabByPlace.value[view.id];
    return tabs.find((tab) => tab.id === wanted) ?? tabs[0] ?? null;
});
const tabForPlaceSection = (sectionId: string | null): string | null => {
    if (sectionId === null) return null;
    return placeSubTabs.value.find((tab) => tab.sections.has(sectionId))?.id ?? null;
};

const placeSubViewItems = computed<ReadonlyArray<SettingsSubViewItem>>(() => placeSubTabs.value
    .flatMap((tab) => {
        if (tab.labelKey === undefined) return [];
        let alert: string | null = null;
        for (const sectionId of tab.sections) {
            if (alert === null) alert = chrome.sectionAlerts.value.get(sectionId) ?? null;
        }
        return [{
            id: tab.id,
            label: text(tab.labelKey),
            icon: tab.icon,
            alert,
        }];
    }));

const subViewTarget = shallowRef<HTMLElement | null>(null);
const railHosted = computed(() => subViewTarget.value !== null);

watch([placeSubTabs, () => current.value?.id] as const, ([tabs]) => {
    if (tabs.length < 2) {
        chrome.setSubView(null);
        subViewTarget.value = null;
        return;
    }
    const fallback = subViewPlaceDef.value?.defaultTab ?? tabs[0]!.id;
    chrome.setSubView({
        active: computed(() => activePlaceTab.value?.id ?? fallback),
        items: placeSubViewItems,
        select: (id: string) => setPlaceSubTab(id),
        subViewTarget,
        attachSubViewTarget: (element: HTMLElement) => {
            subViewTarget.value = element;
            return () => {
                if (subViewTarget.value === element) subViewTarget.value = null;
            };
        },
    });
}, {immediate: true});

watch([() => current.value?.id, open], ([placeId, isOpen], [prevPlace, prevOpen]) => {
    if ((prevPlace !== undefined && placeId !== prevPlace) || (!isOpen && prevOpen === true)) {
        chrome.clearSectionAlerts();
    }
});

// 不含子视图 id：在同一页的子视图间切换时，已访问的子视图保持挂载（v-show），选中项、筛选、折叠、滚动与编辑窗口均保留；
// 未访问的分段延迟到首次点到时再挂载，避免首开或冷跳某一分段时把别的分段一并挂起多发请求。
const placeKey = computed(() => (current.value === null ? null : `${current.value.id}\n${current.value.inside?.id ?? ""}`));
const visitedSubTabs = ref(new Set<string>());

/**
 * 全局搜索命中（spotlight）或外部经 section/focus 打开时，在单条同步 watcher 里先算清目标分段再写 `visitedSubTabs`，
 * 避免拆成两条 `flush: "sync"` watcher 时因触发先后把旧默认分段提前挂起。
 */
watch(
    [placeKey, open, () => current.value?.id, () => model.section.value, () => model.spotlight.value],
    ([nextPlace, isOpen, placeId, sec, spot], prev) => {
        const prevPlaceKey = prev?.[0];
        const prevOpen = prev?.[1];
        const prevPlace = prev?.[2];
        const prevSec = prev?.[3];
        const placeChanged = prev === undefined || nextPlace !== prevPlaceKey || isOpen !== prevOpen;

        if (placeId !== undefined && placeSubTabs.value.length > 0) {
            const currentWanted = activeSubTabByPlace.value[placeId];
            let nextTab: string | null = null;
            const fromSpotlight = tabForPlaceSection(spot?.section ?? null);
            if (fromSpotlight !== null) {
                nextTab = fromSpotlight;
            } else if (sec !== prevSec) {
                const fromSec = tabForPlaceSection(sec);
                if (fromSec !== null) nextTab = fromSec;
                else if (prevPlace !== placeId || !placeSubTabs.value.some((tab) => tab.id === currentWanted)) {
                    nextTab = placeSubTabs.value[0]!.id;
                }
            } else if (prevPlace !== placeId || !placeSubTabs.value.some((tab) => tab.id === currentWanted)) {
                nextTab = tabForPlaceSection(sec) ?? placeSubTabs.value[0]!.id;
            }
            if (nextTab !== null && nextTab !== currentWanted) {
                activeSubTabByPlace.value = {...activeSubTabByPlace.value, [placeId]: nextTab};
            }
        }

        const resolved = activePlaceTab.value;
        if (placeChanged) {
            const next = new Set<string>();
            if (isOpen && nextPlace !== null && resolved !== null) next.add(resolved.id);
            visitedSubTabs.value = next;
        } else if (isOpen && resolved !== null && !visitedSubTabs.value.has(resolved.id)) {
            const next = new Set(visitedSubTabs.value);
            next.add(resolved.id);
            visitedSubTabs.value = next;
        }
    },
    {immediate: true, flush: "sync"},
);

function isHostPartId(partId: string): boolean {
    return partId === subViewPlaceDef.value?.hostSection;
}

function isBlockInActiveTab(block: Block): boolean {
    const tab = activePlaceTab.value;
    if (tab === null) return true;
    return block.kind === "part" && tab.sections.has(block.part.id);
}
function isSubViewPart(block: Block): boolean {
    return placeSubTabs.value.length > 0 && block.kind === "part" && !isHostPartId(block.part.id);
}
function isBlockVisible(block: Block): boolean {
    if (railHosted.value && block.kind === "part" && isHostPartId(block.part.id)) return true;
    return isBlockInActiveTab(block);
}
const activeTabBlockCount = computed(() => (activePlaceTab.value === null ? blocks.value.length : blocks.value.filter(isBlockInActiveTab).length));
const firstActiveTabBlockKey = computed(() => (activePlaceTab.value === null ? null : blocks.value.find(isBlockInActiveTab)?.key ?? null));
const isBlockAlone = (block: Block): boolean => alone.value || (activePlaceTab.value !== null && activeTabBlockCount.value === 1 && isBlockInActiveTab(block));
const effectiveFill = computed(() => current.value?.fill === true || activePlaceTab.value !== null);

function isBlockMounted(block: Block): boolean {
    if (activePlaceTab.value === null || block.kind !== "part") return true;
    // 左栏始终留在主页面上，因此保持宿主分区挂载；其余子视图首次点到才挂载。
    if (isHostPartId(block.part.id)) return true;
    const owner = placeSubTabs.value.find((tab) => tab.sections.has(block.part.id));
    return owner === undefined || visitedSubTabs.value.has(owner.id);
}

function setPlaceSubTab(next: unknown): void {
    const placeId = current.value?.id;
    if (placeId === undefined || typeof next !== "string") return;
    if (!placeSubTabs.value.some((tab) => tab.id === next)) return;
    activeSubTabByPlace.value = {...activeSubTabByPlace.value, [placeId]: next};
    if (open.value && !visitedSubTabs.value.has(next)) {
        const updated = new Set(visitedSubTabs.value);
        updated.add(next);
        visitedSubTabs.value = updated;
    }
}

const hasNavPlace = (id: string): boolean => model.nav.value.some((group) => group.items.some((item) => item.id === id));
const headingSubtitle = computed((): string | null => {
    if (replacement.value !== null) return null;
    const id = current.value?.id;
    if (id === "external") return text("window.subtitles.external");
    if (id === "models") return text("window.subtitles.models");
    return null;
});
const headingJump = computed((): {readonly label: string; readonly target: string} | null => {
    if (replacement.value !== null) return null;
    const id = current.value?.id;
    if (id === "external" && hasNavPlace("models")) return {label: text("window.jumps.toModels"), target: "models"};
    if (id === "models" && hasNavPlace("external")) return {label: text("window.jumps.toExternal"), target: "external"};
    return null;
});
function onHeadingJump(): void {
    if (headingJump.value !== null) model.select(headingJump.value.target);
}

const scroller = ref<HTMLElement | null>(null);
const content = ref<HTMLElement | null>(null);
const scrolled = ref(false);
function onScroll(): void {
    scrolled.value = (scroller.value?.scrollTop ?? 0) > 4;
}

// Chromium 对 display: none 子树里的滚动容器会归零 scrollTop，切换分段前先记下外层与内层滚动位置，切回后恢复。
const tabScroll = new Map<string, {outer: number; inner: Array<readonly [HTMLElement, number]>}>();
let lastSpotlightToken = -1;
watch([placeKey, open], () => {
    tabScroll.clear();
});
watch(activePlaceTab, (_next, prev) => {
    if (prev === null || prev === undefined) return;
    const inner: Array<readonly [HTMLElement, number]> = [];
    for (const sectionId of prev.sections) {
        const sectionEl = root.value?.querySelector<HTMLElement>(`[data-settings-section="${CSS.escape(sectionId)}"]`);
        if (sectionEl === null || sectionEl === undefined) continue;
        const host = sectionEl.closest<HTMLElement>("[data-models-subview-host]");
        if (host !== null && host.scrollTop > 0) inner.push([host, host.scrollTop] as const);
        for (const el of sectionEl.querySelectorAll<HTMLElement>("[data-models-scroll], [data-external-scroll], .provider-detail__body, .provider-rail__list, .all-models__scroll")) {
            if (el.scrollTop > 0) inner.push([el, el.scrollTop] as const);
        }
    }
    tabScroll.set(prev.id, {outer: scroller.value?.scrollTop ?? 0, inner});
}, {flush: "sync"});
watch(activePlaceTab, (next, prev) => {
    if (next === null || prev === null || prev === undefined || next.id === prev.id) return;
    const spot = model.spotlight.value;
    if (spot !== null && spot.token !== lastSpotlightToken) {
        lastSpotlightToken = spot.token;
        return;
    }
    const saved = tabScroll.get(next.id);
    if (scroller.value !== null) scroller.value.scrollTop = saved?.outer ?? 0;
    scrolled.value = (scroller.value?.scrollTop ?? 0) > 4;
    if (saved !== undefined) {
        for (const [el, top] of saved.inner) {
            if (el.isConnected) el.scrollTop = top;
        }
    }
}, {flush: "post"});

const positionNow = (): {readonly row: number; readonly layer: number} => ({
    row: model.nav.value.flatMap((group) => group.items).findIndex((item) => item.id === model.place.value),
    layer: model.layer.value === "user" ? 0 : 1,
});
let shownAt = positionNow();

/**
 * 换页：内容从左栏里的那个方向淡入，从顶上看起；换范围：内容从那一侧淡入，滚到哪里就还在哪里。窗口打开那一次由窗口自己的展开
 * 交代，不另放。
 */
watch([placeKey, () => model.layer.value], ([place], [previous]) => {
    const before = shownAt;
    shownAt = positionNow();
    if (place !== previous) {
        claimed.value = null;
        if (scroller.value !== null) scroller.value.scrollTop = 0;
        scrolled.value = false;
    }
    if (previous === null || content.value === null || !model.open.value) return;
    const layer = shownAt.layer - before.layer;
    playContentEnter(content.value, layer === 0 ? {y: Math.sign(shownAt.row - before.row) as -1 | 0 | 1, distance: 8} : {x: Math.sign(layer) as -1 | 0 | 1});
}, {flush: "post"});

// ── 滚到要看的那一处 ──

/** 那一行亮多久（毫秒）：够眼睛找到它，又不留着碍事。 */
const FLASH_MS = 2400;
let seeking: MutationObserver | null = null;
let flash: Animation | null = null;
function stopSeeking(): void {
    seeking?.disconnect();
    seeking = null;
}
onBeforeUnmount(stopSeeking);

/**
 * 元素在滚动区里排在多高的地方，与滚到哪无关。用排版的位置，不用 `getBoundingClientRect`：窗口带着缩放展开，内容常常
 * 在途中就到，量到的是缩小了的距离；动画走完不会再有内容变化来补一次，就一直停歪在那里。
 */
function topWithin(box: HTMLElement, element: HTMLElement): number {
    let top = 0;
    for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) top += at.offsetTop;
    for (let at: Element | null = box; at instanceof HTMLElement; at = at.offsetParent) top -= at.offsetTop;
    // 排版位置不看滚动：夹在中间、自己也滚的容器滚掉的要减去。
    for (let at = element.parentElement; at !== null && at !== box; at = at.parentElement) top -= at.scrollTop;
    return top;
}

function bring(element: HTMLElement, center: boolean): void {
    const box = element.closest<HTMLElement>("[data-models-subview-host]") ?? scroller.value;
    if (box === null) return;
    // 标题区浮在滚动区上面，内容的上内边距就是它的高。
    const covered = (Number.parseFloat(getComputedStyle(box).paddingTop) || 0) + 8;
    box.scrollTop = topWithin(box, element) - (center ? Math.max(covered, (box.offsetHeight - element.offsetHeight) / 2) : covered);
}

function light(element: HTMLElement): void {
    if (typeof element.animate !== "function") return;
    flash?.cancel();
    const on = {backgroundColor: "color-mix(in srgb, var(--accent-main) 9%, transparent)", boxShadow: "0 0 0 6px color-mix(in srgb, var(--accent-main) 9%, transparent), 0 0 0 8px var(--accent-main)", borderRadius: "6px"};
    flash = element.animate([on, {...on, offset: 0.55}, {backgroundColor: "transparent", boxShadow: "0 0 0 6px transparent, 0 0 0 8px transparent", borderRadius: "6px"}], {duration: FLASH_MS, easing: "ease-out"});
}

/**
 * 页面是晚到的（插件刚激活、组件刚加载）：先滚到它的分区，那一行画出来时再滚过去；没指定行时一直跟着：前面的分区
 * 晚到、撑高都会把它推走，算不出哪一次是最后一次。用户自己动了滚轮、按了页面或键盘就不再动。
 */
function seek(target: SettingsSpotlight): void {
    stopSeeking();
    const part = content.value?.querySelector<HTMLElement>(`[data-settings-section="${CSS.escape(target.section)}"]`) ?? null;
    if (part === null) return;
    const {key} = target;
    if (key === null) {
        if (alone.value) return;
        bring(part, false);
        seeking = new MutationObserver(() => bring(part, false));
        seeking.observe(content.value!, {childList: true, subtree: true});
        return;
    }
    const row = (): HTMLElement | null => part.querySelector<HTMLElement>(`[data-settings-row="${CSS.escape(key)}"], [data-settings-item~="${CSS.escape(key)}"]`);
    const found = row();
    if (found !== null) {
        bring(found, true);
        light(found);
        return;
    }
    if (!alone.value) bring(part, false);
    seeking = new MutationObserver(() => {
        const late = row();
        if (late === null) return;
        stopSeeking();
        bring(late, true);
        light(late);
    });
    seeking.observe(part, {childList: true, subtree: true});
}
watch(() => model.spotlight.value, (target) => {
    if (target === null) stopSeeking();
    else void nextTick(() => seek(target));
}, {flush: "post"});
// 打开窗口那一次：内容要等外框挂上才有。
watch(content, (element, previous) => {
    if (element !== null && previous === null && model.spotlight.value !== null) seek(model.spotlight.value);
}, {flush: "post"});

// ── 窄窗口 ──

/** 同左栏与标题区的 `@container` 判据。关闭按钮由外框画在容器外面，容器查询管不到，只能量。 */
const NARROW_MAX = 600;
const narrow = ref(false);
const resize = new ResizeObserver(() => {
    narrow.value = (root.value?.clientWidth ?? Number.POSITIVE_INFINITY) <= NARROW_MAX;
});
watch(root, (element, previous) => {
    if (previous) resize.unobserve(previous);
    if (element) resize.observe(element);
});
onBeforeUnmount(() => resize.disconnect());

// ── 焦点与按键 ──

function focusCurrent(): void {
    side.value?.focusCurrent();
}

// 已开着时再执行打开命令：把焦点拉回窗口（输出 15“已开着时只聚焦”）。
watch(() => model.focusRequest.value, () => void nextTick(focusCurrent));

/**
 * `Mod+F` 只在窗口里接住（监听挂在窗口面板上，焦点在窗口外时浏览器与编辑器照旧）；焦点在设置文件的文本框里时放行，
 * 那里要的是浏览器的页内查找。
 */
function onRootKeydown(event: KeyboardEvent): void {
    stopSeeking();
    if (composing(event) || !isModKey(event, "KeyF")) return;
    if (event.target instanceof Element && event.target.closest("[data-settings-file]") !== null) return;
    event.preventDefault();
    side.value?.focusSearch();
}

/**
 * 确认框关掉之后焦点去哪（AlertDialog 没有触发器时不自己归还）：“继续编辑”回到弹出之前的位置；“放弃”按动作去它该在的
 * 地方，换范围的回范围、打开设置文件的进文本框，其余到左栏的当前项（正在搜索时是搜索框）。三样在确认框打开时记下，关掉时
 * 取走并清零。
 */
let beforeLeave: HTMLElement | null = null;
let leaveKind: SettingsLeaveTarget["kind"] | null = null;
let leaveConfirmed = false;
watch(() => model.leaving.value, (leaving, previous) => {
    if (leaving === null) return;
    if (previous === null) beforeLeave = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    leaveKind = leaving.kind;
});

function onLeaveClosed(): void {
    const target = beforeLeave;
    const kind = leaveKind;
    const confirmed = leaveConfirmed;
    beforeLeave = null;
    leaveKind = null;
    leaveConfirmed = false;
    if (!model.open.value) return;
    if (!confirmed) {
        if (target !== null && target.isConnected) target.focus();
        else focusCurrent();
    } else if (kind === "layer") side.value?.focusScope();
    else if (kind === "file") focusFileText();
    else focusCurrent();
}

/**
 * 打开设置文件之后焦点在文本框里。`closed` 在确认框的关闭动画之后才来，文件视图可能已经读完并按出错位置把光标放好了，
 * 这时不动它；还在读的时候由视图读完定位时自己聚焦。
 */
function focusFileText(): void {
    const view = root.value?.querySelector<HTMLElement>("[data-settings-file]");
    if (view === null || view === undefined || view.contains(document.activeElement)) return;
    view.querySelector<HTMLElement>("[data-settings-file-text]")?.focus();
}

function confirmLeave(): void {
    leaveConfirmed = true;
    model.confirmLeave();
}

/** AlertDialog 是受控的：`Esc` 只发出 `update:open(false)`，要这里当作“继续编辑”。它也先于确认发出，所以等这一轮处理完再看。 */
function onLeaveOpen(open: boolean): void {
    if (open) return;
    queueMicrotask(() => {
        if (!leaveConfirmed) model.cancelLeave();
    });
}
</script>

<template>
    <!-- 不绑 `dirty`：关窗与换页、切标签等一起走 `model.leaving`（`model.close()` 先看有没有未保存的页面，再弹下面那个确认），
         关窗也可能来自别处（命令、再次打开设置），窗口自带的放弃确认管不到它们，两个一起开会问两遍。 -->
    <FloatingWindow
        class="settings-dialog"
        :class="{'settings-dialog--narrow': narrow}"
        :open="open"
        :dirty="false"
        :title="text('window.title')"
        :show-header="false"
        :close-label="text('window.close')"
        closable
        resizable
        flush
        :show-footer="false"
        :width="size.width"
        :height="size.height"
        :max-height="MAX_HEIGHT"
        :min-width="MIN_SETTINGS_WINDOW_SIZE.width"
        :min-height="MIN_SETTINGS_WINDOW_SIZE.height"
        initial-focus="[data-settings-nav-current]"
        @request-close="model.close()"
        @update:width="(width: number) => model.resize({width})"
        @update:height="(height: number) => model.resize({height})"
        @keydown="onRootKeydown"
    >
        <div ref="root" class="settings-window" data-settings-window>
            <div class="settings-window__split">
                <SettingsSide ref="side" :window="model" />
                <div v-if="current === null" class="settings-window__main"><p class="settings-window__empty">{{ text('window.empty') }}</p></div>
                <div v-else class="settings-window__main" :data-settings-place="current.id" :data-settings-inside="current.inside?.id" :data-fill="effectiveFill ? '' : undefined" :data-settings-tab="activePlaceTab?.id">
                    <SettingsSectionHeading
                        :title="current.title"
                        :subtitle="headingSubtitle"
                        :badge="badge"
                        :changed="changed"
                        :notice="notice"
                        :replacement="replacement"
                        :jump="headingJump"
                        :scrolled="scrolled"
                        @open-file="openFile"
                        @back="back"
                        @reset-all="askReset"
                        @jump="onHeadingJump"
                    />
                    <!-- 占满整块的分区自己滚动，其余放进封顶的内容列、由外层滚动（输出 3）。 -->
                    <div ref="scroller" class="settings-window__scroll" @scroll="onScroll" @wheel.passive="stopSeeking" @pointerdown="stopSeeking">
                        <div :key="placeKey ?? ''" ref="content" class="settings-window__column">
                            <div v-if="current.notice !== null" class="settings-window__share" data-settings-place-notice>
                                <span>{{ text(current.notice === 'shared' ? 'window.sharedPlace' : 'window.projectOnlyPlace') }}</span>
                                <Button v-if="current.notice === 'shared'" size="sm" variant="secondary" data-settings-to-everywhere @click="model.setLayer('user')">{{ text('window.toEverywhere') }}</Button>
                                <Button v-else-if="model.bound.value" size="sm" variant="secondary" data-settings-to-book @click="model.setLayer('project')">{{ model.projectTitle.value === null ? text('window.toBookUntitled') : text('window.toBook', {title: model.projectTitle.value}) }}</Button>
                            </div>
                            <template v-for="block in blocks" :key="block.key">
                                <Teleport v-if="block.kind === 'part' && isBlockMounted(block)" :to="subViewTarget" :disabled="!(railHosted && isSubViewPart(block))">
                                    <SettingsPart
                                        v-show="(claimed === null || claimed === block.part.id) && isBlockVisible(block)"
                                        class="settings-window__block"
                                        :data-subview-block="railHosted && isSubViewPart(block) ? '' : undefined"
                                        :data-tab-hidden="isBlockInActiveTab(block) ? undefined : ''"
                                        :data-tab-first="firstActiveTabBlockKey === block.key ? '' : undefined"
                                        :window="model"
                                        :part="block.part"
                                        :alone="isBlockAlone(block)"
                                        :quiet="current.notice === 'shared'"
                                        :allow-browse-when-locked="isHostPartId(block.part.id)"
                                        @claimed="(value: boolean) => { claimed = value ? block.part.id : null; }"
                                    />
                                </Teleport>
                                <SettingsGroup
                                    v-else-if="block.kind === 'entries'"
                                    v-show="claimed === null && isBlockInActiveTab(block)"
                                    class="settings-window__block"
                                    :data-tab-hidden="isBlockInActiveTab(block) ? undefined : ''"
                                    :data-tab-first="firstActiveTabBlockKey === block.key ? '' : undefined"
                                    bare
                                >
                                    <SettingsPageList
                                        class="settings-window__entries"
                                        :items="block.entries.map((entry) => ({id: entry.id, title: entry.name, ...(entry.description === null ? {} : {description: entry.description})}))"
                                        :model-value="null"
                                        :label="current.title"
                                        @update:model-value="(id: string | null) => { if (id !== null) model.select(id); }"
                                    />
                                </SettingsGroup>
                            </template>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <AlertDialog
            :open="model.leaving.value !== null"
            :title="text('window.leave.title')"
            :description="text('window.leave.description', {title: current?.inside?.title ?? current?.title ?? ''})"
            :confirm-label="text('window.leave.discard')"
            :cancel-label="text('window.leave.keepEditing')"
            tone="neutral"
            data-settings-leave
            @update:open="onLeaveOpen"
            @confirm="confirmLeave"
            @cancel="model.cancelLeave()"
            @closed="onLeaveClosed"
        />
        <AlertDialog
            :open="resetOpen"
            :title="text('window.resetConfirm.title', {count: resetting?.count ?? 0})"
            :description="text(resetting?.project === true ? 'window.resetConfirm.project' : 'window.resetConfirm.user', {titles: resetting?.titles ?? ''})"
            :confirm-label="text('window.resetAll')"
            tone="neutral"
            data-settings-reset-confirm
            @update:open="(value: boolean) => { resetOpen = value; }"
            @confirm="model.resetChanged()"
        />
    </FloatingWindow>
</template>

<style scoped>
/* 窗口的底比卡片深一档，卡片才浮得起来；标题区滚动时垫的也是它。 */
.settings-window {
    --settings-window-surface: color-mix(in srgb, var(--bg-panel) 52%, var(--bg-sidebar));
    /* 标题与内容离右半边两侧的距离；标题区的高在内容里是上内边距。 */
    --settings-inset: 56px;

    height: 100%;
    min-height: 0;
    border-radius: inherit;
    background: var(--settings-window-surface);
    container-name: settings-window;
    container-type: inline-size;
    /* 自成一层：标题区滚动时垫的底不盖住外框画的关闭按钮。 */
    isolation: isolate;
    overflow: clip;
}

.settings-window__split {
    display: flex;
    height: 100%;
    min-height: 0;
}

.settings-window__main {
    position: relative;
    min-width: 0;
    min-height: 0;
    flex: 1;
}

.settings-window__scroll {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    padding: 72px var(--settings-inset) 40px;

    /* 标题区盖在滚动区上面：Tab 往回走、跳到某一行时，那一处不停在标题区底下。 */
    scroll-padding-top: 72px;
    scrollbar-color: color-mix(in srgb, var(--text-main) 14%, transparent) transparent;
    scrollbar-width: thin;
}

/* 自成一层：控件里抬高了层级的部分（分段控件的字）滚到标题区底下时不透出来。 */
.settings-window__column {
    isolation: isolate;
    max-width: 760px;
    margin-inline: auto;
}

.settings-window__block + .settings-window__block,
.settings-window__share + .settings-window__block {
    margin-top: 28px;
}

/* 同一页里别的分段用 v-show 保留挂载：隐藏的兄弟不给当前分段首块加顶距，共用提示条后照旧留 28px。 */
.settings-window__block[data-tab-hidden] + .settings-window__block {
    margin-top: 0;
}

.settings-window__share ~ .settings-window__block[data-tab-first] {
    margin-top: 28px;
}

/* 整块的分区：不封顶、外层不滚动，高度由窗口给。 */
.settings-window__main[data-fill] .settings-window__scroll {
    overflow: hidden;
    padding-bottom: 0;
}

.settings-window__main[data-fill] .settings-window__column {
    display: flex;
    max-width: none;
    height: 100%;
    flex-direction: column;
}

.settings-window__main[data-fill] .settings-window__block:not([data-subview-block]) {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.settings-window__main[data-fill] .settings-window__block:not([data-subview-block]) :deep(.settings-part__body) {
    min-height: 0;
    flex: 1;
}

/*
 * “服务商与模型”与“外部 Agent”页：整块模式（data-fill）把标题区与下方双栏做流式纵排，两侧内缩收紧为 24px 把横向空间留给双栏与列表；
 * 标题区右端仍保留 56px（与其余分区一致），给窗口右上角悬浮的关闭按钮留空，避免“改过 N 项 / 全部还原”与互跳按钮贴近或压住 ×；
 * 窗口缩到 600px 以下时关闭按钮上移到左栏顶行，标题区右端恢复为 `--settings-inset`。其余页不受影响。
 * 不在 `__main` 上再声明 `container-type: inline-size`，以免劫持内部 `SettingsSectionHeading` 与下方 `@container (max-width: 600px)` 对 `.settings-window` 宽度的判定。
 */
.settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] {
    --settings-inset: 24px;

    display: flex;
    flex-direction: column;
}

.settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] :deep(.settings-section-heading) {
    position: relative;
    flex: none;
    padding-right: max(var(--settings-inset), 56px);
}

.settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] .settings-window__scroll {
    position: relative;
    flex: 1;
    min-height: 0;
    padding: 0 var(--settings-inset) 16px;
}

.settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] .settings-window__share {
    margin-bottom: var(--space-3);
}

.settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] .settings-window__share + .settings-window__block,
.settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] .settings-window__share ~ .settings-window__block[data-tab-first] {
    margin-top: 0;
}

@container settings-window (max-width: 840px) {
    .settings-window__main:is([data-settings-place="models"], [data-settings-place="external"]):not([data-fill]) .settings-window__scroll {
        padding-top: 72px;
        padding-inline: 16px;
        scroll-padding-top: 72px;
    }

    .settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] :deep(.settings-section-heading) {
        padding-left: 16px;
    }

    .settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] .settings-window__scroll {
        padding-inline: 16px;
    }
}

.settings-window__share {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4) var(--space-5);
    padding: 10px 10px 10px 16px;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
    font-size: var(--text-sm);
    line-height: 20px;
    color: var(--text-main);
}

.settings-window__share > span {
    min-width: 0;
    flex: 1 1 220px;
}

/* 左右内边距同 `SettingsGroup` 的卡片，字与别的卡片里的字对齐；行两侧伸出的淡底落在这段内边距里。 */
.settings-window__entries {
    padding: var(--space-4) var(--space-6);
}

.settings-window__empty {
    margin: 0;
    padding: 72px var(--settings-inset);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

/* 窄窗口（窗口自己比 600px 窄，输出 16）：左栏在顶上，内容在下面，两侧只留一档。判据是窗口自己的宽度，不是屏幕宽度。 */
@container (max-width: 600px) {
    .settings-window__split {
        --settings-inset: 16px;

        flex-direction: column;
    }

    .settings-window__main:is([data-settings-place="models"], [data-settings-place="external"])[data-fill] :deep(.settings-section-heading) {
        padding-right: var(--settings-inset);
    }

    .settings-window__scroll {
        padding-top: 52px;
        padding-bottom: 24px;
        scroll-padding-top: 52px;
    }
}

/* 关闭按钮在标题区右端的留白里，与标题同一条中线；窄窗口里在左栏那一块的右端，与搜索框同一条中线。 */
:global(.settings-dialog.nb-dialog .nb-dialog__corner-close) {
    top: 22px;
    right: 14px;
}

:global(.settings-dialog--narrow.nb-dialog .nb-dialog__corner-close) {
    top: 17px;
}

/*
 * 带场景的主题（docs/specs/theme/skins.md 输出 15）：窗口里铺一层淡淡的场景，不管窗口后面是什么页面，窗口自己都带着主题的味道。
 * 淡到文字与控件的对比度几乎不受影响。变量名见 src/ui/theme/skin-vars.ts；没有场景的主题不写 data-nb-skin-scene，这一层不存在。
 * 选择器整个写在 `:global()` 里：`:global(a) .b` 在 scoped 样式里会被编译成只剩 `a`，规则落到 `<html>` 上。
 */
:global([data-nb-skin-scene] .settings-window) {
    position: relative;
    isolation: isolate;
}

:global([data-nb-skin-scene] .settings-window::before) {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background: var(--skin-scene) var(--skin-empty-position, center) / cover no-repeat;
    opacity: 0.16;
}

@media (prefers-contrast: more), (forced-colors: active) {
    :global([data-nb-skin-scene] .settings-window::before) {
        display: none;
    }
}
</style>
