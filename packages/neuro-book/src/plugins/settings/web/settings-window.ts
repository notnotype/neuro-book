/**
 * 设置窗口的模型（docs/specs/settings/settings-window.md）：左栏、当前页与范围、尺寸、通用列表的写入与 page 分区的加载。
 * `SettingsWindow.vue` 只呈现这里的状态、把动作交回来；命令 `nbook.settings.open` 与公开键 `nbook.settings/windowOpen`
 * 也读写这里。由 `nbook.settings` 的窗口入口按激活创建，随入口这一代释放。
 *
 * 左栏的一项是一页（`CatalogPlace`），一页里从上到下叠着一个或几个分区。外面只认分区：命令、页面引导与插件给的都是
 * 分区 id，`locate` 把它换成“哪一页、要不要进到下一级”。占满整块、自己滚动的分区（`fill` 与设置文件）叠不进内容列，
 * 在有好几个分区的页里是一行入口，点开后这一页只剩它（`inside`）。
 *
 * 左栏与配置项的落位在第一次用到时（打开窗口、读左栏）算一次：分区目录与已接受的配置项声明在入口的一生里不变（插件
 * 集合不变）。窗口入口在每个页面启动即激活，没打开过设置的页面不必为它排序，指向不存在的分区的诊断也在那时才记。
 *
 * page 分区的实例在这里而不在组件里：离开分区时页面卸载，回到分区时用缓存的组件定义重新创建（输出 6），缓存要比页面活得
 * 久。交付撤回时同步作废缓存：撤回与再次交付可能挨在同一轮里发生，等到界面刷新再看就分不出句柄换过。
 *
 * 页面上下文按“一次显示”给：页面挂着（窗口开着、分区在当前这一页里露着、页面已就绪）的这段时间用同一个上下文，换范围时
 * 不变；这段结束（离开、关窗口、重新加载、撤回）时它作废，未保存的标记随之清掉，旧页面晚到的 `dirty` 调用不再算数。
 * 会离开当前页面的动作都经 `requestLeave`：有页面报了未保存时先等用户确认（输出 22）。
 */

import {describeDiagnosticError} from "@notnotype/nb-runtime/diagnostics";
import {computed, effectScope, markRaw, readonly, ref, shallowReactive, shallowRef, watch} from "@vue/reactivity";
import type {ComputedRef, Ref} from "@vue/reactivity";
import type {Component} from "vue";

import type {FormOptionSources} from "@notnotype/nb-form/vue";
import type {TextParams} from "@notnotype/nb-ui/text";

import type {CommandResult} from "nbook/plugins/commands/shared/contracts";
import type {NotificationInput} from "nbook/plugins/workbench/shared/contracts";
import type {DisplayLocale, DisplayText, TextResolver} from "nbook/shared/localized-text";
import {isModified, isReadOnlySetting} from "nbook/ui/settings/row-state";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import type {SettingDefinition, SettingLayer, SettingsFailure, SettingsService, SettingUpdateOptions, SettingWriteResult} from "nbook/shared/settings";

import {SETTINGS_PLACE_GROUPS, SETTINGS_SECTION_CATEGORIES} from "../shared/contracts";
import type {SettingsCatalogView, SettingsPlace, SettingsSectionCategory} from "../shared/contracts";
import type {LayerTextPosition, LayerTextProblem} from "../shared/layers";
import {settingsText} from "../shared/text";
import type {SettingsTextKey} from "../shared/text";
import type {LayerFile} from "../shared/remote-link";
import type {SettingsPageContext, SettingsPageWriteFailure} from "./contracts";
import type {SettingsPageDelivery, SettingsSectionEntry} from "./sections";
import type {SettingsWindowSource, WindowSetting} from "./window-source";

/** “其它”分区的 id：不是贡献，取一个分区声明写不出来的 id（只有一段），不会与贡献撞名。 */
export const OTHER_SECTION_ID = "other";

/** “设置文件”视图的 id（输出 23）：窗口自己的一项，同“其它”只有一段，分区贡献写不出来。 */
export const FILE_SECTION_ID = "file";

export interface SettingsWindowSize {
    readonly width: number;
    readonly height: number;
}

/** 拖动调整的下限：左栏加一列控件还放得下。 */
export const MIN_SETTINGS_WINDOW_SIZE: SettingsWindowSize = {width: 600, height: 400};
/** 缺省尺寸的上限：内容列封顶 760px，再宽只是两侧的留白变宽；左栏的十二项在这个高度里不用滚。 */
export const MAX_DEFAULT_SETTINGS_WINDOW_SIZE: SettingsWindowSize = {width: 1120, height: 804};
/** 缺省尺寸在页面四周各留的距离。 */
export const SETTINGS_WINDOW_PAGE_MARGIN = 48;

/**
 * 没调过大小的窗口的缺省尺寸（docs/specs/settings/settings-window.md 输出 16）：跟页面变大，四周各留
 * `SETTINGS_WINDOW_PAGE_MARGIN`，至多 `MAX_DEFAULT_SETTINGS_WINDOW_SIZE`，不小于下限。页面比下限还小时这里仍给下限，
 * 由浮动窗口按容器收窄显示。
 */
export function defaultSettingsWindowSize(page: SettingsWindowSize): SettingsWindowSize {
    const fit = (limit: number, available: number, minimum: number): number => Math.max(minimum, Math.min(limit, Math.floor(available) - 2 * SETTINGS_WINDOW_PAGE_MARGIN));
    return {
        width: fit(MAX_DEFAULT_SETTINGS_WINDOW_SIZE.width, page.width, MIN_SETTINGS_WINDOW_SIZE.width),
        height: fit(MAX_DEFAULT_SETTINGS_WINDOW_SIZE.height, page.height, MIN_SETTINGS_WINDOW_SIZE.height),
    };
}

/**
 * 用户调过的边（按客户端记住）：每条边各自可缺省，只有拖过、用方向键调过的那条边有值。拖右边只改宽度，高度仍是没调过，
 * 继续跟页面取缺省；两条边都缺省就是没调过大小。
 */
export type RememberedSettingsWindowSize = Partial<SettingsWindowSize>;

/** 窗口显示的尺寸：调过的边用记住的值，没调过的边按页面取缺省（`defaultSettingsWindowSize`）。 */
export function settingsWindowSize(remembered: RememberedSettingsWindowSize, page: SettingsWindowSize): SettingsWindowSize {
    const fallback = defaultSettingsWindowSize(page);
    return {width: remembered.width ?? fallback.width, height: remembered.height ?? fallback.height};
}

/** 窗口尺寸的记录（`nbook.settings` 的一条 user/local 记录，见 `window-size.ts`）。 */
export interface SettingsWindowSizeStore {
    /** 记住的边；没记过、读不到或记录坏了时两条边都缺省。 */
    readonly remembered: Readonly<Ref<RememberedSettingsWindowSize>>;
    /** 记下给出的边，合并进已记住的：没给的边保持原样（记过的仍记着，没记过的仍缺省）。 */
    remember(edges: RememberedSettingsWindowSize): void;
}

export interface SettingsWindowOptions {
    readonly source: SettingsWindowSource;
    /** `nbook.settings` 自己的配置服务：读任何已声明项。 */
    readonly settings: SettingsService;
    readonly bound: boolean;
    /** 绑定作品的书名；没有绑定为 null。 */
    readonly projectTitle: string | null;
    readonly locale: Readonly<Ref<DisplayLocale>>;
    /** 声明里的文字（分区标题、配置项标题与说明）经它解析；`TextRef` 查窗口的目录。 */
    readonly text: TextResolver;
    readonly size: SettingsWindowSizeStore;
    /** 工作台的通知（写入失败、结果未知）。 */
    readonly notify: (input: NotificationInput) => void;
    /** 作者能修的问题：配置项指向不存在的分区或小组、page 入口重试失败。 */
    readonly report: (message: string) => void;
}

/** 左栏的一项：固定的一页，或没写 `place` 的分区自己占的一页（`id` 是分区 id，`place` 为 null）。 */
export interface SettingsNavItem {
    readonly id: string;
    readonly title: string;
    readonly place: SettingsPlace | null;
    readonly icon: string;
    /** 看着一本书、而这一页没有哪一项能给单本书另设：左栏里写淡一档，仍可点开看。 */
    readonly shared: boolean;
}

/** 左栏里连在一起的一组；组与组之间空一截，没有组标题。 */
export interface SettingsNavGroup {
    readonly id: string;
    readonly items: ReadonlyArray<SettingsNavItem>;
}

export interface SettingsListGroup {
    /** 小组 id；分区最前、没有小标题的一组为 null，“插件设置”里是声明者插件 id。 */
    readonly id: string | null;
    readonly title: string | null;
    readonly settings: ReadonlyArray<WindowSetting>;
}

interface PartHeading {
    readonly id: string;
    /** 分区的标题；这一页只有它一个分区时为 null（标题区已经写着）。 */
    readonly title: string | null;
    /** 看着一本书、而这个分区只有所有作品共用的一份：照样画，操作不了。 */
    readonly shared: boolean;
}

export type SettingsListView = PartHeading & {
    readonly kind: "list";
    readonly groups: ReadonlyArray<SettingsListGroup>;
    /** 所有作品的范围里没列出的、只能给单本书设的项的标题（输出 12）。 */
    readonly excluded: ReadonlyArray<string>;
};

/** 一页里的一个分区。 */
export type SettingsPartView =
    | SettingsListView
    | (PartHeading & {readonly kind: "page"; readonly layout: "column" | "fill"})
    /** 设置文件视图（输出 23）：`layer` 是它编辑的那一层，`path` 是这一层的文件路径（层快照带时，用户层不带）。 */
    | (PartHeading & {readonly kind: "file"; readonly layer: SettingLayer; readonly path: string | null})
    /** 叠在一页里的整块分区：只画一行入口，点开进到它里面。 */
    | (PartHeading & {readonly kind: "entry"; readonly name: string; readonly description: string | null});

/** 右边显示的一页。 */
export interface SettingsPlaceView {
    /** 左栏里这一项的 id。 */
    readonly id: string;
    readonly title: string;
    /** 进到了这一页的某个整块分区里：它的 id 与标题；没有为 null。 */
    readonly inside: {readonly id: string; readonly title: string} | null;
    /**
     * 这一页在当前范围里没有能改的：`shared` 是看着一本书而整页共用（内容照画、操作不了），`project-only` 是看着所有作品而
     * 这一页只能给单本书设（没有内容）。
     */
    readonly notice: "shared" | "project-only" | null;
    /** 只有一个占满整块的分区（或进到了它里面）：没有外层滚动。 */
    readonly fill: boolean;
    readonly parts: ReadonlyArray<SettingsPartView>;
}

/** 搜索命中的一条（输出 21）：一项设置，或一整页。 */
export interface SettingsHit {
    /** 命中的配置键；命中的是分区或整页时为 null。 */
    readonly key: string | null;
    /** 落到哪个分区；固定的一页按名字命中时是页的 id。 */
    readonly target: string;
    readonly title: string;
    /** 标题下面那一行：在哪一页；靠选项命中时带上那个选项。 */
    readonly note: string;
    readonly place: SettingsPlace | null;
    readonly icon: string;
}

/** 会离开当前页面、因此先要确认放弃未保存改动的动作（输出 22）。 */
export type SettingsLeaveTarget =
    | {readonly kind: "section"; readonly id: string; readonly key?: string}
    /** `key`：换过去之后指出这一项。 */
    | {readonly kind: "layer"; readonly layer: SettingLayer; readonly key?: string}
    | {readonly kind: "close"}
    | {readonly kind: "open"; readonly section?: string; readonly layer?: SettingLayer; readonly focus?: string}
    | {readonly kind: "file"; readonly layer: SettingLayer; readonly position: LayerTextPosition | null};

/**
 * 要滚到眼前的一处：打开到某个分区、搜索命中时有；`token` 每次不同，同一处再来一次也算新的。`key` 是要指出来的那一行，
 * 只到分区时为 null。
 */
export interface SettingsSpotlight {
    readonly section: string;
    readonly key: string | null;
    readonly token: number;
}

/**
 * 当前标签那一层的说明（输出 13）；层正常时为 null。无效时 `reason`、`position` 来自层快照（configuration.md 输出 5），
 * 读不出文件这类没有语法位置的无效为 null：只写 `detail`、打开文件时不定位。
 */
export type SettingsLayerNotice =
    | {readonly kind: "invalid"; readonly path: string | null; readonly detail: string; readonly problem: LayerTextProblem | null; readonly position: LayerTextPosition | null}
    | {readonly kind: "unavailable"};

/** 等设置文件视图用一次的定位（输出 13）：`layer` 是要定位的那一层的文件。 */
export interface SettingsFileLocation {
    readonly layer: SettingLayer;
    readonly position: LayerTextPosition;
}

export type SettingsPageStatus = "waiting" | "loading" | "ready" | "load-failed" | "render-failed";

export interface SettingsPageView {
    readonly delivery: SettingsPageDelivery;
    readonly status: SettingsPageStatus;
    readonly component: Component | null;
    readonly error: string | null;
    /** 每次加载与每次渲染重试加一：页面组件以它作 key，换了就重建。 */
    readonly generation: number;
    /** 一次“重试”“重新加载”进行中。 */
    readonly busy: boolean;
    readonly context: SettingsPageContext;
}

export interface SettingsWindowOpenArgs {
    readonly section?: string;
    readonly layer?: SettingLayer;
    /** 要那一页定位到的东西，原样交给页面（输出 15）。 */
    readonly focus?: string;
}

export interface SettingsWindow {
    /** 绑定了作品（有“本作品”标签）；在入口这一代里不变。 */
    readonly bound: Readonly<Ref<boolean>>;
    readonly locale: Readonly<Ref<DisplayLocale>>;
    /** 声明里的文字（分区标题、配置项标题与说明）经它解析；`TextRef` 查窗口的目录。 */
    readonly text: TextResolver;
    /** 绑定作品的书名；没有绑定为 null。 */
    readonly projectTitle: Readonly<Ref<string | null>>;
    readonly open: Readonly<Ref<boolean>>;
    /** 已开着时再打开加一：窗口据此把焦点拉回自己。 */
    readonly focusRequest: Readonly<Ref<number>>;
    readonly layer: Readonly<Ref<SettingLayer>>;
    /** 左栏里的当前项；没有任何分区时为 null。 */
    readonly place: Readonly<Ref<string | null>>;
    /** 这一页里最近要的那个分区（没要过时是这一页的第一个）；没有任何分区时为 null。 */
    readonly section: Readonly<Ref<string | null>>;
    /** 要滚到眼前的一处；没有为 null。 */
    readonly spotlight: Readonly<Ref<SettingsSpotlight | null>>;
    /** 搜索词；不在搜索时为空串。 */
    readonly query: Readonly<Ref<string>>;
    /** 搜索词拆成的词（小写）：命中里据此标出字。 */
    readonly words: ComputedRef<ReadonlyArray<string>>;
    /** 搜索命中，按先后排好；不在搜索时为空。 */
    readonly hits: ComputedRef<ReadonlyArray<SettingsHit>>;
    /** 这一页在当前范围里改过、能一次还原的设置。 */
    readonly changed: ComputedRef<ReadonlyArray<WindowSetting>>;
    /** 当前显示的页面或设置文件视图有未保存的改动。 */
    readonly unsaved: ComputedRef<boolean>;
    /** 等用户确认放弃改动的离开；没有为 null。 */
    readonly leaving: Readonly<Ref<SettingsLeaveTarget | null>>;
    /** 用户调过的边（按客户端记住）；呈现方经 `settingsWindowSize` 按页面大小补上没调过的边。 */
    readonly rememberedSize: ComputedRef<RememberedSettingsWindowSize>;
    readonly nav: ComputedRef<ReadonlyArray<SettingsNavGroup>>;
    readonly current: ComputedRef<SettingsPlaceView | null>;
    readonly layerNotice: ComputedRef<SettingsLayerNotice | null>;
    /** 当前标签那一层能写：没有 `invalid`、`unavailable`（输出 13）；页面经 `context.writable` 拿到同一个值。 */
    readonly writable: ComputedRef<boolean>;
    /** 等设置文件视图用的定位；没有为 null。视图读完文件后经 `takeFileLocation` 取走。 */
    readonly fileLocation: Readonly<Ref<SettingsFileLocation | null>>;
    /** 给通用列表的 `SettingsRow` 用的配置服务：读同 `settings`，写走用户编辑路径（configuration.md 输出 19）。 */
    readonly editing: SettingsService;
    /** 选项提供者的选项源（对象本身不变）：通用列表交给每个字段，page 页面经 `context.options` 拿到同一份。 */
    options(): FormOptionSources;
    /** 命令 `nbook.settings.open`（输出 15）：参数不对时不打开、不改变窗口。 */
    openWindow(args: SettingsWindowOpenArgs): CommandResult<null>;
    /** 关窗口；页面有未保存的改动时先确认。 */
    close(): void;
    /** 齿轮：开着是 `close`，关着是打开。 */
    toggleWindow(): CommandResult<null>;
    /** 去左栏的一项或某个分区；分区叠在一页里时滚到它，占满整块的进到它里面。 */
    select(id: string): void;
    /** 从整块分区里回到它所在的一页。 */
    leaveInside(): void;
    /** 去搜索命中的那一处；搜索词留着。 */
    land(hit: SettingsHit): void;
    /** 把 `changed` 里的设置都还原（删掉这一层写的值）；没还原成的发一条通知。 */
    resetChanged(): Promise<void>;
    /**
     * 打开这一层的设置文件并把光标定位到 `position`（输出 13 的层警告）：与别的离开动作一样先过未保存确认，确认后切到
     * “设置文件”分区、位置留在 `fileLocation` 等视图用；取消则不切、不留。没有 `position` 时只打开。
     */
    openFile(layer: SettingLayer, position?: LayerTextPosition): void;
    /** 取走 `layer` 这一层等着的定位并清掉（只用一次）；没有或不是这一层的为 null，不清。 */
    takeFileLocation(layer: SettingLayer): LayerTextPosition | null;
    setLayer(layer: SettingLayer): void;
    /** 换到这本书，并指出眼前这一页里的这一项（“《书名》用 X”点下去）。 */
    showProject(key: string): void;
    /** 改搜索词（输出 21）；只换左栏列的东西，右边不动。 */
    search(query: string): void;
    /** 设置文件视图这一层的读写路；窗口没有绑定作品时项目层为 undefined。 */
    file(layer: SettingLayer): LayerFile | undefined;
    /** 设置文件视图报告有没有未保存的改动（输出 22、23）；它卸载时报 false。 */
    fileDirty(value: boolean): void;
    /** 放弃未保存的改动，执行等着的离开。 */
    confirmLeave(): void;
    /** 留在原处。 */
    cancelLeave(): void;
    /** 用户调整了大小：只记给出的边（取整、不小于下限），没给的边不变；给出的边都和记住的相同时不重复记。 */
    resize(edges: RememberedSettingsWindowSize): void;
    /** 通用控件改值：写当前标签那一层；结算之前控件显示这次的值，失败后回到层里的实际值并发通知（输出 14）。 */
    write(setting: WindowSetting, value: unknown): Promise<void>;
    /** 这一项在当前标签下正在写入的值；没有在写为 undefined。 */
    pending(key: string): {readonly value: unknown} | undefined;
    /** `SettingsRow` 自己的写入（恢复默认、移除本作品的设置）没有成功。 */
    rowFailed(setting: WindowSetting, failure: {readonly code: SettingsFailure; readonly detail: string}): void;
    page(sectionId: string): SettingsPageView;
    reloadPage(sectionId: string): void;
    retryPageEntry(sectionId: string): Promise<void>;
    pageRenderFailed(sectionId: string, generation: number, message: string): void;
    retryPageRender(sectionId: string): void;
    /** 落位后的目录，给别的插件读（输出 24，`settingsCatalogKey`）。 */
    catalogView(): SettingsCatalogView;
    /** 停止响应式计算并关闭窗口；入口这一代释放时调用。 */
    dispose(): void;
}

/** 左栏的一页与叠在里面的分区，自上而下。 */
interface CatalogPlace {
    readonly id: string;
    readonly place: SettingsPlace | null;
    readonly title: DisplayText;
    readonly icon: string;
    /** 左栏里连在一起的哪一组。 */
    readonly group: string;
    readonly sections: ReadonlyArray<CatalogSection>;
}

interface Catalog {
    readonly places: ReadonlyArray<CatalogPlace>;
    readonly byId: ReadonlyMap<string, CatalogPlace>;
    readonly sections: ReadonlyMap<string, {readonly place: CatalogPlace; readonly section: CatalogSection}>;
}

interface CatalogSection {
    readonly id: string;
    readonly title: DisplayText;
    readonly description: DisplayText | null;
    readonly icon: string;
    readonly category: SettingsSectionCategory;
    readonly order: number;
    readonly place: SettingsPlace | null;
    /** 页面自己画小标题：叠在一页里时窗口不再给它画分区标题。 */
    readonly ownHeadings: boolean;
    /** `file`：窗口自己的“设置文件”视图（输出 23）。 */
    readonly kind: "list" | "page" | "file";
    readonly layout: "column" | "fill";
    readonly layers: ReadonlyArray<SettingLayer>;
    readonly groups: ReadonlyArray<{readonly id: string | null; readonly title: DisplayText | null; readonly settings: ReadonlyArray<WindowSetting>}>;
    /** page 分区：声明的搜索词与指向它、由页面画的配置项（都只用于搜索）。 */
    readonly keywords: ReadonlyArray<DisplayText>;
    readonly pageSettings: ReadonlyArray<WindowSetting>;
    /** 声明了 `settingRows` 的页面给 `pageSettings` 每一项都画一行：只读目录照列表分区那样列出它们。 */
    readonly settingRows?: boolean;
}

interface PageInstance {
    status: SettingsPageStatus;
    component: Component | null;
    error: string | null;
    generation: number;
    busy: boolean;
}

const LAYERS: ReadonlyArray<SettingLayer> = ["user", "project"];

const byCodeUnit = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);
const settingOrder = (left: WindowSetting, right: WindowSetting): number => (left.definition.declaration.order ?? 0) - (right.definition.declaration.order ?? 0) || byCodeUnit(left.definition.key, right.definition.key);

const sectionOrder = (left: CatalogSection, right: CatalogSection): number => left.order - right.order || byCodeUnit(left.id, right.id);

/**
 * 分区收进左栏的页（输出 1）：写了 `place` 的叠进那一页，“插件设置”与“设置文件”排在“高级”的最后；没写的自己占一页，按
 * `category` 分组，排在固定的几组之后。没有分区的页不列。
 */
function arrange(sections: ReadonlyArray<CatalogSection>, own: ReadonlyArray<CatalogSection>): Catalog {
    const fixed = SETTINGS_PLACE_GROUPS.flatMap((group, index) => group.map((place): CatalogPlace => ({
        id: place,
        place,
        title: settingsText(`places.${place}`),
        icon: PLACE_ICONS[place],
        group: String(index),
        sections: [...sections.filter((section) => section.place === place).sort(sectionOrder), ...(place === "advanced" ? own : [])],
    })));
    const alone = SETTINGS_SECTION_CATEGORIES.flatMap((category) => sections
        .filter((section) => section.place === null && section.category === category)
        .sort(sectionOrder)
        .map((section): CatalogPlace => ({id: section.id, place: null, title: section.title, icon: section.icon, group: category, sections: [section]})));
    // “关于”页固定排在左栏最底部（包括各自占一页的插件分区之后）；没有贡献该分区时不列。
    const populated = fixed.filter((place) => place.sections.length > 0);
    const places = [
        ...populated.filter((place) => place.place !== "about"),
        ...alone,
        ...populated.filter((place) => place.place === "about"),
    ];
    return {
        places,
        byId: new Map(places.map((place) => [place.id, place])),
        sections: new Map(places.flatMap((place) => place.sections.map((section) => [section.id, {place, section}]))),
    };
}

/** 固定几页的图标类名：窄窗口的横排与没有彩色图标的地方用；左栏里画的是 `SettingsPlaceTile`。 */
const PLACE_ICONS: Readonly<Record<SettingsPlace, string>> = {
    appearance: "i-lucide-contrast",
    writing: "i-lucide-pen-line",
    palette: "i-lucide-palette",
    works: "i-lucide-library",
    models: "i-lucide-boxes",
    bots: "i-lucide-bot",
    skills: "i-lucide-sparkles",
    external: "i-lucide-square-terminal",
    network: "i-lucide-globe",
    privacy: "i-lucide-chart-column",
    plugins: "i-lucide-puzzle",
    advanced: "i-lucide-settings",
    about: "i-lucide-info",
};

/** 占满整块、自己滚动：叠不进内容列。 */
const fills = (section: CatalogSection): boolean => section.kind === "file" || (section.kind === "page" && section.layout === "fill");

/**
 * 左栏与配置项的落位（输出 1、2）：分区收进左栏的页（`arrange`）；配置项按 `section`、`group` 落位，落不进去的进“其它”。
 * 声明了 `host` 而窗口不在那种宿主里的分区先收进“隐藏”：它和指向它的配置项都不列，也就不进搜索（搜索只看落位后的分区）。
 */
function buildCatalog(source: SettingsWindowSource, report: (message: string) => void): Catalog {
    const desktop = source.environment?.desktop === true;
    const hidden = new Set(source.sections().filter((entry) => entry.declaration.host === "desktop" && !desktop).map((entry) => entry.id));
    const declared = new Map(source.sections().filter((entry) => !hidden.has(entry.id)).map((entry) => [entry.id, entry]));
    const listed = new Map<string, Map<string | null, WindowSetting[]>>();
    const other = new Map<string, WindowSetting[]>();
    const paged = new Map<string, WindowSetting[]>();
    const place = (map: Map<string | null, WindowSetting[]>, group: string | null, setting: WindowSetting): void => {
        map.set(group, [...(map.get(group) ?? []), setting]);
    };
    for (const setting of source.settings()) {
        const {key, declaration} = setting.definition;
        if (declaration.section !== undefined && hidden.has(declaration.section)) continue;
        const section = declaration.section === undefined ? undefined : declared.get(declaration.section);
        if (section === undefined) {
            if (declaration.section !== undefined) report(`Setting ${key} points to section ${declaration.section}, which does not exist; it goes under "Other"`);
            other.set(setting.plugin, [...(other.get(setting.plugin) ?? []), setting]);
            continue;
        }
        // 指向 page 分区的项由页面负责，不在列表里画；搜索时它们命中就列出这个页面。
        if (section.kind === "page") {
            paged.set(section.id, [...(paged.get(section.id) ?? []), setting]);
            continue;
        }
        const groups = listed.get(declaration.section!) ?? new Map<string | null, WindowSetting[]>();
        listed.set(declaration.section!, groups);
        const known = declaration.group !== undefined && (section.declaration.groups ?? []).some((group) => group.id === declaration.group);
        if (declaration.group !== undefined && !known) report(`Setting ${key} points to group ${declaration.group}, which section ${declaration.section!} does not declare; it goes first in the section`);
        place(groups, known ? declaration.group! : null, setting);
    }

    const fromEntry = (entry: SettingsSectionEntry): CatalogSection => {
        const {id, declaration} = entry;
        const heading = {
            id,
            title: declaration.title,
            description: declaration.description ?? null,
            icon: declaration.icon,
            category: declaration.category,
            order: declaration.order ?? 0,
            place: declaration.place ?? null,
        };
        if (entry.kind === "page") return {...heading, kind: "page", ownHeadings: entry.declaration.ownHeadings === true, layout: entry.declaration.layout ?? "column", layers: entry.declaration.layers ?? LAYERS, groups: [], keywords: entry.declaration.keywords ?? [], pageSettings: [...(paged.get(id) ?? [])].sort(settingOrder), settingRows: entry.declaration.settingRows === true};
        const groups = listed.get(id) ?? new Map<string | null, WindowSetting[]>();
        return {
            ...heading,
            kind: "list",
            ownHeadings: false,
            layout: "column",
            layers: LAYERS,
            groups: [
                {id: null, title: null, settings: [...(groups.get(null) ?? [])].sort(settingOrder)},
                ...(entry.declaration.groups ?? []).map((group) => ({id: group.id, title: group.title, settings: [...(groups.get(group.id) ?? [])].sort(settingOrder)})),
            ],
            keywords: entry.declaration.keywords ?? [],
            pageSettings: [],
        };
    };
    const sections = [...declared.values()].map(fromEntry);
    const file: CatalogSection = {
        place: "advanced",
        ownHeadings: false,
        id: FILE_SECTION_ID,
        title: settingsText("model.fileTitle"),
        description: settingsText("model.fileDescription"),
        icon: "i-lucide-file-json",
        category: "plugins",
        order: 0,
        kind: "file",
        layout: "column",
        layers: LAYERS,
        groups: [],
        keywords: [settingsText("model.fileKeyword")],
        pageSettings: [],
    };
    if (other.size === 0) return arrange(sections, [file]);
    return arrange(sections, [{
        place: "advanced",
        ownHeadings: false,
        id: OTHER_SECTION_ID,
        title: settingsText("model.otherTitle"),
        description: settingsText("model.otherDescription"),
        icon: "i-lucide-ellipsis",
        category: "plugins",
        order: 0,
        kind: "list",
        layout: "column",
        layers: LAYERS,
        groups: [...other].sort(([left], [right]) => byCodeUnit(left, right)).map(([plugin, settings]) => ({id: plugin, title: plugin, settings: [...settings].sort(settingOrder)})),
        keywords: [],
        pageSettings: [],
    }, file]);
}

/** 一项配置在搜索里比对的文字：标题、说明、键与固定选项名，两种语言都在（输出 21）。 */
function settingText(setting: WindowSetting, resolver: TextResolver): string {
    const {key, declaration} = setting.definition;
    const texts: Array<DisplayText | undefined> = [declaration.title, declaration.description];
    const choices = declaration.choices;
    if (Array.isArray(choices)) texts.push(...choices.map((choice) => choice.title));
    return [key, ...texts.flatMap((text) => (text === undefined ? [] : resolver.variants(text)))].join("\n").toLocaleLowerCase();
}

/** 一项配置里靠选项名命中的那个选项，按当前语言写；标题自己就命中、或没有选项命中时为 null。 */
function choiceHit(setting: WindowSetting, words: ReadonlyArray<string>, resolver: TextResolver): string | null {
    const {declaration} = setting.definition;
    if (matches(localizedText([declaration.title], resolver), words) || !Array.isArray(declaration.choices)) return null;
    const choice = declaration.choices.find((candidate) => candidate.title !== undefined && matches(localizedText([candidate.title], resolver), words));
    return choice?.title === undefined ? null : resolver.t(choice.title);
}

/**
 * “全部还原”管得着的设置：一项一个值的。值是对象或列表的（服务商、规则、角色）是用户攒下的内容，不是调过的偏好，不能跟着
 * 一键删掉。
 */
export function resettable(setting: WindowSetting): boolean {
    const {declaration} = setting.definition;
    const type = "type" in declaration.schema ? declaration.schema.type : undefined;
    return !isReadOnlySetting(declaration) && type !== "object" && type !== "array";
}

function localizedText(texts: ReadonlyArray<DisplayText | null>, resolver: TextResolver): string {
    return texts.flatMap((text) => (text === null ? [] : resolver.variants(text))).join("\n").toLocaleLowerCase();
}

/** 按空白分词、不分大小写，每个词都要出现。 */
function matches(haystack: string, words: ReadonlyArray<string>): boolean {
    return words.every((word) => haystack.includes(word));
}

export function createSettingsWindow(options: SettingsWindowOptions): SettingsWindow {
    const {source} = options;
    const scope = effectScope(true);
    let built: Catalog | null = null;
    const catalog = (): Catalog => (built ??= buildCatalog(source, options.report));
    const text = (key: SettingsTextKey, params?: TextParams): string => options.text.t(settingsText(key, params));

    const open = ref(false);
    const focusRequest = ref(0);
    const layer = ref<SettingLayer>("user");
    /**
     * 去哪里：左栏的哪一页、进没进到它的某个整块分区里（`inside`）、最近要的是哪个分区。换一次就是一个新对象；没选过时是左栏
     * 的第一页（刷新后回到第一页）。
     */
    interface Location {
        readonly place: CatalogPlace;
        readonly inside: CatalogSection | null;
        readonly section: CatalogSection;
    }
    const enter = (place: CatalogPlace): Location => ({place, inside: null, section: place.sections[0]!});
    /** 左栏的页或分区的 id 换成去处；没有这个 id 为 null。 */
    const locate = (id: string): Location | null => {
        const place = catalog().byId.get(id);
        if (place !== undefined) return enter(place);
        const found = catalog().sections.get(id);
        if (found === undefined) return null;
        return {place: found.place, inside: found.place.sections.length > 1 && fills(found.section) ? found.section : null, section: found.section};
    };
    const chosen = shallowRef<Location | null>(null);
    const location = computed<Location | null>(() => {
        if (chosen.value !== null) return chosen.value;
        const first = catalog().places[0];
        return first === undefined ? null : enter(first);
    });
    const place = computed(() => location.value?.place.id ?? null);
    const section = computed(() => location.value?.section.id ?? null);
    const spotlight = shallowRef<SettingsSpotlight | null>(null);
    let spotlightToken = 0;
    const query = ref("");
    /** 搜索词拆成的词：空时不在搜索。 */
    const words = computed(() => query.value.toLocaleLowerCase().split(/\s+/u).filter((word) => word !== ""));

    const settingsOf = (entry: CatalogSection): ReadonlyArray<WindowSetting> => entry.groups.flatMap((group) => group.settings);
    const allows = (setting: WindowSetting, tab: SettingLayer): boolean => setting.definition.declaration.layers.includes(tab);
    /** 这个分区在这个范围里有没有自己的一份（输出 8）；还没有设置项的分区照样列，内容写着没有。 */
    const has = (entry: CatalogSection, tab: SettingLayer): boolean => {
        if (entry.kind === "page") return entry.layers.includes(tab);
        return entry.kind === "file" || settingsOf(entry).length === 0 || settingsOf(entry).some((setting) => allows(setting, tab));
    };
    /** 看着一本书、而这一页哪个分区都没有给单本书的那一份。 */
    const sharedPlace = (entry: CatalogPlace, tab: SettingLayer): boolean => tab === "project" && !entry.sections.some((item) => has(item, tab));

    /**
     * 这一页（或进到的那个分区）此刻露着的分区。看着一本书时，只有共用那一份的也留着，照样看得到所有作品的值；看着所有作品
     * 时，只能给单本书设的没有值可看，不列。
     */
    const visible = computed<ReadonlyArray<CatalogSection>>(() => {
        const at = location.value;
        if (at === null) return [];
        const candidates = at.inside === null ? at.place.sections : [at.inside];
        return layer.value === "project" ? candidates : candidates.filter((entry) => has(entry, "user"));
    });

    const partView = (entry: CatalogSection, tab: SettingLayer, alone: boolean, placeTitle: string): SettingsPartView => {
        const name = options.text.t(entry.title);
        // 与页同名的分区不再写一遍自己的名字。
        const heading = {id: entry.id, title: alone || entry.ownHeadings || name === placeTitle ? null : name, shared: tab === "project" && !has(entry, tab)};
        if (!alone && fills(entry)) return {...heading, title: null, kind: "entry", name, description: entry.description === null ? null : options.text.t(entry.description)};
        if (entry.kind === "page") return {...heading, kind: "page", layout: entry.layout};
        if (entry.kind === "file") {
            const state = source.layer(tab);
            return {...heading, kind: "file", layer: tab, path: state.status === "ok" || state.status === "invalid" ? state.path : null};
        }
        // 看着一本书时，共用的项照样列出来（行自己画成拨不动的样子）；看着所有作品时，只能给单本书设的项没有值可显示。
        const listed = (setting: WindowSetting): boolean => tab === "project" || allows(setting, "user");
        return {
            ...heading,
            kind: "list",
            groups: entry.groups
                .map((group) => ({id: group.id, title: group.title === null ? null : options.text.t(group.title), settings: group.settings.filter(listed)}))
                .filter((group) => group.settings.length > 0),
            excluded: settingsOf(entry).filter((setting) => !listed(setting)).map((setting) => options.text.t(setting.definition.declaration.title)),
        };
    };

    // ── 写入 ───────────────────────────────────────────────────────────────

    let writeToken = 0;
    const writes = shallowReactive(new Map<string, {readonly token: number; readonly value: unknown}>());
    const pendingKey = (tab: SettingLayer, key: string): string => `${tab}\n${key}`;

    // 通知交文字引用，视口显示时才翻（docs/specs/workbench/notifications.md 输出 9），切换语言后已显示的通知随之换文字；代入的
    // 设置项标题与失败原因只能是字符串，是发通知时按当前语言翻好的片段。
    const notifyNotSaved = (title: string, reason: string, uncertain: boolean, detail: string | undefined): void => {
        options.notify({tone: "warning", title: settingsText(uncertain ? "model.unknownTitle" : "model.notSavedTitle"), message: settingsText("model.notSaved", {title, reason}), ...(detail === undefined ? {} : {detail})});
    };
    const notifyFailure = (setting: WindowSetting, code: SettingsFailure, detail: string): void => {
        notifyNotSaved(options.text.t(setting.definition.declaration.title), settingsFailureText(code, options.text), code === "unknown-outcome", detail);
    };

    const editing: SettingsService = {
        get: (setting) => options.settings.get(setting),
        inspect: (setting) => options.settings.inspect(setting),
        declaration: (setting) => options.settings.declaration(setting),
        onDidChange: (listener) => options.settings.onDidChange(listener),
        // `SettingsRow` 总给出层；没给时写当前标签那一层，与通用控件一致。
        update: <T>(setting: SettingDefinition<T>, value: T | undefined, update: SettingUpdateOptions = {}): Promise<SettingWriteResult> => {
            const target = update.layer === undefined || update.layer === "auto" ? layer.value : update.layer;
            return value === undefined ? source.unset(setting.key, target) : source.edit(setting.key, target, value);
        },
        // 用户编辑只有逐项写；几项一起写是声明者的事，设置页用自己插件的配置服务。这里照转，按调用方核对会得 `denied`。
        updateAll: (changes, update) => options.settings.updateAll(changes, update),
    };

    // ── page 分区 ──────────────────────────────────────────────────────────

    /**
     * 实例表本身不是响应式的：界面渲染时第一次问到某个分区会建实例，在渲染里改响应式的表会让读它的组件再渲染一遍。
     * 每个实例是浅层响应式，界面读它的字段。
     */
    const pages = new Map<string, PageInstance>();
    /**
     * 每个分区当前这次显示的上下文（见模块头）：显示期间切换标签时页面拿到的是同一个对象，`layer` 跟着变（输出 6）；这次
     * 显示结束时从表里删掉，下次显示另建一个。
     */
    const visits = new Map<string, {readonly token: number; readonly context: SettingsPageContext}>();
    let visitToken = 0;
    /**
     * 显示结束时加一：`page()` 读它，界面里缓存 `page()` 结果的计算值因此重算、拿到新的上下文。表本身不是响应式的（见上面
     * 实例表的说明），不读它的话关窗再开、分区与实例都没变，计算值会一直交出作废的上下文。
     */
    const visitVersion = shallowRef(0);
    /** 报了未保存改动的那几次显示。 */
    const dirtyVisits = shallowReactive(new Set<number>());
    const projectTitle = readonly(ref(options.projectTitle));
    const readonlyLayer = readonly(layer);
    /** 当前标签那一层的说明（输出 13）；层正常时为 null。 */
    const layerNotice = computed<SettingsLayerNotice | null>(() => {
        const state = source.layer(layer.value);
        if (state.status === "invalid") return {kind: "invalid", path: state.path, detail: state.detail, problem: state.problem ?? null, position: state.position ?? null};
        if (state.status === "unavailable" || state.status === "pending") return {kind: "unavailable"};
        return null;
    });
    const writable = computed(() => layerNotice.value === null);

    const contextOf = (id: string): SettingsPageContext => {
        let visit = visits.get(id);
        if (visit === undefined) {
            const token = (visitToken += 1);
            const dirty = (value: boolean): void => {
                // 这次显示已经结束（旧页面晚到的调用）：不算数。
                if (visits.get(id)?.token !== token) return;
                if (value) dirtyVisits.add(token);
                else dirtyVisits.delete(token);
            };
            // 只有一层的页面总是拿到自己那一层：看着一本书时它显示的是所有作品共用的那份（不能写，只读展示）。
            const declared = catalog().sections.get(id)?.section.layers ?? LAYERS;
            const pageLayer = computed<SettingLayer>(() => (declared.includes(layer.value) ? layer.value : declared[0]!));
            const pageWritable = computed(() => writable.value && declared.includes(layer.value));
            const reportWriteFailure = (subject: string, failure: SettingsPageWriteFailure): void => notifyNotSaved(subject, failure.reason, failure.uncertain === true, failure.detail);
            const focus = computed(() => (pendingFocus.value?.section === id ? pendingFocus.value.focus : null));
            const takeFocus = (): string | null => {
                const pending = pendingFocus.value;
                if (pending?.section !== id) return null;
                pendingFocus.value = null;
                return pending.focus;
            };
            const leave = (): void => {
                if (open.value && visits.get(id)?.token === token) requestLeave({kind: "close"});
            };
            visit = {token, context: markRaw({id, layer: pageLayer, projectTitle: projectTitle as Readonly<Ref<string | null>>, writable: pageWritable, options: source.options(), dirty, reportWriteFailure, focus, takeFocus, leave})};
            visits.set(id, visit);
        }
        return visit.context;
    };

    const endVisit = (id: string): void => {
        const visit = visits.get(id);
        if (visit === undefined) return;
        visits.delete(id);
        dirtyVisits.delete(visit.token);
        visitVersion.value += 1;
    };

    const instanceOf = (id: string): PageInstance => {
        let instance = pages.get(id);
        if (instance === undefined) {
            instance = shallowReactive<PageInstance>({status: "waiting", component: null, error: null, generation: 0, busy: false});
            pages.set(id, instance);
        }
        return instance;
    };

    const load = async (id: string): Promise<void> => {
        const instance = instanceOf(id);
        // 新的一次加载是新的一次显示：加载中就给出去的上下文（渲染占位时取的）随之作废。
        endVisit(id);
        const generation = (instance.generation += 1);
        Object.assign(instance, {status: "loading", component: null, error: null});
        const result = await source.load(id);
        // 等待期间交付被撤回、窗口关闭（两者都让实例回到 waiting）或又发起了新加载：这次结果作废。
        if (instance.generation !== generation || instance.status !== "loading") return;
        if (result.status === "stale") instance.status = "waiting";
        else if (result.status === "failed") Object.assign(instance, {status: "load-failed", error: describeDiagnosticError(result.error)});
        else Object.assign(instance, {status: "ready", component: markRaw(result.component)});
    };

    scope.run(() => {
        // 此刻露着的 page 分区。先看开着与否：关着时不读当前这一页，落位不必提前算。
        const shown = computed<ReadonlySet<string>>(() => new Set(open.value ? visible.value.filter((entry) => entry.kind === "page" && (visible.value.length === 1 || !fills(entry))).map((entry) => entry.id) : []));
        for (const entry of source.sections()) {
            if (entry.kind !== "page") continue;
            const {id} = entry;
            // 交付撤回：卸掉组件、丢弃已加载的定义（输出 4 的状态表）。同步执行，见模块头。
            watch(() => source.delivery(id).kind === "available", (available) => {
                const instance = pages.get(id);
                if (available || instance === undefined || instance.status === "waiting") return;
                instance.generation += 1;
                Object.assign(instance, {status: "waiting", component: null, error: null});
            });
            // 按需激活（输出 4）：每次露出来都请注册表看一次；露着的时候交付状态变了（例如入口从受阻恢复成未激活）也再看一次。
            // 注册表只在入口未激活时触发。
            watch(() => (shown.value.has(id) ? source.delivery(id).kind : null), (kind) => {
                if (kind !== null) source.activate(id);
            }, {immediate: true});
            // 一次显示的起止（见模块头）：页面挂着时是它的代际，不挂时为 null；变了就结束上一次显示。同步执行：卸载与新页面的
            // 挂载之间，旧上下文已经作废。
            watch(() => (shown.value.has(id) && instanceOf(id).status === "ready" ? instanceOf(id).generation : null), (next, previous) => {
                if (previous !== null && previous !== undefined) endVisit(id);
            });
            // 第一次露出来时加载（输出 5）：句柄已发布才有得加载。
            watch(() => shown.value.has(id) && source.delivery(id).kind === "available", (loadable) => {
                if (loadable && instanceOf(id).status === "waiting") void load(id);
            }, {immediate: true});
        }
    });

    // ── 窗口 ───────────────────────────────────────────────────────────────

    const rememberedSize = computed(() => options.size.remembered.value);
    const nav = computed(() => {
        const groups = new Map<string, SettingsNavItem[]>();
        for (const entry of catalog().places) {
            const items = groups.get(entry.group) ?? [];
            groups.set(entry.group, items);
            items.push({id: entry.id, place: entry.place, title: options.text.t(entry.title), icon: entry.icon, shared: sharedPlace(entry, layer.value)});
        }
        return [...groups].map(([id, items]): SettingsNavGroup => ({id, items}));
    });
    /**
     * 搜索命中（输出 21）：固定的一页按名字，分区按标题、说明与声明的搜索词，设置按标题、说明、键与选项名。先是名字对上的整页，
     * 再是标题里有这几个字的，最后是靠别的对上的；同一档按左栏从上到下。
     */
    const hits = computed<ReadonlyArray<SettingsHit>>(() => {
        const asked = words.value;
        if (asked.length === 0) return [];
        const found: Array<{readonly hit: SettingsHit; readonly rank: number}> = [];
        const named = (title: DisplayText): boolean => matches(localizedText([title], options.text), asked);
        for (const entry of catalog().places) {
            const placeTitle = options.text.t(entry.title);
            const tile = {place: entry.place, icon: entry.icon};
            if (entry.place !== null && named(entry.title)) found.push({rank: 0, hit: {...tile, key: null, target: entry.id, title: placeTitle, note: text("window.wholePage")}});
            for (const part of entry.sections) {
                if (layer.value === "user" && !has(part, "user")) continue;
                const partTitle = options.text.t(part.title);
                // 分区与它所在的页同名（一页只有它一个）：名字对上时上面已经列过，靠说明与搜索词对上时在这里列成整页。
                const whole = entry.place === null || partTitle === placeTitle;
                if (!(entry.place !== null && whole && named(entry.title)) && matches(localizedText([part.title, part.description, ...part.keywords], options.text), asked)) {
                    found.push({rank: named(part.title) ? 1 : 2, hit: {...tile, key: null, target: part.id, title: partTitle, note: whole ? text("window.wholePage") : placeTitle}});
                }
                for (const setting of [...settingsOf(part), ...part.pageSettings]) {
                    if (layer.value === "user" && !allows(setting, "user")) continue;
                    if (!matches(settingText(setting, options.text), asked)) continue;
                    const choice = choiceHit(setting, asked, options.text);
                    found.push({
                        rank: named(setting.definition.declaration.title) ? 1 : 2,
                        hit: {...tile, key: setting.definition.key, target: part.id, title: options.text.t(setting.definition.declaration.title), note: choice === null ? placeTitle : text("window.hitChoice", {place: placeTitle, choice})},
                    });
                }
            }
        }
        return found.sort((left, right) => left.rank - right.rank).map((entry) => entry.hit);
    });
    const current = computed<SettingsPlaceView | null>(() => {
        const at = location.value;
        if (at === null) return null;
        const alone = at.inside !== null || at.place.sections.length === 1;
        const parts = visible.value.map((entry) => partView(entry, layer.value, alone, options.text.t(at.place.title)));
        return {
            id: at.place.id,
            title: options.text.t(at.place.title),
            inside: at.inside === null ? null : {id: at.inside.id, title: options.text.t(at.inside.title)},
            notice: parts.length === 0 ? "project-only" : parts.every((part) => part.shared) ? "shared" : null,
            fill: alone && visible.value.some(fills),
            parts,
        };
    });
    const changed = computed<ReadonlyArray<WindowSetting>>(() => {
        const tab = layer.value;
        return visible.value
            .filter((entry) => location.value?.inside !== null || !fills(entry) || visible.value.length === 1)
            .flatMap((entry) => [...settingsOf(entry), ...entry.pageSettings])
            .filter((setting) => allows(setting, tab) && resettable(setting) && isModified(options.settings.inspect(setting.definition), tab));
    });
    const fileUnsaved = ref(false);
    const unsaved = computed(() => dirtyVisits.size > 0 || fileUnsaved.value);
    const leaving = ref<SettingsLeaveTarget | null>(null);
    /** 确认通过的“打开设置文件并定位”留给设置文件视图的位置：视图读完文件取走一次；之后的任何别的动作都作废它。 */
    const fileLocation = ref<SettingsFileLocation | null>(null);
    /** 打开时给的 `focus`，等那一页取走（输出 15）；作废规则同 `fileLocation`。 */
    const pendingFocus = shallowRef<{readonly section: string; readonly focus: string} | null>(null);

    const performClose = (): void => {
        open.value = false;
        // 关窗口结束所有的显示，包括还在加载、从没挂上的页面的上下文。
        for (const id of [...visits.keys()]) endVisit(id);
        // 搜索词不记（输出 21）。
        query.value = "";
        // 进行中的加载作废（输出 5）：结果回来时不挂组件、不记为失败；实例回到 waiting，重开时按当前句柄重新加载。
        for (const instance of pages.values()) {
            if (instance.status !== "loading") continue;
            instance.generation += 1;
            instance.status = "waiting";
        }
    };

    const perform = (target: SettingsLeaveTarget): void => {
        // 没取走的定位只属于紧接着的那一次打开：去别处、关窗口之后不再有效。
        fileLocation.value = null;
        pendingFocus.value = null;
        spotlight.value = null;
        const go = (id: string, key: string | null): void => {
            const next = locate(id);
            if (next === null) return;
            chosen.value = next;
            // 去左栏的一页时从顶上看起；去某个分区、某一项时滚到它。
            if (key !== null || (!catalog().byId.has(id) && next.inside === null)) spotlight.value = {section: next.section.id, key, token: (spotlightToken += 1)};
        };
        switch (target.kind) {
            case "section":
                go(target.id, target.key ?? null);
                return;
            case "layer":
                layer.value = target.layer;
                if (target.key !== undefined) {
                    const {key} = target;
                    const found = visible.value.find((entry) => [...settingsOf(entry), ...entry.pageSettings].some((setting) => setting.definition.key === key));
                    if (found !== undefined) spotlight.value = {section: found.id, key, token: (spotlightToken += 1)};
                }
                return;
            case "close":
                performClose();
                return;
            case "open":
                if (target.layer !== undefined) layer.value = target.layer;
                if (target.section !== undefined) {
                    query.value = "";
                    go(target.section, null);
                }
                if (target.focus !== undefined && section.value !== null) pendingFocus.value = {section: section.value, focus: target.focus};
                return;
            case "file":
                query.value = "";
                layer.value = target.layer;
                go(FILE_SECTION_ID, null);
                if (target.position !== null) fileLocation.value = {layer: target.layer, position: target.position};
                return;
        }
    };

    /** 会离开当前页面的动作：页面报了未保存时先等确认；确认框开着时又来一个，等着的换成后来的（输出 22）。 */
    const requestLeave = (target: SettingsLeaveTarget): void => {
        if (unsaved.value) leaving.value = target;
        else perform(target);
    };

    /** 去这一处只是在右边滚动，挂着的页面都还在：不用过确认。 */
    const stays = (id: string): boolean => {
        const next = locate(id);
        const at = location.value;
        return next !== null && at !== null && next.place === at.place && next.inside === at.inside;
    };

    const openWindow = (args: SettingsWindowOpenArgs): CommandResult<null> => {
        if (args.section !== undefined && locate(args.section) === null) return {ok: false, code: "invalid-args", reason: text("model.unknownSection", {section: args.section})};
        if (args.layer === "project" && !options.bound) return {ok: false, code: "unavailable", reason: text("model.noProject")};
        const target: SettingsLeaveTarget = {kind: "open", ...(args.section === undefined ? {} : {section: args.section}), ...(args.layer === undefined ? {} : {layer: args.layer}), ...(args.focus === undefined ? {} : {focus: args.focus})};
        if (open.value) {
            if ((args.section === undefined || stays(args.section)) && (args.layer === undefined || args.layer === layer.value)) perform(target);
            else requestLeave(target);
            focusRequest.value += 1;
        } else {
            perform(target);
            open.value = true;
        }
        return {ok: true, value: null};
    };

    return {
        bound: readonly(ref(options.bound)),
        locale: options.locale,
        text: options.text,
        projectTitle,
        open: readonly(open),
        focusRequest: readonly(focusRequest),
        layer: readonlyLayer,
        place,
        section,
        spotlight,
        query: readonly(query),
        words,
        hits,
        changed,
        unsaved,
        leaving: readonly(leaving) as Readonly<Ref<SettingsLeaveTarget | null>>,
        rememberedSize,
        nav,
        current,
        layerNotice,
        writable,
        fileLocation: readonly(fileLocation) as Readonly<Ref<SettingsFileLocation | null>>,
        editing,
        options: () => source.options(),
        openWindow,
        close: () => requestLeave({kind: "close"}),
        toggleWindow: () => {
            if (!open.value) return openWindow({});
            requestLeave({kind: "close"});
            return {ok: true, value: null};
        },
        select: (id) => {
            const next = locate(id);
            if (next === null) return;
            const target: SettingsLeaveTarget = {kind: "section", id};
            // 点的就是眼前这一页：不动，也不回到顶上。
            if (!stays(id)) requestLeave(target);
            else if (!catalog().byId.has(id)) perform(target);
        },
        leaveInside: () => {
            const at = location.value;
            if (at !== null && at.inside !== null) requestLeave({kind: "section", id: at.place.id});
        },
        land: (hit) => {
            const target: SettingsLeaveTarget = {kind: "section", id: hit.target, ...(hit.key === null ? {} : {key: hit.key})};
            if (stays(hit.target)) perform(target);
            else requestLeave(target);
        },
        resetChanged: async () => {
            const tab = layer.value;
            const results = await Promise.all(changed.value.map(async (setting) => ({setting, result: await source.unset(setting.definition.key, tab)})));
            const failed = results.flatMap(({setting, result}) => (result.ok ? [] : [{setting, result}]));
            const first = failed[0];
            if (first === undefined) return;
            // 几项一起没成多半是同一个原因（文件写不了）：合成一条，原因写第一项的。
            const titles = failed.map(({setting}) => options.text.t(setting.definition.declaration.title)).join(text("window.listSeparator"));
            notifyNotSaved(titles, settingsFailureText(first.result.code, options.text), failed.some(({result}) => result.code === "unknown-outcome"), first.result.detail);
        },
        openFile: (target, position) => {
            if (target === "project" && !options.bound) return;
            requestLeave({kind: "file", layer: target, position: position ?? null});
        },
        takeFileLocation: (target) => {
            const pending = fileLocation.value;
            if (pending === null || pending.layer !== target) return null;
            fileLocation.value = null;
            return pending.position;
        },
        setLayer: (tab) => {
            if ((tab === "user" || options.bound) && tab !== layer.value) requestLeave({kind: "layer", layer: tab});
        },
        showProject: (key) => {
            if (options.bound) requestLeave({kind: "layer", layer: "project", key});
        },
        search: (next) => {
            query.value = next;
        },
        confirmLeave: () => {
            const target = leaving.value;
            if (target === null) return;
            leaving.value = null;
            // 放弃改动：结束这次显示。切换标签时页面本来不重建，这里换一个代际让它重建，草稿随之丢掉。设置文件视图换了
            // 标签或卸载时自己丢掉草稿。
            fileUnsaved.value = false;
            for (const [id, visit] of [...visits]) {
                if (!dirtyVisits.has(visit.token)) continue;
                const instance = pages.get(id);
                if (instance?.status === "ready") instance.generation += 1;
                endVisit(id);
            }
            perform(target);
        },
        cancelLeave: () => {
            leaving.value = null;
        },
        file: (tab) => source.file(tab),
        fileDirty: (value) => {
            fileUnsaved.value = value;
        },
        resize: (next) => {
            const edges: {width?: number; height?: number} = {};
            if (next.width !== undefined) edges.width = Math.max(MIN_SETTINGS_WINDOW_SIZE.width, Math.round(next.width));
            if (next.height !== undefined) edges.height = Math.max(MIN_SETTINGS_WINDOW_SIZE.height, Math.round(next.height));
            const remembered = rememberedSize.value;
            if ((edges.width ?? remembered.width) === remembered.width && (edges.height ?? remembered.height) === remembered.height) return;
            options.size.remember(edges);
        },
        write: async (setting, value) => {
            const tab = layer.value;
            const key = pendingKey(tab, setting.definition.key);
            const token = (writeToken += 1);
            writes.set(key, {token, value});
            try {
                const result = await source.edit(setting.definition.key, tab, value);
                if (!result.ok) notifyFailure(setting, result.code, result.detail);
            } finally {
                // 期间同一项又写了一次：留着那一次的值，等它自己结算。
                if (writes.get(key)?.token === token) writes.delete(key);
            }
        },
        pending: (key) => {
            const entry = writes.get(pendingKey(layer.value, key));
            return entry === undefined ? undefined : {value: entry.value};
        },
        rowFailed: (setting, failure) => notifyFailure(setting, failure.code, failure.detail),
        page: (id) => {
            void visitVersion.value;
            const instance = instanceOf(id);
            return {delivery: source.delivery(id), status: instance.status, component: instance.component, error: instance.error, generation: instance.generation, busy: instance.busy, context: contextOf(id)};
        },
        reloadPage: (id) => {
            if (instanceOf(id).status === "load-failed") void load(id);
        },
        retryPageEntry: async (id) => {
            const instance = instanceOf(id);
            if (instance.busy) return;
            instance.busy = true;
            try {
                const result = await source.retry(id);
                if (result.status === "failed") options.report(`Retrying the entry of page section ${id} did not succeed: ${result.reason}`);
            } finally {
                instance.busy = false;
            }
        },
        pageRenderFailed: (id, generation, message) => {
            const instance = instanceOf(id);
            if (instance.generation !== generation || instance.status !== "ready") return;
            Object.assign(instance, {status: "render-failed", error: message});
        },
        retryPageRender: (id) => {
            const instance = instanceOf(id);
            if (instance.status !== "render-failed" || instance.component === null) return;
            instance.generation += 1;
            Object.assign(instance, {status: "ready", error: null});
        },
        catalogView: () => {
            const sections = catalog().places.flatMap((place) => place.sections);
            return {
                bound: options.bound,
                layer: layer.value,
                layerTitles: {user: text("window.user"), project: options.projectTitle ?? text("window.project")},
                sections: catalog().places.flatMap((place) => place.sections.map((section) => ({place, section}))).map(({place, section}) => ({
                    id: section.id,
                    nav: place.id,
                    entry: place.sections.length > 1 && fills(section),
                    title: options.text.t(section.title),
                    kind: section.kind,
                    layers: section.layers,
                    keywords: section.keywords.map((keyword) => options.text.t(keyword)),
                })),
                settings: sections.flatMap((section) => [...section.groups.flatMap((group) => group.settings), ...(section.settingRows === true ? section.pageSettings : [])].map((setting) => {
                    const {key, declaration} = setting.definition;
                    return {key, title: options.text.t(declaration.title), description: declaration.description === undefined ? null : options.text.t(declaration.description), section: section.id, layers: declaration.layers};
                })),
            };
        },
        dispose: () => {
            open.value = false;
            leaving.value = null;
            scope.stop();
        },
    };
}
