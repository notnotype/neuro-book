<script setup lang="ts">
/**
 * 条目页（docs/specs/canon/author-ui.md 输出 6 到 15、26、27）：按标签的状态（`context.state`，切走再回来还在）读世界，交给
 * `EntryPage` 与各分页的组件画。只读当前分页要的：文字分页读渲染，情节分页读变更，数据分页的界面经 `context` 自己读；展开一个
 * 值时才读它的来历。
 */
import {computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, provide, shallowReactive, shallowRef, watch} from "vue";
import type {Component, PropType} from "vue";

import type {Entry, EntryOp, FieldDeclaration, FieldDraft, FieldState, Point, ReadPosition} from "@notnotype/nb-canon";
import {displayText} from "@notnotype/nb-canon/schema";
import {AlertDialog, Button, ChoiceGroup, DropdownMenu, IconButton, Popover} from "@notnotype/nb-ui/components";
import type {PopoverReference} from "@notnotype/nb-ui/components";
import type {Text} from "@notnotype/nb-ui/text";
import {useText} from "@notnotype/nb-ui/text-port";

import {fieldsText} from "../../../shared/agent-fields";
import {LOOK_COMPONENT, PANEL_COMPONENT, PERSON_COMPONENT, PLACE_COMPONENT, REL_COMPONENT} from "../../../shared/components";
import {canonText} from "../../../shared/text";
import {RENDER_SOURCE_MAX} from "../../../shared/contracts";
import type {CanonClient, CanonFailure, CanonOutputs, FoundEntry} from "../../../shared/contracts";
import {ENTRY_KINDS, kindPresets} from "../../../shared/entry-kinds";
import type {EntryKind} from "../../../shared/entry-kinds";
import type {EntryTabDeclaration} from "../../../shared/entry-tabs";
import {MODULE_CONTEXT_KEY} from "../../component-views";
import type {ContributionViews} from "../../contribution-views";
import type {ComponentPeer, ComponentViewContext, EntryTabContext, FieldEditorProps, OtherComponent, ViewWriteResult} from "../../component-views";
import type {TagKit} from "../../tag-kit";
import type {EntryHead, EntryPageState, PageLine} from "../../entry-page";
import {draftText, kindOf, parsed, useInPlaceEdit} from "../../in-place-edit";
import type {EditOpenOptions} from "../../in-place-edit";
import {createImagePicking, provideCanonImageUrl, provideImagePicking} from "../../images";
import type {CanonImages} from "../../images";
import {usePageNotice} from "../../notices";
import type {CanonNotices} from "../../notices";
import {useOriginPagesMap} from "../../origin-pages";
import type {OriginsPage} from "../../origin-pages";
import {chapterLabel, chapterLine, changedMark, beatLabel, defaultPosition, positionChapters, positionExists, positionFromValue, positionLabel, positionValue, INITIAL_POSITION} from "../../positions";
import type {ChapterRef} from "../../positions";
import {chapterStartPoint} from "../../appears-point";
import {useChangePlaces} from "../../change-places";
import {fieldValueText, originRows, plotRows, signed} from "../../rows";
import {useCanonText} from "../../text";
import type {TextDraftSession} from "../../text-drafts";
import type {LayoutDraftSession} from "../../layout-drafts";
import {useLayoutTab} from "../../layout-tab";
import {ENTRY_LANGUAGE} from "../../entry-language";
import {useTextValues} from "../../text-values";
import type {TextValueTable} from "../../text-values";
import {baselineOf} from "../../entry-check";
import type {EntryField} from "../../entry-chip";
import {useTextTab} from "../../text-tab";
import {useEntryCompare} from "../../use-entry-compare";
import {panelLeftovers, plateSource, telemetryCells, telemetryChanges} from "../../telemetry";
import type {TelemetryInput} from "../../telemetry";
import {REFERRER_SHAPES} from "../groups/referrer-shapes";
import {defaultBase, positionOrder} from "../../entry-compare";
import {fallbackFieldName, fallbackModuleName} from "../../field-names";
import {useWorldList, useWorldRead} from "../../use-reads";
import type {RevertRequests} from "../../revert";
import {useSameName} from "../../same-name";
import {readOnlyNotice, writeBlocked} from "../../writable";
import {failureText} from "../../failures";
import type {CanonWorld} from "../../world";
import ConfirmBar from "../editing/ConfirmBar.vue";
import EntryCompare from "./EntryCompare.vue";
import EntryPage from "./EntryPage.vue";
import type {EntryPageStatus} from "./EntryPage.vue";
import EntryText from "../text/EntryText.vue";
import EntryTextEditor from "../text/EntryTextEditor.vue";
import TextConflictDialog from "../text/TextConflictDialog.vue";
import type {EntryTextBlock, TextAddress} from "../text/entry-text";
import type {InsertItem, RichContext, RichLayout} from "../text/entry-text-editor";
import {addressKey, placeAddress} from "../text/entry-text";
import FieldDetailView from "../groups/FieldDetail.vue";
import ComponentAgentView from "../groups/ComponentAgentView.vue";
import ComponentRawView from "../groups/ComponentRawView.vue";
import FieldsDataView from "../groups/FieldsDataView.vue";
import PageNotices from "./PageNotices.vue";
import TimelineBand from "./TimelineBand.vue";
import ModuleCard from "./ModuleCard.vue";
import {CITATIONS_KEY, citationsByPath} from "../../citations";
import {overviewSides} from "./overview-columns";
import EditDrawer from "../editing/EditDrawer.vue";
import {bandNodes} from "./timeline-band";
import {checklistGroup} from "./component-checklist";
import type {ChecklistItem, ChecklistPreset} from "./component-checklist";
import {EXTRA_ICON, PLOT_ICON, TEXT_ICON} from "./entry-tabs";
import type {EntryTab} from "./entry-tabs";
import EntryPropertiesDialog from "./EntryPropertiesDialog.vue";
import ElementDialog from "../editing/ElementDialog.vue";
import type {ElementField} from "../editing/element-dialog";
import type {EditIntent} from "../editing/confirm-bar";
import {APPEARS_KEEP} from "./entry-properties";
import type {PlaceDraft, PropertiesDraft, PropertiesFocus} from "./entry-properties";
import {foundCandidate, useEntryFind} from "../entries/entry-picker";
import {portraitImage} from "../groups/character-card";
import OriginList from "../groups/OriginList.vue";
import PlotList from "../groups/PlotList.vue";

const props = defineProps<{
    id: string;
    state: EntryPageState;
    world: CanonWorld;
    /** 一个地址的来历的一页；失败时 reject。 */
    fetchOrigins: (address: TextAddress, position: ReadPosition, mode: "actual" | "planned", cursor?: string) => Promise<OriginsPage>;
    /**
     * 世界客户端的读取（预览、读一个对象）。包在对象里传：直接写 `CanonClient["call"]` 时单文件组件的编译器把运行时类型
     * 推成了 Promise。
     */
    client: Pick<CanonClient, "call">;
    /** 窗口在看的线（输出 34）：空串是按章节自动，读取位置不写线。 */
    windowLine: PageLine;
    /** 模块类型的分页图标（类型声明的 `icon`，没写时通用的“模块”图标，输出 9）。 */
    iconOf: (type: string) => string;
    /** 附加分页（输出 36）。 */
    entryTabs: ContributionViews<EntryTabDeclaration>;
    /** 登记的标签：主文字里插件的小块（tags.md、输出 48）；没有时按没登记画。 */
    tags: TagKit | null;
    /** 本窗口的保存后的提示。 */
    notices: CanonNotices;
    /** 本窗口的还原对话框（提示里的“还原”）。 */
    revert: RevertRequests;
    /** 打开条目页、变更详情页。 */
    open: (ref: {readonly kind: "entry" | "change"; readonly id: string}) => void;
    /** 打开一次修订的回执页。 */
    receipt: (revision: string) => void;
    /** 读到页头时报给宿主：标签标题与面包屑用它。 */
    onHead: (head: EntryHead) => void;
    /** 这个条目的主文字稿（输出 44 到 46）；会话在窗口的登记里，不随这一页卸载。 */
    draft: TextDraftSession;
    /** 这个条目的模块版式稿（编辑版式）；同主文字稿，会话在窗口的登记里。 */
    layoutDraft: LayoutDraftSession;
    /** 源文字的输入框（编辑器插件的代码输入框）；窗口里没有时为 null，编辑视图用普通文本框。 */
    sourceInput: Component | null;
    /** 这一页挂着的时候把“提交主文字”交给宿主（标签的保存命令调它，输出 46）；卸载时交 null。 */
    onCommitReady: (commit: (() => Promise<void>) | null) => void;
    /** 登记的条目种类（`canon.entry-kinds`）：这个条目种类的默认模块的分页排在“文字”前面（输出 9）。 */
    entryKinds?: readonly EntryKind[];
    /** 设定里的图片（取图地址、候选、上传，输出 53）；没有时图片只能手填路径、显示成“图片找不到”。 */
    images?: CanonImages | null;
    /** 登记这个模块类型的插件 id：“添加模块”按它分组（输出 38）；不给时都算“插件”。 */
    componentPlugin?: (type: string) => string | null;
}>();

const text = useCanonText();
const port = useText();
const state = props.state;
const world = props.world;
// 图片（输出 53）：取图地址注入给这一页里的 `CanonImage`；选图片的地方（确认条、元素对话框、就地改）共用一份候选与上传，同一时间
// 只有一处在填。
provideCanonImageUrl((path) => props.images?.url(path) ?? null);
const imagePicking = props.images === undefined || props.images === null ? null : createImagePicking(props.images, (given) => port.t(given));
if (imagePicking !== null) provideImagePicking(imagePicking);
// 挂着就是在前台：保存后的提示显示在本页顶上（输出 18）。
const pageNotice = usePageNotice(props.notices, props.revert);

/* ---------- 章表与位置 ---------- */

const chaptersRead = useWorldRead(world, "chapters", () => ({}));
const chapters = computed<readonly ChapterRef[]>(() => chaptersRead.value?.data?.items ?? []);
const chaptersKnown = computed(() => chaptersRead.value?.data !== undefined);

// 选着的那一章被删掉：回到缺省位置并写一句（输出 7）。章表还没读到时不判断。
watch([() => state.position, chapters], () => {
    const chosen = state.position === null ? null : positionFromValue(state.position);
    if (chosen !== null && chaptersKnown.value && !positionExists(chosen, chapters.value)) {
        state.position = null;
        state.positionGone = true;
    }
}, {immediate: true});

// 那句说明留到作者再选一个位置为止。
watch(() => state.position, (now) => {
    if (now !== null) state.positionGone = false;
});

const windowLine = computed(() => props.windowLine.line.value);
// 窗口选了线时读取位置都带上它（输出 34）；换线不改这一页自己的位置。
const ownPosition = computed<ReadPosition>(() => {
    const base = (state.position === null ? null : positionFromValue(state.position)) ?? defaultPosition(chapters.value);
    return windowLine.value === "" ? base : {...base, line: windowLine.value};
});
// 有主文字的稿时这一页停在稿开始的位置（内核解析后的、写明线的），按实际读（输出 46）；稿没了回到自己的位置。稿开始的那一章、
// 那条线已经不在了的时候也回到自己的位置：否则这一页的读取都落在读不出来的位置上，刷新以后整页是“读取失败”，稿列不出来。
const lockedAt = computed(() => {
    const draft = props.draft.state;
    return draft.draft === null || draft.blocker === "chapter-not-found" || draft.blocker === "line-not-found" ? null : draft.draft.at;
});
const position = computed<ReadPosition>(() => lockedAt.value ?? ownPosition.value);
const mode = computed(() => (lockedAt.value === null && state.planned ? "planned" as const : "actual" as const));
/** 一拍、一个点写成的先后位置（“一拍的章”或“「一句话」之后”，author-ui 输出 33）：要读的拍按用到的 id 惰性读。 */
const places = useChangePlaces(world, () => chapters.value, text);
const place = places.place;

/* ---------- 条目 ---------- */

const entryRead = useWorldRead(world, "entry", () => (chaptersKnown.value ? {id: props.id, position: position.value, mode: mode.value, withChangedAt: true} : null));
const entry = computed<CanonOutputs["entry"] | undefined>(() => entryRead.value?.data);
const view = computed(() => entry.value?.view ?? null);

const status = computed<EntryPageStatus>(() => {
    // 条目不存在是读成功、`view` 为 null；读取本身失败（还没读到过）是另一回事。读到过以后的失败留着旧内容（输出 26）。
    if (entry.value === undefined) return (entryRead.value?.error ?? null) !== null || (chaptersRead.value?.error ?? null) !== null ? "failed" : "loading";
    if (view.value === null) return "missing";
    return view.value.deleted ? "deleted" : "normal";
});

// 标签标题与面包屑写缺省位置、实际模式下的名字（输出 6），不带窗口的线（输出 34）：按章节自动时就是这一页正在读的那份，只有读的
// 正是那里时才报；窗口选了线时另读一份缺省位置的。
const headElsewhere = computed(() => windowLine.value !== "" || lockedAt.value !== null);
const headRead = useWorldRead(world, "entry", () => (headElsewhere.value && chaptersKnown.value ? {id: props.id, position: defaultPosition(chapters.value), mode: "actual" as const} : null));
const headSource = computed(() => {
    if (headElsewhere.value) return headRead.value?.data;
    return state.position === null && !state.planned ? entry.value : undefined;
});
watch(headSource, (read) => {
    const shown = read?.view;
    if (shown === undefined || shown === null) return;
    props.onHead({name: shown.name, folder: read!.folder ?? "", ancestors: read!.ancestors ?? [], kind: read!.kind ?? ""});
}, {immediate: true});

const namespaces = computed(() => Object.keys(view.value?.namespaces ?? {}));
const componentsRead = useWorldRead(world, "components", () => ({}));
/** 作品里有没有还没发生的情节（定了、没记账的）：没有时时间点里不出“算上还没发生的情节”（输出 7）。只要总数，读一条。 */
const plans = useWorldList(world, "changes", () => ({filter: {certainty: "settled" as const, booked: false}}), 1);
/** 作品里有没有剧情变更：没有时“情节”与声明了 `needsChanges` 的附加分页不出（输出 9）。 */
const anyChanges = useWorldList(world, "changes", () => ({}), 1);
const storyStarted = computed(() => (anyChanges.state.value?.data?.total ?? 0) > 0);
const canPlan = computed(() => (plans.state.value?.data?.total ?? 0) > 0 || state.planned);
const typeLabel = (type: string): string => componentsRead.value?.data?.items.find((item) => item.id === type)?.label ?? (componentsRead.value?.data === undefined ? "" : fallbackModuleName(type, text));

/* ---------- 情节分页 ---------- */

// 不论在哪个分页都读第一页：分页名后要写总条数（输出 15）。放在分页的计算之前，它们要读它。

const plot = useWorldList(world, "changes", () => (chaptersKnown.value && view.value !== null ? {filter: {entry: props.id, before: {position: position.value, mode: mode.value}, order: "desc" as const}} : null), 50);
const labelOfPath = (path: string): string => {
    const split = path.indexOf(".");
    return entry.value?.declarations?.[path.slice(0, split)]?.find((item) => item.id === path.slice(split + 1))?.label ?? fallbackFieldName(path, text);
};
const plotState = computed(() => plot.state.value);

/* ---------- 分页 ---------- */

const DATA = "data:";
/** “全部模块”：一个模块一张活页卡排在一页上（`ModuleCard`）；条目上有两个以上模块时才有。 */
const ALL = "all";
const VIRTUAL = "virtual:";
const EXTRA = "extra:";
const KNOWING_COMPONENT = "nbook.plot.knowing";
const EXPERIENCE_TAB_ID = "nbook.plot.experience";
/** 这个条目在所选位置上启用的附加分页（输出 36）：`requires` 的类型启用了才出，按 `order` 再按贡献 id。 */
const extraTabs = computed(() => {
    const enabled = new Set(Object.values(view.value?.namespaces ?? {}).map((namespace) => namespace.type));
    return props.entryTabs.entries()
        .filter((item) => enabled.has(item.declaration.requires))
        .sort((a, b) => (a.declaration.order ?? 0) - (b.declaration.order ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
});
const registeredType = (type: string) => componentsRead.value?.data?.items.find((item) => item.id === type);
const isPersonEntry = computed(() => entry.value?.kind?.trim() === ENTRY_KINDS.person);
/** 这个条目种类登记的默认模块（类型 id）：它们的分页排在“文字”前面（输出 9），人物打开时先看人物。 */
const leadingTypes = computed(() => {
    const kind = entry.value?.kind?.trim();
    return new Set((props.entryKinds ?? []).find((item) => item.kind === kind)?.components ?? []);
});
const iconOf = (type: string): string => props.iconOf(type);
/**
 * 分页（输出 9）：模块与文字一段（默认的模块在文字前面），不对应模块的看法一段（附加分页与“情节”）；每页有图标。条数为 0
 * 时不写；作品里还没有剧情变更时，“情节”与声明了 `needsChanges` 的附加分页不出（空着没用）。
 */
const tabs = computed<EntryTab[]>(() => {
    const items: EntryTab[] = [];
    const visibleExtras = extraTabs.value.filter((item) => !(item.declaration.needsChanges === true && !storyStarted.value));
    const anchored = new Map<string, typeof visibleExtras>();
    const unanchored: typeof visibleExtras = [];
    const toExtraTab = (item: (typeof visibleExtras)[number], segment: "own" | "view"): EntryTab => ({
        value: `${EXTRA}${item.id}`,
        label: port.t(item.declaration.title!),
        iconClass: item.declaration.icon ?? EXTRA_ICON,
        segment,
    });
    const data = namespaces.value.map((namespace) => {
        const type = view.value!.namespaces[namespace]!.type;
        return {type, leading: leadingTypes.value.has(type), item: {value: `${DATA}${namespace}`, label: typeLabel(type), iconClass: iconOf(type), segment: "own" as const, removable: true, looks: true}};
    });
    const hasType = (type: string): boolean => data.some((d) => d.type === type);
    const virtualRel = isPersonEntry.value && !hasType(REL_COMPONENT) && registeredType(REL_COMPONENT) !== undefined;
    const virtualKnow = isPersonEntry.value && !hasType(KNOWING_COMPONENT) && registeredType(KNOWING_COMPONENT) !== undefined;
    const virtualTab = (type: string): EntryTab => ({value: `${VIRTUAL}${type}`, label: typeLabel(type), iconClass: iconOf(type), segment: "own"});
    const shownTypes = new Set([...data.map((d) => d.type), ...(virtualRel ? [REL_COMPONENT] : []), ...(virtualKnow ? [KNOWING_COMPONENT] : [])]);
    for (const item of visibleExtras) {
        const target = item.declaration.afterComponent;
        if (target !== undefined && shownTypes.has(target)) {
            const bucket = anchored.get(target) ?? [];
            bucket.push(item);
            anchored.set(target, bucket);
        } else unanchored.push(item);
    }
    const pushWithAnchored = (type: string, tabItem: EntryTab): void => {
        items.push(tabItem);
        for (const extra of anchored.get(type) ?? []) items.push(toExtraTab(extra, "own"));
    };
    if (isPersonEntry.value) {
        // 人物页固定 5 核心分页：person → rel（含空态）→ goals（afterComponent: rel）→ know（含空态）→ experience，再接 text 与其余模块。
        const usedTypes = new Set<string>();
        const personData = data.find((d) => d.type === PERSON_COMPONENT);
        if (personData !== undefined) {
            usedTypes.add(personData.type);
            pushWithAnchored(personData.type, personData.item);
        }
        const relData = data.find((d) => d.type === REL_COMPONENT);
        if (relData !== undefined) {
            usedTypes.add(relData.type);
            pushWithAnchored(relData.type, relData.item);
        } else if (virtualRel) {
            pushWithAnchored(REL_COMPONENT, virtualTab(REL_COMPONENT));
        }
        const knowData = data.find((d) => d.type === KNOWING_COMPONENT);
        if (knowData !== undefined) {
            usedTypes.add(knowData.type);
            pushWithAnchored(knowData.type, knowData.item);
        } else if (virtualKnow) {
            pushWithAnchored(KNOWING_COMPONENT, virtualTab(KNOWING_COMPONENT));
        }
        const expIdx = unanchored.findIndex((item) => item.id === EXPERIENCE_TAB_ID);
        if (expIdx >= 0) items.push(toExtraTab(unanchored.splice(expIdx, 1)[0]!, "own"));
        for (const d of data) if (!usedTypes.has(d.type) && d.leading) { usedTypes.add(d.type); pushWithAnchored(d.type, d.item); }
        if (view.value !== null && (view.value.text.length > 0 || !view.value.deleted)) items.push({value: "text", label: text("entry.tabs.text"), iconClass: TEXT_ICON, segment: "own"});
        for (const d of data) if (!usedTypes.has(d.type)) { usedTypes.add(d.type); pushWithAnchored(d.type, d.item); }
    } else {
        for (const d of data) if (d.leading) pushWithAnchored(d.type, d.item);
        // 能写的条目总有文字分页，空时写“还没有主文字”与“加一段”（输出 9）。
        if (view.value !== null && (view.value.text.length > 0 || !view.value.deleted)) items.push({value: "text", label: text("entry.tabs.text"), iconClass: TEXT_ICON, segment: "own"});
        for (const d of data) if (!d.leading) pushWithAnchored(d.type, d.item);
    }
    for (const item of unanchored) items.push(toExtraTab(item, "view"));
    if (data.length >= 2) items.unshift({value: ALL, label: text("overview.tab"), iconClass: "i-lucide-layout-grid", segment: "own", count: data.length, looks: true});
    const total = plot.state.value?.data?.total;
    if (storyStarted.value || (total ?? 0) > 0) items.push({value: "plot", label: text("entry.tabs.plot"), iconClass: PLOT_ICON, segment: "view", ...(total === undefined || total === 0 ? {} : {count: total})});
    return items;
});
// 没选过分页时选第一个分页：两个以上模块时是“全部模块”（输出 9）。只有一个模块、又没有主文字时先看那个模块（空的文字分页不当缺省）。
// 条目还没读到、作品里也没有剧情时分页是空的（“情节”不出），这时先按文字。
const firstTab = computed(() => {
    const first = tabs.value[0]?.value ?? "text";
    if (first === ALL || (view.value?.text.length ?? 0) > 0) return first;
    return tabs.value.find((item) => item.value.startsWith(DATA))?.value ?? first;
});
// 有没提交的主文字稿时先看文字（直接进编辑，输出 45），排在它前面的分页这时不当缺省（输出 9）。稿是读完存储才知道的：读到时
// 作者还没自己点过分页，就把分页定在文字上（记进标签状态），提交、放弃以后不跳回缺省的分页。
// 两份稿各自读存储，谁先读到不一定：版式稿先到、把分页定在它的模块上以后，主文字稿再读到时照样改成“文字”（主文字优先）。
let layoutPickedTab: string | null = null;
watch(() => props.draft.state.draft !== null, (editing) => {
    if (editing && (state.tab === null || state.tab === layoutPickedTab)) state.tab = "text";
    layoutPickedTab = null;
}, {immediate: true});
// 只有版式稿时进那个模块分页（并进编辑，见下面的 `layoutEditing`）；同时有主文字稿时主文字优先。
watch(() => props.layoutDraft.state.draft?.namespace ?? null, (namespace) => {
    if (namespace !== null && state.tab === null && props.draft.state.draft === null) {
        state.tab = `${DATA}${namespace}`;
        layoutPickedTab = state.tab;
    }
}, {immediate: true});
/** 正在双章对比：这一页还是同一个位置，内容换成对比表。没有章时没有可比的。 */
const comparing = computed(() => state.compare !== null && chapters.value.length > 0);
const tab = computed(() => (tabs.value.some((item) => item.value === state.tab) ? state.tab! : firstTab.value));
const dataNamespace = computed(() => (tab.value.startsWith(DATA) ? tab.value.slice(DATA.length) : null));
const virtualType = computed(() => (tab.value.startsWith(VIRTUAL) ? tab.value.slice(VIRTUAL.length) : null));
const extraTab = computed(() => (tab.value.startsWith(EXTRA) ? tab.value.slice(EXTRA.length) : null));
/** 模块分页现在的看法（输出 54）：换分页回到用户视图；不进标签状态。版式的读取与入口的可写都看它，所以声明在它们前面。 */
const dataLook = shallowRef<DataLook>("card");
watch(tab, () => {
    dataLook.value = "card";
});

/* ---------- 文字分页 ---------- */

const renderRead = useWorldRead(world, "render", () => (tab.value === "text" && chaptersKnown.value ? {entry: props.id, position: position.value, mode: mode.value, audience: "author" as const} : null));
const blocks = computed(() => (renderRead.value?.data?.blocks ?? []) as readonly EntryTextBlock[]);

/* ---------- 模块分页的版式（canon.model 的“版式”，author-ui.md 的模块分页） ---------- */

/** 模块分页在用户视图时读它的版式：按块、只做绑定（canon.rendering 的版式读取）。 */
const layoutRead = useWorldRead(world, "layout", () => (dataNamespace.value !== null && dataLook.value === "card" && chaptersKnown.value ? {entry: props.id, namespace: dataNamespace.value, position: position.value, mode: mode.value} : null));
const layout = computed(() => {
    const data = layoutRead.value?.data;
    return data === undefined || data === null || "unavailable" in data ? null : data;
});
const layoutBlocks = computed(() => (layout.value?.blocks ?? []) as readonly EntryTextBlock[]);
/** 版式读不出来的原因（读取失败、这个位置上没有这个模块）；读到了、还在读时为空串。 */
const layoutFailure = computed((): string => {
    const read = layoutRead.value;
    if (read === null) return "";
    if (read.data !== undefined && read.data !== null && "unavailable" in read.data) return text("layoutEdit.unavailable");
    return read.data === undefined && read.error !== null ? text("layoutEdit.failed", {reason: port.t(failureText(read.error).text)}) : "";
});
/** 这一页的模块类型：版式里它的值能就地改、它的视图标签拿可写的入口。 */
const dataType = computed(() => (dataNamespace.value === null ? null : view.value?.namespaces[dataNamespace.value]?.type ?? null));
/** 条目上某个类型的模块的命名空间；没有时 null。 */
const namespaceOfType = (type: string): string | null => Object.entries(view.value?.namespaces ?? {}).find(([, data]) => data.type === type)?.[0] ?? null;
/**
 * 视图标签与版式里的值拿到的入口（tags.md 的视图标签）：只在这个模块自己的分页里给可写的（`contextFor`），主文字与别的模块的分页里给
 * 只读的（`readOnlyContextFor`）；条目上没有这个模块时 null。
 */
const moduleContext = (namespace: string | null): ComponentViewContext | null => {
    if (namespace === null || view.value?.namespaces[namespace] === undefined) return null;
    // “全部模块”里每张活页卡都是它自己模块的用户视图：拿可写的入口，改值走右侧抽屉（见 `openInline`）。
    const own = (namespace === dataNamespace.value && dataLook.value === "card") || tab.value === ALL;
    return own ? contextFor(namespace) : readOnlyContextFor(namespace);
};
const viewContext = (type: string): ComponentViewContext | null => moduleContext(namespaceOfType(type));
provide(MODULE_CONTEXT_KEY, (namespace) => moduleContext(namespace));
const marks = computed(() => {
    const result: Record<string, string> = {};
    for (const [namespace, data] of Object.entries(view.value?.namespaces ?? {})) {
        for (const [field, fieldState] of Object.entries(data.fields)) {
            const mark = changedMark(fieldState.changedAt, place, text);
            if (mark !== null) result[`${namespace}.${field}`] = mark;
        }
    }
    return result;
});
const version = (): number => entry.value?.version ?? 0;
// 来历按位置算：版本、位置、模式任一变了都重读。
const originStamp = (): string => `${String(version())}|${JSON.stringify(position.value)}|${mode.value}`;
/** 开着的那一处的地址（来历按地址读）。 */
const originAddress = computed(() => (state.origin === null ? null : addressKey(placeAddress(state.origin))));
/** 抽屉里在改的那个值的地址（来历一起读）；由下面的抽屉一节写入：就地改的草稿定义在来历之后。 */
const drawerLedgerKey = shallowRef<string | null>(null);
const originKeys = computed(() => {
    const keys = originAddress.value !== null ? [originAddress.value] : [];
    const editing = drawerLedgerKey.value;
    return editing !== null && !keys.includes(editing) ? [...keys, editing] : keys;
});
const origins = useOriginPagesMap(() => originKeys.value, (key) => {
    const split = key.indexOf("|");
    const address = {entry: key.slice(0, split), path: key.slice(split + 1)};
    return (cursor) => props.fetchOrigins(address, position.value, mode.value, cursor);
}, originStamp);
const openOrigin = computed(() => (originAddress.value === null ? undefined : origins.value.get(originAddress.value)?.state.value));
/** 浮层里画的来历：关上（清掉记下的那一处）以后留着最后一份，随浮层一起淡出；按钮在这期间不起作用（`originAddress` 已空）。 */
const shownOrigin = shallowRef<typeof openOrigin.value>(undefined);
watch(openOrigin, (now) => {
    if (now !== undefined) shownOrigin.value = now;
}, {immediate: true, flush: "sync"});
const declarationOf = (address: TextAddress): FieldDeclaration | undefined => {
    if (address.entry !== props.id) return undefined;
    const split = address.path.indexOf(".");
    return entry.value?.declarations?.[address.path.slice(0, split)]?.find((item) => item.id === address.path.slice(split + 1));
};
const labelOfAddress = (address: TextAddress): string => (address.entry === props.id ? fieldAt(address.path).declaration?.label : undefined) ?? fallbackFieldName(address.path, text);
const toggleValue = (place: string): void => {
    state.origin = state.origin === place ? null : place;
};

/** 来历里点“改这一笔”：浮层关上，再打开变更详情页（输出 11）。 */
const openChangeFromOrigin = (id: string): void => {
    state.origin = null;
    props.open({kind: "change", id});
};

/* ---------- 写入 ---------- */

// 写不了的原因（输出 27、28）；就地改另外只在实际模式下可用（输出 16）。
const blocked = computed(() => writeBlocked(world));
const readOnly = computed(() => readOnlyNotice(world));
// 有稿时这一页按实际读（见 `mode`），“按计划”的开关不作数。
const editBlocked = computed(() => (mode.value === "planned" ? canonText("blocked.planned") : blocked.value));
/** 条目自己的名字与简介当作两个文字字段，确认条照字段的写法改它们（输出 16、页头的改名）。 */
const HEAD_FIELDS: Readonly<Record<string, {readonly key: "name" | "summary"; readonly label: string}>> = {"entry.name": {key: "name", label: "entry.nameLabel"}, "entry.summary": {key: "summary", label: "entry.summaryLabel"}};
const fieldAt = (path: string) => {
    const head = HEAD_FIELDS[path];
    if (head !== undefined) {
        const value = view.value?.[head.key];
        return {state: value === undefined ? undefined : ({value} as FieldState), declaration: {id: head.key, label: port.t(text(head.label as never)), kind: "text"} as FieldDeclaration};
    }
    const split = path.indexOf(".");
    const namespace = path.slice(0, split);
    const field = path.slice(split + 1);
    // 列表一项的子字段（物品栏的数量，输出 58）：内核的就地改按地址写（canon.revisions 输出 8），这里给出子字段的声明与这一项上的值。
    // 显示名写成“这一项的子字段”。子字段没有自己的最近改动（来历按元素算），状态里只有值。
    const element = /^([^[]+)\[([^\]]+)\]\.(.+)$/u.exec(field);
    if (element !== null) {
        const [, list, id, sub] = element as unknown as [string, string, string, string];
        const declaration = entry.value?.declarations?.[namespace]?.find((item) => item.id === list)?.item?.find((item) => item.id === sub);
        const items = view.value?.namespaces[namespace]?.fields[list]?.value;
        const item = Array.isArray(items) ? (items as Array<Record<string, unknown>>).find((candidate) => String(candidate.id) === id) : undefined;
        if (declaration === undefined || item === undefined) return {state: undefined, declaration: undefined};
        const name = typeof item.label === "string" ? item.label : id;
        return {state: {value: item[sub] ?? null} as FieldState, declaration: {...declaration, label: port.t(text("list.subLabel", {item: name, field: declaration.label}))}};
    }
    return {state: view.value?.namespaces[namespace]?.fields[field], declaration: entry.value?.declarations?.[namespace]?.find((item) => item.id === field)};
};
const edit = useInPlaceEdit({
    world,
    call: props.client.call,
    entry: props.id,
    draft: () => state.edit,
    setDraft: (draft) => {
        state.edit = draft;
    },
    position: () => position.value,
    version,
    field: fieldAt,
    place: places.place,
    beat: (change, chapter) => beatLabel(change, chapter, chapters.value, text),
    chapter: (id) => chapterLabel(id, chapters.value, text),
    refuse: (path, value) => (path === "entry.name" && String(value ?? "").trim() === "" ? text("failure.nameEmpty") : ""),
    blocked: () => editBlocked.value,
    text,
    resolve: (given) => port.t(given),
    saved: (published, title, where) => props.notices.show({revision: published.revision, title, ...(where === undefined ? {} : {where})}),
    refocus: (path) => {
        // 确认条关掉以后再找：按钮在数据分页里，确认条关掉不会卸载它。
        // 从页头仪带打开的：那个字段在这一页上可能没有自己的“改”，回到仪带的那一格。
        void nextTick(() => (document.querySelector<HTMLElement>(`[data-edit="${CSS.escape(path)}"]`) ?? hostRoot.value?.querySelector<HTMLElement>(`button[data-telemetry-cell="${CSS.escape(path)}"]`))?.focus());
    },
    accumulated: (path) => {
        // 累出来的数：展开它的来历（字段表展开那一行，面板选中那张卡，专门界面看它的细节）。
        const namespace = path.slice(0, path.indexOf("."));
        const bag = state.views[namespace];
        if (bag !== undefined) {
            bag.open = path;
            bag.selected = path;
            bag.detail = path.slice(namespace.length + 1);
        }
    },
});
/** 改名时查同一种类里的同名条目（输出 38）：头一次查到时先让作者看见，再按一次才存。 */
const sameName = useSameName({call: props.client.call, position: () => position.value, name: () => (state.edit?.path === "entry.name" && edit.bar.value?.pristine === false ? String(state.edit.value ?? "") : null), kind: () => entry.value?.kind ?? "", self: props.id});
const saveInline = async (): Promise<void> => {
    if (state.edit?.path === "entry.name" && !await sameName.confirm()) return;
    edit.save();
};
/**
 * 记一笔（输出 17）：落在所选位置；精确档走 `recordDelta`，语义档走 `recordNote`。初值、按计划、写不了时不发，直接给原因。
 * 读到的值随请求带上，服务据此判断这个值是不是刚被别处改过（`value-conflict`）。
 */
const record = async (path: string, input: {readonly text: string; readonly delta?: number}): Promise<{readonly ok: true} | {readonly ok: false; readonly reason: Text}> => {
    // 写回的位置在发请求时定下：请求在途时作者换了位置，提示仍写这一笔落在哪。
    const at = position.value;
    if (mode.value === "planned") return {ok: false, reason: canonText("blocked.planned")};
    if (at.kind !== "chapter") return {ok: false, reason: canonText("blocked.initial")};
    if (blocked.value !== null) return {ok: false, reason: blocked.value};
    const field = fieldAt(path);
    const common = {requestId: `record-${crypto.randomUUID()}`, by: {kind: "author" as const}, position: at, at: {entry: props.id, path}, read: {value: field.state?.value ?? null, version: version()}};
    const result = field.declaration?.precision === "semantic"
        ? await world.write("recordNote", {...common, text: input.text})
        : await world.write("recordDelta", {...common, delta: input.delta ?? 0, reason: input.text});
    if (!result.ok) return {ok: false, reason: failureText(result.failure).text};
    // 记一笔落在所选位置的那一章（最初时上面已经拦下）。
    props.notices.show({revision: result.value.revision, title: text("record.saved", {text: input.text}), where: chapterLabel(at.chapter, chapters.value, text)});
    return {ok: true};
};

/**
 * 删除条目（输出 19）：一次改几处里的一项 `delete`（加墓碑，canon.revisions 输出 25）。确认框的 `run`：结果回来前框不关、按钮不可用；
 * 失败时原因写在框里。成功后标签留着，按输出 8 显示已删除。
 */
const deleteOpen = shallowRef(false);
/** 删除会牵动多少处：打开确认框时读一次；没读到时只写那一句通用的。 */
const usage = shallowRef<CanonOutputs["usage"] | null>(null);
const openDelete = async (): Promise<void> => {
    usage.value = null;
    // 先读再开：框开着时多出几行会把按钮顶走。读得慢就不等它。
    const read = props.client.call("usage", {entry: props.id}).then((result) => (result.ok ? result.value : null), () => null);
    usage.value = await Promise.race([read, new Promise<null>((resolve) => setTimeout(resolve, 600, null))]);
    deleteOpen.value = true;
};
const usageLines = computed(() => (usage.value === null ? [] : (["changes", "entries", "children"] as const).filter((key) => usage.value![key] > 0).map((key) => ({key, line: text(`entry.usage.${key}`, {count: usage.value![key]})}))));
const runDelete = async (): Promise<string | null> => {
    const name = view.value?.name ?? "";
    const baseVersion = world.status.value.data?.version;
    if (baseVersion === undefined) return port.t(failureText({code: "version-conflict"}).text);
    const title = text("entry.deleteSaved", {name});
    const result = await world.write("editEntries", {input: {requestId: `delete-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", title, baseVersion, ops: [{op: "delete", entry: props.id}]}});
    if (!result.ok) return port.t(failureText(result.failure).text);
    props.notices.show({revision: result.value.revision, title});
    return null;
};

/**
 * 专门界面里挂着的就地改编辑器（`context.FieldEditor`，输出 51），按路径计数：同一条路径挂两份时卸一份不影响另一份，换分页时新的
 * 先挂、旧的后卸也不出错。草稿标了就地、并且此刻有编辑器挂着这条路径时由它画，不出确认条。
 */
const inlineEditors = shallowRef<ReadonlyMap<string, number>>(new Map());
const holdInline = (path: string): (() => void) => {
    const add = (step: number): void => {
        const next = new Map(inlineEditors.value);
        const count = (next.get(path) ?? 0) + step;
        if (count > 0) next.set(path, count);
        else next.delete(path);
        inlineEditors.value = next;
    };
    add(1);
    let held = true;
    return () => {
        if (!held) return;
        held = false;
        add(-1);
    };
};
/** 从仪带点开的字段（完整路径）：来历记成不带“哪一处”的地址，不与正文里的浮层混；哪个分页都在抽屉里看、改。 */
const bandOrigin = computed(() => (state.origin === null || state.origin.includes("#") || placeAddress(state.origin).entry !== props.id ? null : placeAddress(state.origin).path));
/** 从仪带、藏书票改着的字段：不论在哪个分页都在抽屉里改；改完或放弃就清掉。 */
const drawerField = shallowRef<string | null>(null);
watch(() => state.edit, (draft) => {
    if (draft === null) drawerField.value = null;
});
const inlineHere = computed(() => state.edit?.inline === true && (inlineEditors.value.get(state.edit.path) ?? 0) > 0);
const editHere = computed(() => {
    const draft = state.edit;
    if (draft === null || inlineHere.value) return false;
    // 名字、简介的确认条在哪个分页都显示；字段的只在它那个数据分页显示（切走再回来还在，输出 7）。
    if (HEAD_FIELDS[draft.path] !== undefined) return true;
    if (comparing.value || tab.value === ALL || bandOrigin.value === draft.path || drawerField.value === draft.path) return true;
    return dataNamespace.value !== null && draft.path.startsWith(`${dataNamespace.value}.`);
});

/* ---------- 页头的写入：别名、模块的加去、移动、恢复（canon.revisions 输出 25 的一次改几处） ---------- */

/** 页头的写入（别名、恢复）与打开对话框前的读取失败的原因，写在页头下面；切到别的分页时清掉。 */
const actionError = shallowRef("");
const acting = shallowRef(false);
/** 对话框里的写入失败的原因，写在对话框里。同一时刻只开一个对话框，打开时清掉。 */
const dialogError = shallowRef("");
watch(tab, () => {
    actionError.value = "";
});
/**
 * 对话框打开时条目的版本：保存时带它，对话框开着的时候别处改了这个条目就得到冲突，不把别人的改动无声盖掉（canon.revisions
 * 验收 1）。冲突以后清成 null：再保存一次带那时的版本，以对话框里填的为准。
 */
let dialogBase: number | null = null;
const openDialog = (): void => {
    dialogError.value = "";
    dialogBase = version();
};
/**
 * “＋”与右键菜单里的“添加模块”打开时条目的版本（输出 43，同对话框）：点一项加上时带它；菜单开着的时候别处改了这个条目就
 * 得到冲突。用过一次就清掉。
 */
let menuBase: number | null = null;
const openAddMenu = (): void => {
    menuBase = version();
};
/**
 * 发一批操作；成功给保存后的提示，失败交回给人看的原因（成功为 null）。对话框里的写入带打开时的版本，页头的写入（`head`）与菜单里的
 * 写入（`menu`，带菜单打开时的版本）失败写进浮动提示的失败那一行（`runEntries`）；确认框的 `run` 直接用这一个，原因由它写在框里。
 */
const writeEntries = async (ops: EntryOp[], title: string, intent: EditIntent = "creative", from: "dialog" | "head" | "menu" = "dialog", explain?: (failure: CanonFailure) => Text | null): Promise<string | null> => {
    if (acting.value) return port.t(text("edit.busy"));
    acting.value = true;
    const base = from === "dialog" ? dialogBase : from === "menu" ? menuBase : null;
    if (from === "menu") menuBase = null;
    const baseVersion = base ?? version();
    const result = await world.write("editEntries", {input: {requestId: `entry-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", baseVersion, title, intent, position: position.value, ops}});
    acting.value = false;
    if (!result.ok) {
        const changed = from !== "head" && result.failure.code === "version-conflict";
        if (changed && from === "dialog") dialogBase = null;
        return port.t(changed ? text(from === "menu" ? "entry.menuChangedElsewhere" : "edit.changedElsewhere") : explain?.(result.failure) ?? failureText(result.failure).text);
    }
    props.notices.show({revision: result.value.revision, title});
    return null;
};
/** `writeEntries` 加上“失败的原因写在哪”：对话框里的写入写进 `dialogError`，别处的写进 `actionError`。 */
const runEntries = async (ops: EntryOp[], title: string, intent: EditIntent = "creative", from: "dialog" | "head" | "menu" = "dialog", explain?: (failure: CanonFailure) => Text | null): Promise<boolean> => {
    if (acting.value) return false;
    const error = from === "dialog" ? dialogError : actionError;
    error.value = "";
    const failed = await writeEntries(ops, title, intent, from, explain);
    if (failed !== null) error.value = failed;
    return failed === null;
};
const changeAliases = (change: {readonly add?: readonly string[]; readonly remove?: readonly string[]}): void => {
    const name = view.value?.name ?? "";
    const title = change.add !== undefined ? text("entry.aliasAdded", {name, alias: change.add.join("、")}) : text("entry.aliasRemoved", {name, alias: (change.remove ?? []).join("、")});
    void runEntries([{op: "aliases", entry: props.id, ...(change.add === undefined ? {} : {add: [...change.add]}), ...(change.remove === undefined ? {} : {remove: [...change.remove]})}], port.t(title), "creative", "head");
};
const restore = (): void => void runEntries([{op: "restore", entry: props.id}], port.t(text("entry.restored", {name: view.value?.name ?? ""})), "creative", "head");

// 加一个模块（输出 38）：登记了、有命名空间、这个条目上还没有的类型；去掉过的标“恢复”（读取的 `removedComponents`）。适用于这个
// 条目种类的（类型的 `kinds` 含它）排在前面，其余照登记的顺序接在后面。分页条末尾的“＋”与右键菜单里点一项就加上。
const addableTypes = computed(() => {
    const present = new Set(Object.values(view.value?.namespaces ?? {}).map((item) => item.type));
    const removed = new Set((view.value?.removedComponents ?? []).map((item) => item.type));
    const kind = entry.value?.kind?.trim() ?? "";
    const addable = (componentsRead.value?.data?.items ?? []).filter((type) => !present.has(type.id));
    const fits = (type: (typeof addable)[number]): boolean => kind !== "" && (type.kinds ?? []).includes(kind);
    return [...addable.filter(fits), ...addable.filter((type) => !fits(type))].map((type) => ({value: type.id, label: removed.has(type.id) ? port.t(text("entry.restoreGroup", {name: type.label})) : type.label}));
});
/**
 * 条目属性（输出 41，`EntryPropertiesDialog`）里模块一栏的各行：登记了的全部类型，标出条目上已经有的（勾着、取消是去掉）与去掉过的，
 * 按登记它的插件分组；“适用于”由列表按 `kinds` 与左栏填的种类自己分。
 */
const checklistItems = computed<ChecklistItem[]>(() => {
    const present = new Set(Object.values(view.value?.namespaces ?? {}).map((item) => item.type));
    const removed = new Set((view.value?.removedComponents ?? []).map((item) => item.type));
    return (componentsRead.value?.data?.items ?? []).map((type) => ({
        value: type.id,
        label: type.label,
        iconClass: iconOf(type.id),
        group: checklistGroup(props.componentPlugin?.(type.id) ?? null),
        kinds: type.kinds ?? [],
        present: present.has(type.id),
        restore: removed.has(type.id),
    }));
});
/** 各个登记的种类的模板（`canon.entry-kinds`）：条目属性里种类跟着左栏填的变；里面没登记的类型已去掉，一个也没有的模板不出。 */
const presetsByKind = computed<Readonly<Record<string, readonly ChecklistPreset[]>>>(() => {
    const types = new Set((componentsRead.value?.data?.items ?? []).map((type) => type.id));
    return Object.fromEntries((props.entryKinds ?? []).map((kind) => [kind.kind, kindPresets(props.entryKinds ?? [], kind.kind, types)]));
});
const kindNames = computed(() => (props.entryKinds ?? []).map((kind) => kind.kind));
const propertiesOpen = shallowRef(false);
const propertiesWindow = shallowRef<{raise(): void} | null>(null);
const propertiesFocus = shallowRef<PropertiesFocus>("kind");
const propertiesDraft = shallowRef<PropertiesDraft | null>(null);
/** 打开时读到的位置与身份：确认时只带改了的几项（`place`）。 */
const propertiesFrom = shallowRef<PlaceDraft | null>(null);
// 开着的时候写不了了（断开、换到计划中的位置、条目被删）：对话框也关上，不留一个点了必被拒收的“保存”。
watch(() => editBlocked.value !== null || view.value?.deleted === true, (blockedNow) => {
    if (blockedNow) propertiesOpen.value = false;
});
// 开着的时候别处加上或去掉了模块（另一个窗口、Agent）：勾选跟着读到的改，要加的已经有了、要去掉的已经没了就从草稿里拿掉，
// 免得行上的标记与草稿对不上、保存时被拒。
watch(checklistItems, (items) => {
    const draft = propertiesDraft.value;
    if (draft === null) return;
    const present = new Set(items.filter((item) => item.present).map((item) => item.value));
    const adding = draft.adding.filter((type) => !present.has(type));
    const removing = draft.removing.filter((type) => present.has(type));
    if (adding.length !== draft.adding.length || removing.length !== draft.removing.length) propertiesDraft.value = {...draft, adding, removing};
});
const hostRoot = shallowRef<HTMLElement | null>(null);
/**
 * 条目属性关上以后（`closed`，焦点已经还给打开前的元素）：打开它的按钮跟着没了（例如从“更多”菜单打开），焦点落到页面外；这时交给选中的
 * 分页，键盘用户接着从分页条往下走。
 */
const afterPropertiesDialog = (): void => {
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.isConnected) return;
    hostRoot.value?.querySelector<HTMLElement>("[role='tab'][aria-selected='true']")?.focus();
};
/** 刚加上、等它出现在读取结果里再切过去的那个模块的命名空间：写入的结果先于条目的重读回来，马上切会切到一个还不存在的分页。 */
const pendingTab = shallowRef<string | null>(null);
watch([pendingTab, namespaces], ([pending, present]) => {
    if (pending !== null && present.includes(pending)) {
        state.tab = `${DATA}${pending}`;
        pendingTab.value = null;
    }
});
// 作者自己换了分页：等着切过去的那个模块不再切（它也许一直不出现，不能等到以后别处加上时突然跳过去）。
watch(() => state.tab, () => {
    pendingTab.value = null;
});
/**
 * 打开以后别处已经加上（或去掉）了其中一个模块：内核按那一项（`ops[i]`）报 `id-taken`（`element-missing`）拒收整批，写成作者看得懂、
 * 指名是哪个模块的一句。
 */
const alreadyAddedIn = (ops: readonly EntryOp[]) => (failure: CanonFailure): Text | null => {
    if (failure.code !== "validation-failed" || !Array.isArray(failure.problems)) return null;
    const first = failure.problems[0] as {code?: unknown; path?: unknown} | undefined;
    if (first?.code !== "id-taken" && first?.code !== "element-missing") return null;
    const at = typeof first.path === "string" ? /^ops\[(\d+)\]/u.exec(first.path)?.[1] : undefined;
    const op = at === undefined ? undefined : ops[Number(at)];
    if (op?.op !== "component") return first.code === "id-taken" ? text("entry.groupAlreadyAdded") : null;
    return first.code === "id-taken" ? text("entry.groupAlreadyAddedNamed", {name: typeLabel(op.type)}) : text("entry.groupAlreadyRemovedNamed", {name: typeLabel(op.type)});
};
/** 加上的模块里第一个有命名空间的：等它出现在读取结果里再切过去。 */
const followAdded = (types: readonly string[]): void => {
    const items = componentsRead.value?.data?.items ?? [];
    pendingTab.value = types.map((type) => items.find((item) => item.id === type)?.namespace ?? null).find((namespace) => namespace !== null) ?? null;
};
/** 分页右键菜单里点一个模块直接加上（输出 38）：一次写入、一条修订，带菜单打开时的版本。成功后切到它的分页。 */
const addComponent = async (type: string): Promise<void> => {
    const ops: EntryOp[] = [{op: "component", entry: props.id, type, action: "add"}];
    if (await runEntries(ops, port.t(text("entry.groupAdded", {name: typeLabel(type)})), "creative", "menu", alreadyAddedIn(ops))) followAdded([type]);
};
// 条目属性：打开时按 id 读一次原始条目（种类、上级、出场不在条目读取里），确认时只带改了的几项（`place`）。
/** 条目选择器的查找（`findEntries`）；`kinds` 是引用字段声明的 `targets`，空的不筛。 */
const candidateOf = (item: FoundEntry) => foundCandidate(item, {alias: (alias) => port.t(text("entryPicker.alias", {alias})), unappeared: port.t(text("entries.unappeared"))});
const finderFor = (kinds: readonly string[]) => (query: string) => props.client.call("findEntries", {query, position: position.value, limit: 20, ...(kinds.length === 0 ? {} : {kinds: [...kinds]})}).then((found) => (found.ok ? {ok: true as const, items: found.value.items.map(candidateOf)} : {ok: false as const, reason: port.t(failureText(found.failure).text)}));
const finder = finderFor([]);
const parentFind = useEntryFind(() => finder);
const sameAsFind = useEntryFind(() => finder);
// 确认条里引用字段的选择器：按字段声明的 `targets` 筛；当前值的名字按 id 读一次条目。
const refFind = useEntryFind(() => finderFor(edit.bar.value?.targets ?? []));
const refId = computed(() => (edit.bar.value?.kind === "ref" && typeof edit.bar.value.value === "string" ? edit.bar.value.value : null));
const refRead = useWorldRead(world, "entry", () => (refId.value === null ? null : {id: refId.value, position: position.value, mode: "actual" as const}));
const refName = computed(() => refRead.value?.data?.view?.name);
/** 打开条目属性（输出 41）：`focus` 是入口（页头的种类、出场，或分页上的“＋”）。 */
const openProperties = async (focus: PropertiesFocus): Promise<void> => {
    // 已经开着：同一个条目只有一个属性窗口，提到最上，填的东西留着。
    if (propertiesOpen.value && propertiesWindow.value !== null) {
        propertiesWindow.value.raise();
        return;
    }
    actionError.value = "";
    const stored = await props.client.call("object", {ref: {kind: "entry", id: props.id}});
    const raw = stored.ok ? (stored.value.object as Entry | null) : null;
    if (raw === null) {
        actionError.value = port.t(failureText(stored.ok ? {code: "version-conflict"} : stored.failure).text);
        return;
    }
    openDialog();
    propertiesFrom.value = {parent: raw.parent, parentName: entry.value?.ancestors?.at(-1)?.name ?? "", folder: raw.folder, kind: raw.type, order: "keep", appears: raw.appears === undefined || raw.appears === null || raw.appears.kind === "initial" ? null : APPEARS_KEEP, sameAs: raw.sameAs ?? null, sameAsName: entry.value?.sameAs?.name ?? ""};
    propertiesDraft.value = {place: propertiesFrom.value, adding: [], removing: []};
    propertiesFocus.value = focus;
    propertiesOpen.value = true;
};
/**
 * 保存条目属性：左栏改了的几项（`place`）、勾选的增删，一次写入、一条修订（输出 41）。标题按改了什么取：只加模块同右键菜单的写法，
 * 只去掉一个同“去掉某某模块”，别的都写“改某某的条目属性”。
 */
const confirmProperties = async (): Promise<void> => {
    const draft = propertiesDraft.value;
    const from = propertiesFrom.value;
    if (draft === null || from === null) return;
    const next = draft.place;
    // 出场：选了某一章就按那一章开头现在的换算取点；选“一开始就在”写初值；保持原样不写。
    let appearsPoint: Point | undefined;
    if (next.appears !== from.appears && next.appears !== APPEARS_KEEP) {
        if (next.appears === null) appearsPoint = {kind: "initial"};
        else {
            const resolved = await chapterStartPoint(props.client.call, next.appears);
            if (!resolved.ok) {
                actionError.value = port.t(failureText(resolved.failure).text);
                return;
            }
            appearsPoint = resolved.value;
        }
    }
    // 种类、分组按去掉首尾空白比、写（内核存的是 trim 过的）：只多了一个空格不算改。
    const place: Extract<EntryOp, {op: "place"}> = {
        op: "place",
        entry: props.id,
        ...(next.parent === from.parent ? {} : {parent: next.parent}),
        ...(next.folder.trim() === from.folder.trim() ? {} : {folder: next.folder.trim()}),
        ...(next.kind.trim() === from.kind.trim() ? {} : {kind: next.kind.trim()}),
        ...(next.order === "first" ? {after: null} : {}),
        ...(appearsPoint === undefined ? {} : {appears: appearsPoint}),
        ...(next.sameAs === from.sameAs ? {} : {sameAs: next.sameAs}),
    };
    const moved = Object.keys(place).length > 2;
    const ops: EntryOp[] = [
        ...(moved ? [place] : []),
        ...draft.removing.map((type): EntryOp => ({op: "component", entry: props.id, type, action: "remove"})),
        ...draft.adding.map((type): EntryOp => ({op: "component", entry: props.id, type, action: "add"})),
    ];
    if (ops.length === 0) {
        propertiesOpen.value = false;
        return;
    }
    const name = view.value?.name ?? "";
    const quoted = draft.adding.map((type) => `“${typeLabel(type)}”`);
    const title = moved || (draft.adding.length > 0 && draft.removing.length > 0)
        ? text("properties.saved", {name})
        : draft.removing.length === 1 && draft.adding.length === 0
          ? text("entry.groupRemoved", {name: typeLabel(draft.removing[0]!)})
          : draft.adding.length === 1 && draft.removing.length === 0
            ? text("entry.groupAdded", {name: typeLabel(draft.adding[0]!)})
            : draft.adding.length > 0
              ? text("entry.groupsAdded", {names: new Intl.ListFormat(port.locale.value, {type: "conjunction"}).format(quoted)})
              : text("properties.saved", {name});
    // 选着的分页要被去掉：在写入之前看（写完以后条目重读，那个命名空间就不在了）。
    const removedHere = dataNamespace.value !== null && draft.removing.includes(view.value?.namespaces[dataNamespace.value]?.type ?? "");
    if (!(await runEntries(ops, port.t(title), "creative", "dialog", alreadyAddedIn(ops)))) return;
    propertiesOpen.value = false;
    // 选着的分页被去掉了：回到第一个分页；加了模块：切到第一个新加的。
    if (removedHere) state.tab = null;
    if (draft.adding.length > 0) followAdded(draft.adding);
};

/* ---------- 列表的元素（canon.revisions 输出 25 的 listAdd、listRemove 与元素子字段的 set） ---------- */

interface ElementDraft {
    readonly mode: "add" | "edit";
    readonly namespace: string;
    readonly field: string;
    /** 人物空态分页首次添加时原子启用/恢复的目标模块类型 id。 */
    readonly enableType?: string;
    readonly element?: string;
    readonly keyed: boolean;
    readonly key: string | null;
    readonly keyName: string;
    readonly label: string;
    readonly values: Readonly<Record<string, unknown>>;
    readonly original: Readonly<Record<string, unknown>>;
    /** 作者动过的子字段。加一项时没动过的写未知：布尔的输入画不出“未知”，缺省画成“否”，不能当成填了“否”。 */
    readonly touched: readonly string[];
    readonly originalLabel: string;
    readonly intent: EditIntent;
}
const elementDraft = shallowRef<ElementDraft | null>(null);
/** 改一项时引用子字段当前值的名字（子字段 id 到名字），打开时按 id 读。 */
const elementRefNames = shallowRef<Readonly<Record<string, string>>>({});
let elementOpens = 0;
const elementOpen = shallowRef(false);
const elementWindow = shallowRef<{raise(): void; confirmDiscard(): Promise<boolean>} | null>(null);
/**
 * 元素窗口里有没有没保存的改动：键、名字或某个子字段与打开时不一样（加一项时键与名字的原值是空的）。意图只是这次写的方式，不算。
 */
const elementDirty = computed(() => {
    const draft = elementDraft.value;
    if (draft === null) return false;
    return (draft.mode === "add" && draft.key !== null) || draft.label !== draft.originalLabel || elementFields.value.some((field) => JSON.stringify(draft.values[field.id]) !== JSON.stringify(draft.original[field.id]));
});
const listDeclaration = (namespace: string, field: string, enableType?: string): FieldDeclaration | undefined => {
    const live = entry.value?.declarations?.[namespace]?.find((item) => item.id === field);
    if (live !== undefined) return live;
    const component = enableType === undefined ? componentsRead.value?.data?.items.find((item) => item.namespace === namespace) : registeredType(enableType);
    return component?.fields.find((item) => item.id === field);
};
const intentsHere = (): EditIntent[] => (position.value.kind === "initial" || elementDraft.value?.enableType !== undefined ? ["creative"] : ["creative", "story"]);
const elementFields = computed<ElementField[]>(() => {
    const draft = elementDraft.value;
    const declaration = draft === null ? undefined : listDeclaration(draft.namespace, draft.field, draft.enableType);
    return (declaration?.item ?? []).map((sub) => {
        const kind = kindOf(sub);
        // 有建议值的文字：候选是它的建议值（输入框里照样能写别的）。
        const options = kind === "suggest" ? sub.suggestions : sub.options;
        return {id: sub.id, label: sub.label, kind, ...(options === undefined ? {} : {options}), ...(sub.unit === undefined ? {} : {unit: sub.unit}), ...(sub.precision === "semantic" ? {semantic: true} : {})};
    });
});
// 以条目为键的列表选“指向的条目”、引用子字段选条目：各按自己的 `targets` 查。
const keyFind = useEntryFind(() => finderFor(elementDraft.value === null ? [] : listDeclaration(elementDraft.value.namespace, elementDraft.value.field, elementDraft.value.enableType)?.targets ?? []));
const elementRefField = shallowRef<string | null>(null);
const elementRefFind = useEntryFind(() => {
    const draft = elementDraft.value;
    const sub = draft === null ? undefined : listDeclaration(draft.namespace, draft.field, draft.enableType)?.item?.find((item) => item.id === elementRefField.value);
    return finderFor(sub?.targets ?? []);
});
const openElement = async (namespace: string, field: string, element?: string, enableType?: string): Promise<void> => {
    const declaration = listDeclaration(namespace, field, enableType);
    if (declaration?.kind !== "list") return;
    const shown = elementDraft.value;
    // 同一时刻只有一个元素窗口：开着的就是这一项，提到最上；是另一项，先问放弃不放弃没保存的改动（没改动直接换）。
    if (elementOpen.value && shown !== null) {
        elementWindow.value?.raise();
        if (shown.namespace === namespace && shown.field === field && shown.element === element && shown.enableType === enableType) return;
        if (!(await (elementWindow.value?.confirmDiscard() ?? Promise.resolve(true)))) return;
    }
    const items = (view.value?.namespaces[namespace]?.fields[field]?.value ?? []) as Array<Record<string, unknown>>;
    const item = element === undefined ? undefined : items.find((candidate) => String(candidate.id) === element);
    const values = Object.fromEntries((declaration.item ?? []).map((sub) => [sub.id, draftText(item === undefined ? undefined : {value: item[sub.id] ?? null}, kindOf(sub))]));
    const label = typeof item?.label === "string" ? item.label : "";
    openDialog();
    // 以条目为键的一项没有 label，选择器里显示与列表行同样的文字。
    elementDraft.value = {mode: element === undefined ? "add" : "edit", namespace, field, ...(enableType === undefined ? {} : {enableType}), ...(element === undefined ? {} : {element}), keyed: declaration.keyedBy === "ref", key: element ?? null, keyName: item === undefined ? "" : displayText([item]), label, values, original: values, touched: [], originalLabel: label, intent: "creative"};
    elementOpen.value = true;
    const opened = ++elementOpens;
    elementRefNames.value = {};
    const refs = (declaration.item ?? []).flatMap((sub) => (kindOf(sub) === "ref" && typeof values[sub.id] === "string" && values[sub.id] !== "" ? [[sub.id, values[sub.id] as string] as const] : []));
    void Promise.all(refs.map(async ([sub, id]) => {
        const read = await props.client.call("entry", {id, position: position.value, mode: "actual"});
        return [sub, read.ok ? read.value.view?.name : undefined] as const;
    })).then((names) => {
        if (opened === elementOpens) elementRefNames.value = Object.fromEntries(names.filter((pair): pair is readonly [string, string] => pair[1] !== undefined));
    });
};
/** 填的值换成字段的值：空的是未知（null）；数填得不成形时为 undefined。 */
const elementValue = (value: unknown, kind: ElementField["kind"]): unknown => (value === "" || value === null ? null : parsed(value, kind));
const confirmElement = async (): Promise<void> => {
    const draft = elementDraft.value;
    if (draft === null) return;
    const list = `${draft.namespace}.${draft.field}`;
    const fieldLabel = listDeclaration(draft.namespace, draft.field, draft.enableType)?.label ?? draft.field;
    const name = view.value?.name ?? "";
    let ops: EntryOp[];
    if (draft.mode === "add") {
        const element: Record<string, unknown> = {};
        for (const field of elementFields.value) {
            const value = draft.touched.includes(field.id) ? elementValue(draft.values[field.id], field.kind) : null;
            if (value === undefined) {
                dialogError.value = port.t(text("list.badValue", {field: field.label}));
                return;
            }
            element[field.id] = value;
        }
        if (draft.keyed) {
            if (draft.key === null) {
                dialogError.value = port.t(text("list.needKey"));
                return;
            }
            element.id = draft.key;
        } else {
            if (draft.label.trim() === "") {
                dialogError.value = port.t(text("list.needLabel"));
                return;
            }
            element.label = draft.label.trim();
        }
        if (draft.enableType !== undefined) {
            const wasRemoved = (view.value?.removedComponents ?? []).some((item) => item.type === draft.enableType);
            if (wasRemoved) {
                ops = [
                    {op: "component", entry: props.id, action: "add", type: draft.enableType},
                    {op: "listAdd", at: {entry: props.id, path: list}, element},
                ];
            } else {
                ops = [{op: "component", entry: props.id, action: "add", type: draft.enableType, fields: {[draft.field]: [element]}}];
            }
        } else {
            ops = [{op: "listAdd", at: {entry: props.id, path: list}, element}];
        }
    } else {
        ops = [];
        for (const field of elementFields.value) {
            if (JSON.stringify(draft.values[field.id]) === JSON.stringify(draft.original[field.id])) continue;
            const value = elementValue(draft.values[field.id], field.kind);
            if (value === undefined) {
                dialogError.value = port.t(text("list.badValue", {field: field.label}));
                return;
            }
            if (field.semantic && draft.intent === "story") {
                const noteText = typeof value === "string" ? value.trim() : "";
                if (noteText !== "") ops.push({op: "note", at: {entry: props.id, path: `${list}[${draft.element!}].${field.id}`}, text: noteText});
            } else {
                ops.push({op: "set", at: {entry: props.id, path: `${list}[${draft.element!}].${field.id}`}, value});
            }
        }
        if (!draft.keyed && draft.label.trim() !== draft.originalLabel) ops.push({op: "set", at: {entry: props.id, path: `${list}[${draft.element!}].label`}, value: draft.label.trim()});
        if (ops.length === 0) {
            elementOpen.value = false;
            return;
        }
    }
    const title = port.t(text(draft.mode === "add" ? "list.added" : "list.edited", {name, field: fieldLabel}));
    const intent: EditIntent = draft.enableType !== undefined ? "creative" : draft.intent;
    if (await runEntries(ops, title, intent)) {
        elementOpen.value = false;
        if (draft.enableType !== undefined) state.tab = `${DATA}${draft.namespace}`;
    }
};
// 去掉一项：先确认，可选意图。来自某章变更的一项按“改设定”去不掉（element-from-change），原因写在确认框里，改选“剧情里变了”再去。
const removeElementDraft = shallowRef<{readonly namespace: string; readonly field: string; readonly element: string; readonly item: string; readonly intent: EditIntent} | null>(null);
/** 确认框开着没有；草稿等收起的动画结束（`closed`）才清，标题在动画里不先变空。 */
const removeElementOpen = shallowRef(false);
const openRemoveElement = (namespace: string, field: string, element: string): void => {
    const items = (view.value?.namespaces[namespace]?.fields[field]?.value ?? []) as Array<Record<string, unknown>>;
    const item = items.find((candidate) => String(candidate.id) === element);
    openDialog();
    removeElementDraft.value = {namespace, field, element, item: item === undefined ? element : displayText([item]), intent: intentsHere()[0]!};
    removeElementOpen.value = true;
};
/** 确认框的 `run`：成功 resolve `null` 关掉框，被内核拒收的原因（例如来自某章变更的一项要改选“剧情里变了”）写在框里。 */
const runRemoveElement = async (): Promise<string | null> => {
    const draft = removeElementDraft.value;
    if (draft === null) return null;
    const title = port.t(text("list.removed", {name: view.value?.name ?? "", field: listDeclaration(draft.namespace, draft.field)?.label ?? draft.field, item: draft.item}));
    return writeEntries([{op: "listRemove", at: {entry: props.id, path: `${draft.namespace}.${draft.field}[${draft.element}]`}}], title, draft.intent);
};

/* ---------- 主文字（输出 39、44 到 46）：整篇的编辑在 `text-tab.ts`，这里只接线 ---------- */

const textTab = useTextTab({
    entry: props.id,
    session: props.draft,
    world,
    call: props.client.call,
    name: () => view.value?.name ?? "",
    position: () => position.value,
    // 条目已删除时稿还在（能看、能放弃），提交不可用：恢复以后才能发。
    blocked: () => (view.value?.deleted === true ? text("textEdit.blockedDeleted") : editBlocked.value === null ? "" : port.t(editBlocked.value)),
    notices: props.notices,
    text,
    translate: (value) => port.t(value),
});
// 稿在别处的标签里就有了（刷新以后）：这一页挂上时去读。
void props.draft.load();

/* ---------- 编辑版式（模块分页的版式稿，layout-tab.ts 管提交与结局，这里只接线） ---------- */

/** 恢复默认版式在途：这期间版式稿不提交（两条写会互相拦下，作者看到莫名的冲突或“刚在别处改过”）。 */
const restoring = shallowRef(false);
const layoutTab = useLayoutTab({
    session: props.layoutDraft,
    world,
    name: () => view.value?.name ?? "",
    label: (namespace) => typeLabel(view.value?.namespaces[namespace]?.type ?? namespace),
    // 版式不随剧情变：按计划看着也能改版式，只有世界只读、别人独占、断开、条目已删除时不能。
    blocked: () => (view.value?.deleted === true ? text("textEdit.blockedDeleted") : blocked.value !== null ? port.t(blocked.value) : restoring.value ? text("layoutEdit.restoring") : ""),
    notices: props.notices,
    text,
    translate: (value) => port.t(value),
});
void props.layoutDraft.load();
/** 在编辑这个模块分页的版式：稿是这个模块的，并且在用户视图。 */
const layoutEditing = computed(() => dataNamespace.value !== null && dataLook.value === "card" && layoutTab.namespace.value === dataNamespace.value);
/** 版式稿所在的模块在别处被去掉、条目被删：分页没了，页头下面写一行带“放弃”。 */
const layoutOrphan = computed(() => {
    const draft = props.layoutDraft.state;
    if (draft.draft === null || (draft.blocker !== "component-missing" && draft.blocker !== "deleted" && draft.blocker !== "entry-missing")) return null;
    return text(draft.blocker === "deleted" ? "layoutEdit.orphanDeleted" : "layoutEdit.orphan", {module: typeLabel(draft.draft.type)});
});
// 版式稿的模块不在这一页读到的模块里了（别处去掉了、条目删了，或这个位置上还没启用）：让会话重读一次版式源文字（不看位置），
// 真没了时它记下原因（`blocker`），上面那一行才出来。反过来，条目恢复了、模块加回来了而会话还记着原因：同样重读一次，让它收起。
watch(() => [layoutTab.namespace.value, view.value?.namespaces, view.value?.deleted, props.layoutDraft.state.blocker] as const, ([namespace, namespaces, deleted, blocker]) => {
    if (namespace === null || namespaces === undefined) return;
    const gone = deleted === true || !Object.hasOwn(namespaces, namespace);
    if (gone || blocker === "deleted" || blocker === "component-missing") void props.layoutDraft.reload();
});
/** 孤儿稿的“放弃”：有改动时先问（模块可以加回来，改动只在这份稿里）。 */
const orphanDiscardOpen = shallowRef(false);
const discardOrphan = (): void => {
    if (layoutTab.dirty.value) orphanDiscardOpen.value = true;
    else void layoutTab.leave();
};
const confirmOrphanDiscard = (): void => {
    orphanDiscardOpen.value = false;
    void layoutTab.leave();
};
const layoutStartError = shallowRef("");
const layoutEditorRef = shallowRef<{focus(): void} | null>(null);
/** 进编辑版式后把焦点给输入框、离开后还给“编辑版式”：按钮在进去时卸载了，不接着管焦点就落到 body 上。都等进场结束再给。 */
let layoutFocus: "editor" | "button" | null = null;
const startLayout = async (): Promise<void> => {
    const namespace = dataNamespace.value;
    if (namespace === null) return;
    layoutStartError.value = await layoutTab.start(namespace);
    layoutFocus = layoutStartError.value === "" ? "editor" : null;
};
watch(() => layoutEditing.value, (now, before) => {
    if (before && !now) layoutFocus = "button";
});
const focusLayout = (element: Element): void => {
    if (layoutFocus === "editor") layoutEditorRef.value?.focus();
    // 退出版式编辑回到有内容的阅读态时焦点回 `[data-layout-more]`；空版式回独立 `[data-layout-edit]` 按钮（输出 55）。
    else if (layoutFocus === "button" && (document.activeElement === null || document.activeElement === document.body)) {
        const target = layoutEmpty.value ? "[data-layout-edit]" : "[data-layout-more]";
        element.parentElement?.querySelector<HTMLElement>(target)?.focus();
    }
    layoutFocus = null;
};
watch(dataNamespace, () => {
    layoutStartError.value = "";
});
/** 版式编辑视图的事件：同主文字的编辑视图。 */
const layoutEditorOn = {
    update: layoutTab.update,
    blur: () => layoutTab.flush(),
    submit: () => void layoutTab.submit(),
    discard: () => void layoutTab.leave(),
    cancel: () => void layoutTab.leave(),
    takeOver: () => void layoutTab.takeOver(),
    // 换成别的窗口的稿：那份可能是另一个模块的，页面跟着切到它的分页（版式稿按条目一份）。
    adopt: async () => {
        await layoutTab.adopt();
        const namespace = layoutTab.namespace.value;
        if (namespace !== null && namespace !== dataNamespace.value) state.tab = `${DATA}${namespace}`;
    },
    retry: () => void layoutTab.retry(),
    "update:mode": (value: "rich" | "source") => (state.textMode = value),
    "update:showBranches": (value: boolean) => (state.showBranches = value),
};
/** 富文本里版式的值：同主文字，按这一页的位置渲染作者的版式；没登记的标签按版式的基线查（`layoutPreview`）。 */
const layoutValuesWanted = computed(() => state.textMode === "rich" && layoutEditing.value && view.value?.deleted !== true && !layoutTab.editor.value.frozen);
const layoutValues = useTextValues({
    call: props.client.call,
    input: () => (layoutValuesWanted.value && layoutTab.namespace.value !== null ? {entry: props.id, namespace: layoutTab.namespace.value, source: layoutTab.editor.value.text, position: position.value, mode: mode.value} : null),
    stamp: () => `${String(world.status.value.data?.version ?? "")}|${world.connection.value}`,
});
/**
 * 编辑版式的富文本照用户视图画（author-ui.md 输出 55）：视图标签拿只读的入口（编辑版式时不能改值），空着的值写字段声明的提示。
 * 只建一份：`layoutRich` 每个按键都重算，换了 `layout` 的引用输入框会整篇重画小块。
 */
const layoutChips: RichLayout = {
    viewContext: (type) => {
        const namespace = namespaceOfType(type);
        return namespace === null ? null : readOnlyContextFor(namespace);
    },
    emptyHint: (path) => {
        const at = path.indexOf(".");
        if (at < 0) return null;
        return entry.value?.declarations?.[path.slice(0, at)]?.find((declaration) => declaration.id === path.slice(at + 1))?.hint ?? null;
    },
};
const layoutRich = computed((): RichContext => ({
    self: props.id,
    fields: richFields.value,
    marks: marks.value,
    values: layoutValues.table.value,
    computing: layoutValuesWanted.value && layoutValues.failure.value === null && layoutTab.editor.value.text.length <= RENDER_SOURCE_MAX,
    find: finder,
    baseline: layoutTab.allowed.value,
    tags: props.tags,
    layout: layoutChips,
}));

/* ---------- 恢复默认版式：不经稿，直接写一次 `source: null` ---------- */

const restoreOpen = shallowRef(false);
/** 恢复默认不可用的原因：已经是默认、版式稿正在提交或等结局、写不了。 */
const restoreBlocked = computed((): string => {
    if (layout.value?.isDefault === true) return port.t(text("layoutEdit.isDefault"));
    if (layoutEditing.value && props.layoutDraft.state.phase !== "idle") return port.t(text("layoutEdit.submitting"));
    return layoutTab.editor.value.submitBlocked;
});
/** 确认框的 `run`：成功 resolve `null` 关掉框，不能恢复的原因交回写在框里。 */
const restoreLayout = async (): Promise<string | null> => {
    const [namespace, seen] = [dataNamespace.value, layout.value];
    const type = namespace === null ? undefined : view.value?.namespaces[namespace]?.type;
    if (namespace === null || seen === null || type === undefined || restoring.value) return null;
    restoring.value = true;
    const title = port.t(text("layoutEdit.restored", {name: view.value?.name ?? "", module: typeLabel(type)}));
    const send = (stamp: {readonly version: number; readonly input: string}) => world.write("editEntries", {input: {requestId: `layout-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", title, baseVersion: stamp.version, readStamp: stamp, intent: "creative", ops: [{op: "layout", entry: props.id, type, source: null}]}});
    /** 现在的版式源文字；读不出来时为 null。 */
    const current = async () => {
        const read = await props.client.call("layoutSource", {entry: props.id, namespace});
        return read.ok && read.value !== null && !("unavailable" in read.value) ? read.value : null;
    };
    try {
        let result = await send({version: seen.version, input: seen.inputDigest});
        // 世界变了：版式没变才带新的读取戳再发一次；变了就停下，作者看过新内容再点（不盖掉别处刚写的版式）。
        if (!result.ok && result.failure.code === "stale-read") {
            const now = await current();
            if (now === null || now.source !== seen.source) {
                return port.t(text("layoutEdit.changedElsewhere"));
            }
            result = await send({version: now.version, input: now.inputDigest});
        }
        if (!result.ok) {
            // 回执丢了：不自动重发（换了请求 id 会多发一次），读一次看结果。
            // 世界客户端查过结局、说没发布（`write-failed` 带 `after`）：那次查询可能早于原请求落盘，同样按结局不明读一次。
            if (result.failure.code === "unknown-outcome" || result.failure.code === "write-unknown" || (result.failure.code === "write-failed" && "after" in result.failure)) {
                const now = await current();
                if (now?.isDefault !== true) {
                    return port.t(text("layoutEdit.restoreUnknown"));
                }
            } else {
                return port.t(failureText(result.failure).text);
            }
        } else props.notices.show({revision: result.value.revision, title});
        // 这个模块的版式稿作废：版式已经回到默认。
        if (layoutTab.namespace.value === namespace) await layoutTab.leave();
        return null;
    } finally {
        restoring.value = false;
    }
};
const layoutMenu = computed(() => {
    const editReason = layoutTab.editor.value.submitBlocked;
    return [
        ...(layoutEditing.value ? [] : [{id: "edit", label: port.t(text("layoutEdit.edit")), disabled: editReason !== "", ...(editReason === "" ? {} : {title: editReason})}]),
        {id: "restore", label: port.t(text("layoutEdit.restore")), disabled: restoreBlocked.value !== "", ...(restoreBlocked.value === "" ? {} : {title: restoreBlocked.value})},
    ];
});
const onLayoutMenu = (id: string): void => {
    if (id === "edit") void startLayout();
    else if (id === "restore") openRestore();
};
const openRestore = (): void => {
    restoreOpen.value = true;
};
/** 版式画出来没有内容（删空了）：分页画空态，带“编辑版式”与“恢复默认版式”。 */
const layoutEmpty = computed(() => layout.value !== null && layoutBlocks.value.length === 0);
/* ---------- 富文本里小块的值（输出 48） ---------- */

/** 在富文本里编辑：要小块的值。已删除的条目只列稿；读不出块时（`frozen`）没有可算的。 */
const valuesWanted = computed(() => state.textMode === "rich" && tab.value === "text" && textTab.editing.value && view.value?.deleted !== true && !textTab.editor.value.frozen);
const textValues = useTextValues({
    call: props.client.call,
    input: () => (valuesWanted.value ? {entry: props.id, source: textTab.editor.value.text, position: position.value, mode: mode.value} : null),
    // 世界变了（别处改了字段的值、条目的名字）或重新连上：重读。
    stamp: () => `${String(world.status.value.data?.version ?? "")}|${world.connection.value}`,
});
/** 存下的那一版主文字（阅读视图读到的各块，用一个空行连起来，同开始编辑时的整篇）。 */
const savedText = computed(() => blocks.value.map((block) => ("source" in block ? block.source : block.text)).join("\n\n"));
/** 存下的那一版里没登记的标签：写入前的检查与源文字的检查放行它们。 */
const richBaseline = computed(() => baselineOf(savedText.value));
/** 本条目的字段与这一页位置上的值：刚插进来的取值马上显示。引用要稳定（富文本按它整篇重对值），单独一个 computed。 */
const richFields = computed((): EntryField[] => namespaces.value.flatMap((namespace) => {
    const group = typeLabel(view.value?.namespaces[namespace]?.type ?? "");
    return (entry.value?.declarations?.[namespace] ?? []).map((declaration) => {
        const value = view.value?.namespaces[namespace]?.fields[declaration.id]?.value;
        return {path: `${namespace}.${declaration.id}`, label: declaration.label, group, display: value === null || value === undefined ? null : fieldValueText(value, declaration, text, entry.value?.refNames)};
    });
}));
/**
 * 值表：算回来的那一份；还没回来时，刚点“编辑”、稿与阅读视图读到的那一块相同，就用阅读视图手里的值当初值，不先画“计算中”。
 */
const richValues = computed((): TextValueTable | null => {
    if (textValues.table.value !== null) return textValues.table.value;
    const only = blocks.value.length === 1 ? blocks.value[0] : undefined;
    return only !== undefined && "values" in only && only.source === textTab.editor.value.text ? {source: only.source, values: only.values} : null;
});
const richContext = computed((): RichContext => ({
    self: props.id,
    fields: richFields.value,
    marks: marks.value,
    values: richValues.value,
    // 不请求值（冻结稿、已删除的条目）时没有值在路上：没有值的小块画“没有算”，不画“计算中”。
    computing: valuesWanted.value && textValues.failure.value === null && textTab.editor.value.text.length <= RENDER_SOURCE_MAX,
    find: finder,
    baseline: richBaseline.value,
    tags: props.tags,
}));

const editorRef = shallowRef<{focus(): void} | null>(null);
/** 点“编辑”进去以后焦点进输入框：阅读视图先退场、编辑视图才挂上，等进场结束再给。只管这一次点击：没进去就不留着。 */
let focusFirst = false;
const startEditing = async (): Promise<void> => {
    actionError.value = "";
    const failed = await textTab.start();
    focusFirst = failed === "";
    // 没进去（读不出块、这个条目不能整篇改）：人还在阅读视图，原因写在那里。
    actionError.value = failed;
};
/** 编辑视图的事件：文字分页里与“已删除”下面是同一个编辑视图，接法只写一处。 */
const editorOn = {
    update: textTab.update,
    blur: () => textTab.flush(),
    submit: () => void textTab.submit(),
    discard: () => void textTab.leave(),
    cancel: () => void textTab.leave(),
    takeOver: () => void textTab.takeOver(),
    adopt: () => void textTab.adopt(),
    retry: () => void textTab.retry(),
    "update:mode": (value: "rich" | "source") => (state.textMode = value),
    "update:showBranches": (value: boolean) => (state.showBranches = value),
};
const focusEditor = (): void => {
    if (focusFirst) editorRef.value?.focus();
    focusFirst = false;
};
/** “插入”里列的写法：本条目各模块的字段，写成“模块 · 字段”。 */
const inserts = computed((): InsertItem[] => namespaces.value.flatMap((namespace) => {
    const group = typeLabel(view.value?.namespaces[namespace]?.type ?? "");
    return (entry.value?.declarations?.[namespace] ?? []).map((field) => ({label: `${group} · ${field.label}`, snippet: `<V of="${namespace}.${field.id}" />`}));
}));
/** 版式里的“插入”：这个模块的字段按声明的顺序排在前面、只写字段名，别的模块的接在后面。 */
const layoutInserts = computed((): InsertItem[] => {
    const own = dataNamespace.value;
    if (own === null) return inserts.value;
    const mine = (entry.value?.declarations?.[own] ?? []).map((field) => ({label: field.label, snippet: `<V of="${own}.${field.id}" />`}));
    return [...mine, ...inserts.value.filter((item) => !item.snippet.startsWith(`<V of="${own}.`))];
});
// 页面转入后台（切标签、最小化、关窗之前）：把还没写下去的稿写进暂存。
const onHidden = (): void => {
    if (document.visibilityState !== "hidden") return;
    textTab.flush();
    layoutTab.flush();
};
/**
 * 保存命令（Ctrl+S）：在文字分页上只提交主文字，在版式稿那个模块的分页上只提交版式，别处提交这个条目所有的稿。没有稿时什么也
 * 不发（两边的 `submit` 没有稿、没有改动时直接返回）。
 */
const commitAll = async (): Promise<void> => {
    if (tab.value === "text") return textTab.submit();
    if (layoutEditing.value) return layoutTab.submit();
    await textTab.submit();
    await layoutTab.submit();
};
onMounted(() => {
    document.addEventListener("visibilitychange", onHidden);
    props.onCommitReady(commitAll);
});
onBeforeUnmount(() => {
    document.removeEventListener("visibilitychange", onHidden);
    textTab.flush();
    layoutTab.flush();
    props.onCommitReady(null);
});
// 去掉当前数据分页这个模块：先确认，数据留着。
const removeOpen = shallowRef(false);
const removableGroup = computed(() => (dataNamespace.value === null ? "" : typeLabel(view.value?.namespaces[dataNamespace.value]?.type ?? "")));
/** 确认框的 `run`：成功 resolve `null` 关掉框，失败交回原因。 */
const runRemove = async (): Promise<string | null> => {
    const namespace = dataNamespace.value;
    const type = namespace === null ? undefined : view.value?.namespaces[namespace]?.type;
    if (type === undefined) return null;
    const failed = await writeEntries([{op: "component", entry: props.id, type, action: "remove"}], port.t(text("entry.groupRemoved", {name: typeLabel(type)})));
    // 去掉的分页没了：回到第一个分页。
    if (failed === null) state.tab = null;
    return failed;
};

/* ---------- 数据分页 ---------- */

// 每个命名空间一份 context，换位置、世界变了以后同一个对象给出新的值；分页的状态在标签上（`state.views`）。
const contexts = new Map<string, ComponentViewContext>();
watch(namespaces, (list) => {
    for (const namespace of list) state.views[namespace] ??= {};
}, {immediate: true});
/**
 * 专门界面的写入（`context.fieldAdd` 这些、`addComponent`）：原因交回界面自己写，不写到页头或对话框里。草稿所在的字段被去掉或
 * 改名时清掉草稿（输出 51）。
 */
const viewWrite = async (ops: EntryOp[], title: Text): Promise<ViewWriteResult> => {
    if (editBlocked.value !== null) return {ok: false, reason: editBlocked.value};
    const titleText = port.t(title);
    const result = await world.write("editEntries", {input: {requestId: `view-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", baseVersion: version(), title: titleText, intent: "creative", position: position.value, ops}});
    if (!result.ok) return {ok: false, reason: failureText(result.failure).text};
    props.notices.show({revision: result.value.revision, title: titleText});
    return {ok: true};
};
const fieldLabel = (namespace: string, field: string): string => entry.value?.declarations?.[namespace]?.find((item) => item.id === field)?.label ?? entry.value?.removedFields?.[namespace]?.find((item) => item.id === field)?.label ?? field;
const dropDraftOn = (namespace: string, field: string): void => {
    if (state.edit?.path === `${namespace}.${field}`) state.edit = null;
};
// 草稿改的是列表一项的子字段、那一项在别处被去掉了：读到了条目却找不到它的声明，清掉这份草稿，不让编辑器退成没有种类的文字输入
// （同字段被去掉时，输出 51）。条目还没读到时不判断，免得切回来时把还在的草稿清掉。
watch(() => {
    const path = state.edit?.path;
    return path !== undefined && path.includes("[") && view.value !== null && view.value !== undefined && fieldAt(path).declaration === undefined;
}, (gone) => {
    if (gone) state.edit = null;
});
/** 同一条目上别的模块的只读视图（`context.other` 的 `present`），每个命名空间一个。 */
const peers = new Map<string, ComponentPeer>();
const peerFor = (namespace: string): ComponentPeer => {
    let found = peers.get(namespace);
    if (found === undefined) {
        found = {
            namespace,
            get fields() { return view.value?.namespaces[namespace]?.fields ?? {}; },
            get declarations() { return entry.value?.declarations?.[namespace] ?? []; },
        };
        peers.set(namespace, found);
    }
    return found;
};
/** `context.other`：只认这个模块的视图标签在声明里 `uses` 列了的类型（tags.md 的视图标签；登记表还没读到时都算没列）。 */
const otherFor = (namespace: string, type: string): OtherComponent => {
    const own = view.value?.namespaces[namespace]?.type;
    const uses = [...(props.tags?.registry()?.byName.values() ?? [])].filter((tag) => tag.declaration.component === own).flatMap((tag) => tag.declaration.uses ?? []);
    if (!uses.includes(type)) return {status: "absent"};
    const present = Object.entries(view.value?.namespaces ?? {}).find(([, data]) => data.type === type)?.[0];
    if (present !== undefined) return {status: "present", peer: peerFor(present)};
    const registered = componentsRead.value?.data?.items.find((item) => item.id === type);
    const later = registered === undefined ? undefined : view.value?.upcoming.find((item) => item.namespace === registered.namespace);
    if (later !== undefined) return {status: "later", from: place(later.from.change)};
    if ((view.value?.removedComponents ?? []).some((item) => item.type === type)) return {status: "removed"};
    if (componentsRead.value?.data !== undefined && registered === undefined) return {status: "unavailable"};
    return {status: "absent"};
};
/**
 * 打开一项的就地改。同一项已经开着时只把焦点放回它的输入框，不重开：重开会换掉写了一半的草稿，成段的文字开着时原文还在、
 * 点得到（输出 51）。带着值打开的（“换上”某一套）照旧重开。
 */
/**
 * 这一页挂着的就地改编辑器（按路径）：编辑器传送到 body 里，从页面里找不到；同一个条目开在两页、都在改同一项时，要找自己这页的。
 */
const inlineEditorElements = new Map<string, HTMLElement>();
/** 成段文字的编辑浮层至少要这么高才好用（几行输入、意图一行与按钮）。 */
const PASSAGE_ROOM = 240;
/**
 * 成段文字的编辑浮层贴着什么定位（输出 51）：原文下方或上方腾得出 `PASSAGE_ROOM` 时贴整段原文；原文太长、上下都腾不出时，改贴原文
 * 露在窗口里的第一行，浮层盖住后面几行（原文这时本来就看不全）。浮层跟着滚动重算，每次按当时露出来的那一段算。露出来的那一段是
 * 条目页所在滚动区去掉吸顶页头（`--entry-page-sticky-top`）以后的部分；滚动区在挂上时找一次。
 */
const passageReference = (anchor: HTMLElement): PopoverReference => {
    const page = anchor.closest<HTMLElement>("[data-entry-page]");
    let scroller: HTMLElement | null = null;
    for (let element = page?.parentElement ?? null; element !== null && scroller === null; element = element.parentElement) {
        const overflow = getComputedStyle(element).overflowY;
        if (overflow === "auto" || overflow === "scroll") scroller = element;
    }
    return {
        contextElement: anchor,
        getBoundingClientRect: () => {
            const rect = anchor.getBoundingClientRect();
            const box = scroller?.getBoundingClientRect() ?? {top: 0, bottom: window.innerHeight};
            const top = box.top + (page === null ? 0 : Number.parseFloat(getComputedStyle(page).getPropertyValue("--entry-page-sticky-top")) || 0);
            if (box.bottom - rect.bottom >= PASSAGE_ROOM || rect.top - top >= PASSAGE_ROOM) return rect;
            const line = Number.parseFloat(getComputedStyle(anchor).lineHeight) || 30;
            return new DOMRect(rect.left, Math.min(Math.max(rect.top, top), Math.max(rect.top, rect.bottom - line)), rect.width, line);
        },
    };
};
const openInline = (path: string, options?: EditOpenOptions): void => {
    // “全部模块”里不在卡片里就地展开（会把下面的卡片推开）：同一份输入改在右侧抽屉里。页头的名字、简介不在卡片里，照旧用浮层（输出 38）。
    if ((comparing.value || tab.value === ALL) && HEAD_FIELDS[path] === undefined) {
        edit.open(path, {...(options?.value === undefined ? {} : {value: options.value}), ...(options?.intent === undefined ? {} : {intent: options.intent})});
        return;
    }
    if (options?.inline === true && options.value === undefined && state.edit?.inline === true && state.edit.path === path) {
        inlineEditorElements.get(path)?.querySelector<HTMLElement>("textarea, input")?.focus();
        return;
    }
    edit.open(path, options);
};
/** 就地改的编辑器（`context.FieldEditor`）与值的细节（`context.FieldDetail`），每个命名空间各一个组件定义。 */
const fieldEditors = new Map<string, Component<FieldEditorProps>>();
const fieldEditorOf = (namespace: string): Component<FieldEditorProps> => {
    let found = fieldEditors.get(namespace);
    if (found === undefined) {
        found = defineComponent({
            name: "CanonFieldEditor",
            props: {
                path: {type: String, required: true},
                layout: {type: String as PropType<"popover" | "block">, default: "popover"},
                suggestions: {type: Array as PropType<readonly string[]>, default: undefined},
                anchor: {type: Object as PropType<object | null>, default: null},
            },
            setup(inner) {
                const full = (): string => `${namespace}.${inner.path}`;
                let release = holdInline(full());
                watch(() => inner.path, () => {
                    release();
                    release = holdInline(full());
                });
                onBeforeUnmount(() => release());
                // 输入法组字中、保存或上传在途时，点外面、Escape 与“取消”都不算放弃（输出 51）：三条路都经 `dismiss`。
                const composing = shallowRef(false);
                const active = computed(() => state.edit?.inline === true && state.edit.path === full() && edit.bar.value !== null);
                const dismiss = (): void => {
                    if (composing.value || edit.bar.value?.saving === true || imagePicking?.uploading === true) return;
                    edit.cancel();
                };
                // 浮层关上以后还要淡出一会（Popover 的退场动画）：这期间照最后那一份画，不让它先塌成一块空的表面。
                const shown = shallowRef<NonNullable<typeof edit.bar.value> | null>(null);
                watch([active, edit.bar], ([on, bar]) => {
                    if (on && bar !== null) shown.value = bar;
                }, {immediate: true});
                /**
                 * 浮层的宽（内容区，不含浮层的内边距），打开时量一次。左缘对齐值的起点，放得下就不往左让、不盖住左边的标签列（输出 51）：
                 * 短项从值的左缘量到条目页的右缘，夹在 16rem 与 22rem 之间；成段的文字与原文同宽，不窄于 22rem、不越过条目页的右缘。
                 * 连下限都放不下时才由避让往左挪。
                 */
                const popoverWidth = shallowRef<number | null>(null);
                const reference = computed(() => (inner.layout === "block" && inner.anchor instanceof HTMLElement ? passageReference(inner.anchor) : null));
                /** 浮层表面两侧的内边距（各 12）与边框（各 1）。 */
                const POPOVER_PADDING = 26;
                watch([active, () => inner.anchor], ([on, anchor]) => {
                    if (!on || !(anchor instanceof HTMLElement)) return;
                    const page = anchor.closest("[data-entry-page]");
                    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
                    const box = anchor.getBoundingClientRect();
                    const room = page === null ? Number.POSITIVE_INFINITY : page.getBoundingClientRect().right - box.left - POPOVER_PADDING;
                    popoverWidth.value = inner.layout === "block" ? Math.max(Math.min(Math.max(box.width, 22 * rem), room), 16 * rem) : Math.min(22 * rem, Math.max(16 * rem, room));
                    // 浮层跟着锚走：锚在滚动区外面时浮层也在窗口外。点开时锚就在眼前，这里不动；切走再回来（输出 7：编辑与填的字还在）
                    // 页面从顶上重新挂上，把锚滚进来，写了一半的编辑跟着回到眼前。
                    anchor.scrollIntoView?.({block: "nearest"});
                }, {immediate: true});
                const content = () => {
                    // 这一处另给了建议值（现在穿的：衣柜里各套的名字）：文字字段用输入框加候选。
                    const given = shown.value!;
                    const suggested = inner.suggestions !== undefined && inner.suggestions.length > 0 && (given.kind === "text" || given.kind === "suggest");
                    const bar = suggested ? {...given, kind: "suggest" as const, options: inner.suggestions!} : given;
                    // 浮层里的短项是单行输入（回车保存）；成段的文字从原文的行数起步。
                    const rows = inner.layout === "popover" ? 1 : bar.kind === "text" ? Math.max(2, String(bar.value ?? "").split("\n").length + 1) : 2;
                    return h("div", {
                        "data-field-editor": full(),
                        ref: (element: unknown) => {
                            if (element instanceof HTMLElement) inlineEditorElements.set(full(), element);
                            else inlineEditorElements.delete(full());
                        },
                        ...(popoverWidth.value !== null ? {style: {width: `${String(popoverWidth.value)}px`}} : {}),
                        onCompositionstart: () => (composing.value = true),
                        onCompositionend: () => (composing.value = false),
                    }, [h(ConfirmBar, {
                        ...bar,
                        variant: "inline",
                        rows,
                        refResults: refFind.results.value,
                        refName: refName.value,
                        onSearchRef: refFind.search,
                        "onUpdate:value": edit.update,
                        "onUpdate:intent": edit.setIntent,
                        "onUpdate:note": edit.setNote,
                        sameName: full() === "entry.name" ? sameName.found.value : null,
                        onOpenSame: (id: string) => {
                            edit.cancel();
                            props.open({kind: "entry", id});
                        },
                        onSave: () => void saveInline(),
                        onRecheck: () => edit.recheck(),
                        onCancel: dismiss,
                    })]);
                };
                return () => {
                    // 图片那一档的浮层高（候选的方格加输入），锚多半是竖长的立绘：放在锚的右边，不上下翻出窗口。别的都在值的下方，
                    // 放不下时由避让翻到上方，不与值重叠。避让以条目页为界：浮层不越出编辑区、盖到旁边的侧栏上（右边一栏的值，浮层自己往左让）。
                    // 成段的文字（输出 51）：原文不动，浮层盖在后面的内容上；内容高度封顶在避让算出的可用高度，保存总在窗口里。点外面不收起
                    // （`update:open(false)` 整个忽略）；Escape 由确认条自己接：组字中不接，接了会 preventDefault，Reka 就不再发关闭。
                    const anchor = inner.anchor as HTMLElement | null;
                    const passage = inner.layout === "block";
                    return h(Popover, {
                        open: active.value && anchor !== null,
                        anchor,
                        reference: reference.value,
                        side: shown.value?.kind === "image" ? "right" : "bottom",
                        align: "start",
                        collisionBoundary: anchor?.closest("[data-entry-page]") ?? null,
                        contentClass: passage ? "canon-sheet-tone max-w-[calc(100vw-32px)] max-h-[var(--reka-popper-available-height)] overflow-y-auto select-text" : "canon-sheet-tone max-w-[calc(100vw-32px)] select-text",
                        "onUpdate:open": (open: boolean) => {
                            if (!open && !passage) dismiss();
                        },
                    }, {default: () => (shown.value !== null ? content() : null)});
                };
            },
        });
        fieldEditors.set(namespace, found);
    }
    return found;
};
/**
 * 名字、简介的就地改（输出 38）：页头的按钮交来锚点，编辑器是命名空间 `entry` 那一个（路径 `entry.name`、`entry.summary`，见
 * `HEAD_FIELDS`），与人物分页的短项同一套浮层。两个编辑器一直挂着，就地改的草稿才认得它们（`inlineHere`），不出页顶的确认条。
 */
const headEditor = fieldEditorOf("entry");
const headAnchors = shallowReactive<{name: HTMLElement | null; summary: HTMLElement | null}>({name: null, summary: null});
const openHead = (field: "name" | "summary", anchor: HTMLElement): void => {
    headAnchors[field] = anchor;
    openInline(`entry.${field}`, {inline: true});
};
const fieldDetails = new Map<string, Component<{readonly path: string}>>();
const fieldDetailOf = (namespace: string): Component<{readonly path: string}> => {
    let found = fieldDetails.get(namespace);
    if (found === undefined) {
        found = defineComponent({
            name: "CanonFieldDetail",
            props: {path: {type: String, required: true}},
            setup: (inner) => () => h(FieldDetailView, {context: contextFor(namespace), path: inner.path}),
        });
        fieldDetails.set(namespace, found);
    }
    return found;
};
/** 专门界面嵌的通用字段表（`context.FieldTable`），每个命名空间一个，绑在那一页的 context 上。 */
const fieldTables = new Map<string, Component<{readonly fields?: readonly string[]}>>();
const fieldTableOf = (namespace: string): Component<{readonly fields?: readonly string[]}> => {
    let found = fieldTables.get(namespace);
    if (found === undefined) {
        found = defineComponent({
            name: "CanonFieldTable",
            props: {fields: {type: Array as PropType<readonly string[]>, default: undefined}},
            setup: (inner) => () => h(FieldsDataView, {context: contextFor(namespace), only: inner.fields}),
        });
        fieldTables.set(namespace, found);
    }
    return found;
};
const contextFor = (namespace: string): ComponentViewContext => {
    let found = contexts.get(namespace);
    if (found === undefined) {
        found = {
            get FieldTable() { return fieldTableOf(namespace); },
            entry: props.id,
            namespace,
            get position() { return position.value; },
            get mode() { return mode.value; },
            get version() { return version(); },
            get fields() { return view.value?.namespaces[namespace]?.fields ?? {}; },
            get declarations() { return entry.value?.declarations?.[namespace] ?? []; },
            get refNames() { return entry.value?.refNames ?? {}; },
            state: state.views[namespace] ?? {},
            get blocked() { return editBlocked.value; },
            place,
            origins: (path, cursor) => props.fetchOrigins({entry: props.id, path: `${namespace}.${path}`}, position.value, mode.value, cursor),
            // 读取挂在调用它的组件（反查块）的作用域上：`useWorldList` 在那个组件卸载时释放（author-ui 输出 60）。
            referrers: (via, detail) => {
                const list = useWorldList(world, "referrers", () => ({entry: props.id, via, ...(detail === undefined ? {} : {detail}), position: position.value, mode: mode.value}), 50);
                return {state: list.state, more: list.more, retry: () => world.retry()};
            },
            edit: (path, options) => openInline(`${namespace}.${path}`, options),
            record: (path, input) => record(`${namespace}.${path}`, input),
            listAdd: (path) => void openElement(namespace, path),
            listEdit: (path, element) => void openElement(namespace, path, element),
            listRemove: (path, element) => openRemoveElement(namespace, path, element),
            open: props.open,
            other: (type) => otherFor(namespace, type),
            addComponent: (type) => viewWrite([{op: "component", entry: props.id, type, action: "add"}], text("entry.groupAdded", {name: typeLabel(type)})),
            // 刚加上的那个模块可能还没出现在读取结果里（写入的结果先回来）：记下它的命名空间，出现了再切过去（同“＋”）。
            showTab: (type) => {
                const target = Object.entries(view.value?.namespaces ?? {}).find(([, data]) => data.type === type)?.[0];
                if (target !== undefined) state.tab = `${DATA}${target}`;
                else pendingTab.value = componentsRead.value?.data?.items.find((item) => item.id === type)?.namespace ?? null;
            },
            // 几项一起加（数值的本体与它的上限，上限在前）是一次修订；提示写最后一项（本体）。
            fieldAdd: (given: FieldDraft | readonly FieldDraft[]) => {
                const fields: readonly FieldDraft[] = Array.isArray(given) ? given : [given as FieldDraft];
                return viewWrite(fields.map((field) => ({op: "fieldAdd", entry: props.id, namespace, field})), text("entry.fieldAdded", {name: view.value?.name ?? "", label: fields.at(-1)?.label ?? ""}));
            },
            fieldRename: async (path, label) => {
                const from = fieldLabel(namespace, path);
                const result = await viewWrite([{op: "fieldRename", at: {entry: props.id, path: `${namespace}.${path}`}, label}], text("entry.fieldRenamed", {name: view.value?.name ?? "", from, label}));
                if (result.ok) dropDraftOn(namespace, path);
                return result;
            },
            fieldRemove: async (path) => {
                const result = await viewWrite([{op: "fieldRemove", at: {entry: props.id, path: `${namespace}.${path}`}}], text("entry.fieldRemoved", {name: view.value?.name ?? "", label: fieldLabel(namespace, path)}));
                if (result.ok) dropDraftOn(namespace, path);
                return result;
            },
            fieldRestore: (path) => viewWrite([{op: "fieldRestore", at: {entry: props.id, path: `${namespace}.${path}`}}], text("entry.fieldRestored", {name: view.value?.name ?? "", label: fieldLabel(namespace, path)})),
            get removedFields() { return entry.value?.removedFields?.[namespace] ?? []; },
            get presets() {
                const type = view.value?.namespaces[namespace]?.type;
                return componentsRead.value?.data?.items.find((item) => item.id === type)?.presets ?? [];
            },
            get FieldEditor() { return fieldEditorOf(namespace); },
            get FieldDetail() { return fieldDetailOf(namespace); },
            get editing() {
                const draft = state.edit;
                return draft?.inline === true && draft.path.startsWith(`${namespace}.`) ? draft.path.slice(namespace.length + 1) : null;
            },
            get detail() {
                const value = state.views[namespace]?.detail;
                return typeof value === "string" ? value : null;
            },
            showDetail: (path) => {
                const bag = (state.views[namespace] ??= {});
                bag.detail = path;
            },
        };
        contexts.set(namespace, found);
    }
    return found;
};
/**
 * 只读的入口：视图标签摆在主文字、别的模块的分页里时给它（tags.md 的视图标签）。读的成员同 `contextFor`；没有任何写入的成员
 * （`listAdd`、`field*`、`addComponent`、`FieldEditor`），`edit` 什么也不做、`record` 拒收，字段表是这个入口画的那一份（“改”都不可用），
 * `blocked` 写“去‘某某’分页改”。不靠界面看 `blocked` 自觉不写。
 */
const readOnlyContexts = new Map<string, ComponentViewContext>();
const readOnlyTables = new Map<string, Component<{readonly fields?: readonly string[]}>>();
const readOnlyContextFor = (namespace: string): ComponentViewContext => {
    let found = readOnlyContexts.get(namespace);
    if (found === undefined) {
        const writable = contextFor(namespace);
        const table = defineComponent({
            name: "CanonReadOnlyFieldTable",
            props: {fields: {type: Array as PropType<readonly string[]>, default: undefined}},
            setup: (inner) => () => h(FieldsDataView, {context: readOnlyContextFor(namespace), only: inner.fields}),
        });
        readOnlyTables.set(namespace, table);
        // 值的细节也绑在只读的入口上：记一句、改起点经它的 `record`、`edit`，在这里都写不了（不能交可写那一份的细节）。
        const detailView = defineComponent({
            name: "CanonReadOnlyFieldDetail",
            props: {path: {type: String, required: true}},
            setup: (inner) => () => h(FieldDetailView, {context: readOnlyContextFor(namespace), path: inner.path}),
        });
        const reason = (): Text => canonText("value.editInTab", {title: typeLabel(view.value?.namespaces[namespace]?.type ?? namespace)});
        found = {
            get FieldTable() { return table; },
            entry: props.id,
            namespace,
            get position() { return writable.position; },
            get mode() { return writable.mode; },
            get version() { return writable.version; },
            get fields() { return writable.fields; },
            get declarations() { return writable.declarations; },
            get refNames() { return writable.refNames; },
            state: writable.state,
            get blocked() { return reason(); },
            place,
            origins: writable.origins,
            referrers: writable.referrers,
            edit: () => undefined,
            record: async () => ({ok: false as const, reason: reason()}),
            open: props.open,
            other: writable.other,
            get removedFields() { return writable.removedFields; },
            get presets() { return writable.presets; },
            FieldDetail: detailView,
            editing: null,
            get detail() { return writable.detail; },
            showDetail: writable.showDetail,
        };
        readOnlyContexts.set(namespace, found);
    }
    return found;
};
// 附加分页（输出 36）：每个贡献一份 context，状态按贡献 id 存在标签上。
const tabContexts = new Map<string, EntryTabContext>();
const tabContextFor = (id: string): EntryTabContext => {
    let found = tabContexts.get(id);
    if (found === undefined) {
        state.extras ??= {};
        state.extras[id] ??= {};
        found = {
            entry: props.id,
            get position() { return position.value; },
            get mode() { return mode.value; },
            get version() { return version(); },
            state: state.extras[id],
            place,
            open: props.open,
        };
        tabContexts.set(id, found);
    }
    return found;
};
const extraView = computed<{readonly component: Component | null; readonly loading: boolean; readonly failed: string | null}>(() => {
    if (extraTab.value === null) return {component: null, loading: false, failed: null};
    const slot = props.entryTabs.view(extraTab.value);
    if (slot.status === "ready") return {component: slot.component, loading: false, failed: null};
    return {component: null, loading: slot.status === "loading", failed: slot.status === "failed" ? slot.reason : null};
});

/* ---------- 模块的三种看法（输出 54） ---------- */

type DataLook = "card" | "agent" | "raw";
/** 三种看法（`dataLook` 在前面声明）：切换的入口在轻轨右端（`EntryRail`，输出 9）。 */
const LOOK_ICONS = {card: "i-lucide-layout-panel-top", agent: "i-lucide-bot", raw: "i-lucide-braces"} as const;
const dataLooks = computed(() => (["card", "agent", "raw"] as const).map((value) => ({value, label: port.t(text(`entry.looks.${value}`)), iconClass: LOOK_ICONS[value]})));
/**
 * “AI视图”：后端 `canon_read` 用的同一个函数写这个模块的那一节；条目视图是按“在看”的位置与模式读到的那份。节头的显示名与
 * “可以加字段”来自模块类型列表：还没读到或读失败时写读取中、失败，不拿空列表写出一段与模型所见不同的字。
 */
const agentView = computed(() => {
    const namespace = dataNamespace.value;
    const whole = tab.value === ALL;
    const types = componentsRead.value?.data?.items;
    if (dataLook.value !== "agent" || (namespace === null && !whole) || view.value === null) return {text: "", loading: false, failed: null};
    if (types === undefined) {
        const failure = componentsRead.value?.error ?? null;
        return {text: "", loading: failure === null, failed: failure === null ? null : port.t(failureText(failure).text)};
    }
    return {text: fieldsText(view.value, entry.value?.declarations ?? {}, types, namespace === null ? {} : {namespace}), loading: false, failed: null};
});
/** “原始视图”：存下来的条目（取初值）与剧情变更，模块分页只要这个模块的，“全部模块”是整个条目的；不跟“在看”走，只在看它时读。 */
const rawEntry = useWorldRead(world, "object", () => (dataLook.value === "raw" ? {ref: {kind: "entry" as const, id: props.id}} : null));
const rawChanges = useWorldList(world, "changes", () => (dataLook.value !== "raw" ? null : dataNamespace.value !== null ? {filter: {entry: props.id, namespace: dataNamespace.value}} : tab.value === ALL ? {filter: {entry: props.id}} : null), 20);
const rawView = computed(() => {
    const namespace = dataNamespace.value;
    const stored = rawEntry.value?.data?.object as Entry | null | undefined;
    const list = rawChanges.state.value;
    const failure = rawEntry.value?.error ?? list?.error ?? null;
    const total = list?.data?.total ?? 0;
    return {
        initial: namespace === null ? stored?.init.data : stored?.init.data[namespace],
        // 每条只留落在这个条目这个模块下的改动：同一条变更里别的条目、别的模块的改动与这一页无关。
        changes: (list?.items ?? []).map(({change}) => ({...change, patches: change.patches.filter((patch) => patch.at.entry === props.id && (namespace === null || patch.at.path.startsWith(`${namespace}.`)))})),
        total,
        remaining: Math.max(0, total - (list?.items.length ?? 0)),
        initialLoading: rawEntry.value?.loading ?? true,
        changesLoading: list?.loading ?? true,
        failed: failure === null ? null : port.t(failureText(failure).text),
    };
});

/* ---------- 页头 ---------- */

const rows = computed(() => positionChapters(chapters.value));

/* ---------- 时光书签带 ---------- */

/**
 * 涉及这个条目的剧情变更（不论位置、按先后）：书签带按它们一拍的章放节点（`timeline-band.ts`）。只读第一页（上限 500 条），
 * 更多的变更落在后面的章，带子上缺那几章，“在看”菜单仍能选到。没有章时不出带子，也不读。
 */
const bandChanges = useWorldList(world, "changes", () => (chaptersKnown.value && chapters.value.length > 0 && view.value !== null ? {filter: {entry: props.id, order: "asc" as const}} : null), 500);
const band = computed(() => bandNodes({
    chapters: chapters.value,
    groups: chaptersRead.value?.data?.groups ?? [],
    changes: bandChanges.state.value?.items ?? [],
    position: positionValue(position.value),
    planned: mode.value === "planned",
    ...(state.compare?.base === undefined || state.compare.base === null ? {} : {also: state.compare.base}),
}, text));
const notAppeared = computed(() => view.value !== null && !view.value.appeared);
/**
 * 页头右栏的出场（输出 6）：存的是一个点。没有或是初始时写“一开始就在”，指着一拍的写那一拍的位置（一拍的章，或“「一句话」之后”）；
 * 那一拍不在了或没排先后写“出场点不在了”，不说成“一开始就在”，免得与“在看”上“这时还没出场”的标记对不上。
 */
const appearsText = computed(() => {
    const appears = entry.value?.appears ?? null;
    if (appears === null || appears.kind === "initial") return text("newEntry.fromStart");
    if (places.lost(appears)) return text("entry.appearsLost");
    return place(appears);
});
/** 出场点上的那一拍不在了或没排先后：页头的出场写成警示色（输出 6）。 */
const appearsLost = computed(() => {
    const appears = entry.value?.appears ?? null;
    return appears !== null && appears.kind !== "initial" && places.lost(appears);
});
/* ---------- 藏书票与仪带（输出 6，`telemetry.ts`） ---------- */

/** 藏书票上的图在哪个字段：人物是形象的立绘，别的种类是自己的图；人物还没有形象时为 null，点了先加上。 */
const plateField = computed(() => (view.value === null ? null : plateSource(view.value)));
const portrait = computed(() => {
    const source = plateField.value;
    return source === null ? null : portraitImage(view.value!.namespaces[source.namespace]?.fields[source.field]?.value);
});
/** 能给这个条目加形象：是人物（种类是，或有人物模块）、作品里登记了形象，并且不是以后才启用（那时加不上）。 */
const canAddLook = computed(() => {
    const type = registeredType(LOOK_COMPONENT);
    return (isPersonEntry.value || Object.values(view.value?.namespaces ?? {}).some((data) => data.type === PERSON_COMPONENT)) && type !== undefined && !(view.value?.upcoming ?? []).some((item) => item.namespace === type.namespace);
});
const plateAction = computed<"open" | "add" | "none">(() => (portrait.value !== null ? "open" : plateField.value !== null || canAddLook.value ? "add" : "none"));
/** 地点上现在有哪些人：仪带写人数，读法同 `<PeopleHere />`。 */
const placePeople = useWorldList(world, "referrers", () => (chaptersKnown.value && Object.values(view.value?.namespaces ?? {}).some((data) => data.type === PLACE_COMPONENT) ? {entry: props.id, via: REFERRER_SHAPES.peopleHere.via, detail: REFERRER_SHAPES.peopleHere.detail, position: position.value, mode: mode.value} : null), 50);
const telemetryInput = (read: CanonOutputs["entry"] | undefined, people?: TelemetryInput["people"]): TelemetryInput | null => (read?.view == null ? null : {view: read.view, declarations: read.declarations ?? {}, refNames: read.refNames ?? {}, place, text, ...(people === undefined ? {} : {people})});
const cells = computed(() => {
    const list = placePeople.state.value;
    const input = telemetryInput(entry.value, list?.data === undefined ? undefined : {total: list.data.total, names: list.items.map((item) => item.name)});
    return input === null ? [] : telemetryCells(input);
});
/** 抽屉里直接改一个字段：分页不用切过去，来历在下半。 */
const editInDrawer = (path: string): void => {
    state.origin = null;
    drawerField.value = path;
    edit.open(path);
};
/** 点了仪带的一格：在抽屉里改它；此刻写不了、或这个字段不能这样改时只看来历，再点一次收起。 */
const pickCell = (path: string): void => {
    const kind = fieldAt(path).declaration?.kind;
    if (editBlocked.value === null && kind !== undefined && kind !== "list") {
        editInDrawer(path);
        return;
    }
    toggleValue(addressKey({entry: props.id, path}));
};
/** 改藏书票上的图：抽屉里打开那个字段。加上形象以后要等读到新版本才有这个字段，先记着，字段出现了再打开。 */
const pendingPlate = shallowRef(false);
const editPlate = (source: {readonly namespace: string; readonly field: string}): void => {
    pendingPlate.value = false;
    editInDrawer(`${source.namespace}.${source.field}`);
};
watch(plateField, (source) => {
    if (pendingPlate.value && source !== null) editPlate(source);
});
const openPlate = async (): Promise<void> => {
    const source = plateField.value;
    if (portrait.value !== null && source !== null) {
        if (comparing.value) setComparing(false);
        state.tab = `${DATA}${source.namespace}`;
        return;
    }
    if (editBlocked.value !== null) return;
    if (source !== null) {
        editPlate(source);
        return;
    }
    pendingPlate.value = await runEntries([{op: "component", entry: props.id, type: LOOK_COMPONENT, action: "add"}], port.t(text("entry.groupAdded", {name: typeLabel(LOOK_COMPONENT)})), "creative", "head");
    if (pendingPlate.value && plateField.value !== null) editPlate(plateField.value);
};
/** 这个条目一共变过几处：没有章时胶囊上不写。 */
const changeCount = computed(() => (chapters.value.length === 0 || bandChanges.state.value?.data === undefined ? null : band.value.nodes.reduce((sum, node) => sum + (node.planned ? 0 : node.count), 0)));
/* ---------- 右侧的编辑与溯源抽屉（`EditDrawer`） ---------- */

/**
 * 抽屉开着的两种：在改一个值（确认条的草稿，任何分页），或在“全部模块”里点了一个值、看它的来历（记在 `state.origin`，同文字分页的
 * 来历，随标签）。改的时候下半是这个值的来历；名字、简介没有来历。
 */
const drawerEditing = computed(() => editHere.value && edit.bar.value !== null);
const drawerEditKey = computed(() => (drawerEditing.value && state.edit !== null && HEAD_FIELDS[state.edit.path] === undefined ? addressKey({entry: props.id, path: state.edit.path}) : null));
watch(drawerEditKey, (key) => {
    drawerLedgerKey.value = key;
}, {immediate: true});
const drawerOrigin = computed(() => ((comparing.value || tab.value === ALL || bandOrigin.value !== null) && state.origin !== null ? placeAddress(state.origin) : null));
const drawerAddress = computed<TextAddress | null>(() => (drawerEditKey.value !== null ? {entry: props.id, path: state.edit!.path} : drawerEditing.value ? null : drawerOrigin.value));
const drawerOpen = computed(() => drawerEditing.value || drawerOrigin.value !== null);
/** 抽屉收起的过程中留着最后一份标题，随抽屉一起滑走。 */
const drawerShown = shallowRef({title: "", kicker: ""});
watch([drawerEditing, drawerAddress, () => edit.bar.value?.label], () => {
    if (!drawerOpen.value) return;
    const address = drawerAddress.value;
    const title = drawerEditing.value ? edit.bar.value!.label : address === null ? "" : labelOfAddress(address);
    const namespace = address !== null && address.entry === props.id ? address.path.slice(0, address.path.indexOf(".")) : "";
    const type = view.value?.namespaces[namespace]?.type;
    const owner = address === null || address.entry === props.id ? view.value?.name : entry.value?.refNames?.[address.entry];
    drawerShown.value = {title, kicker: [owner, type === undefined ? undefined : typeLabel(type)].filter((part) => part !== undefined && part !== "").join(" · ")};
}, {immediate: true});
const drawerLedger = computed(() => {
    const key = drawerAddress.value === null ? null : addressKey(drawerAddress.value);
    return key === null ? undefined : origins.value.get(key)?.state.value;
});
/** 来历一共几步：读到的加上还没读的。 */
const drawerSteps = computed(() => (drawerLedger.value === undefined || drawerLedger.value.loading || drawerLedger.value.failed ? null : drawerLedger.value.items.length + (drawerLedger.value.initial === null ? 0 : 1) + drawerLedger.value.remaining));
/** 预览槽里的“变动”：这个值现在的与填的；图片、名字与简介、填得不成形、没有改时不写。 */
const drawerChange = computed(() => {
    const bar = edit.bar.value;
    const path = state.edit?.path;
    if (bar === null || path === undefined || HEAD_FIELDS[path] !== undefined || bar.kind === "image" || bar.pristine) return null;
    const field = fieldAt(path);
    const next = parsed(bar.value, bar.kind);
    if (next === undefined) return null;
    const show = (value: unknown): string => (value === undefined || value === null || value === "" ? text("value.unknown") : fieldValueText(value, field.declaration, text, entry.value?.refNames));
    const before = field.state?.value;
    const after = bar.kind === "ref" && next !== null ? (refName.value ?? show(next)) : show(next);
    return {before: show(before), after, ...(typeof before === "number" && typeof next === "number" ? {delta: signed(next - before)} : {})};
});
/** 只看来历时能不能改：这个条目自己模块的值（列表的一项改在模块的分页里），写得了时。 */
const drawerEditable = computed(() => {
    const address = drawerOrigin.value;
    if (address === null || address.entry !== props.id || address.path.includes("[")) return false;
    return fieldAt(address.path).declaration !== undefined;
});
const drawerValue = computed(() => {
    const address = drawerOrigin.value;
    if (address === null || address.entry !== props.id) return "";
    const field = fieldAt(address.path);
    return field.state === undefined ? "" : fieldValueText(field.state.value, field.declaration, text, entry.value?.refNames);
});
/** 收起抽屉：在改的放弃（焦点由就地改交回“改”），只看来历的清掉那一处、焦点回到被点的值。 */
const closeDrawer = (): void => {
    if (drawerEditing.value) {
        edit.cancel();
        return;
    }
    const key = drawerOrigin.value === null ? null : addressKey(drawerOrigin.value);
    const path = drawerOrigin.value?.path ?? "";
    state.origin = null;
    if (key !== null) void nextTick(() => (hostRoot.value?.querySelector<HTMLElement>(`[data-value="${CSS.escape(key)}"]`) ?? hostRoot.value?.querySelector<HTMLElement>(`button[data-telemetry-cell="${CSS.escape(path)}"]`))?.focus({preventScroll: true}));
};
/**
 * 换分页时收起抽屉：它讲的是上一页里的一个值，留着会盖住新的一页。没动过的编辑放下；填了一半的草稿留着，回到它自己的分页还在
 * （输出 7）。换分页的同一刻打开的（例如点了去别的模块改）不收：那是新的一处。
 */
watch([tab, () => state.origin, () => state.edit?.path ?? null] as const, ([now, origin, path], [before, originBefore, pathBefore]) => {
    if (now === before) return;
    if (origin !== null && origin === originBefore) state.origin = null;
    if (path === null || path !== pathBefore) return;
    drawerField.value = null;
    if (state.edit?.inline !== true && edit.bar.value?.pristine === true && (state.edit?.note ?? "").trim() === "") state.edit = null;
});
/** 卡片上的“版式”：切到那个模块的分页，进编辑版式。 */
const layoutFromCard = async (namespace: string): Promise<void> => {
    state.tab = `${DATA}${namespace}`;
    await nextTick();
    await startLayout();
};
/** 数值里没进仪带的字段：总览的数值一节只列它们，都进了仪带时这一节不出（它有自己的分页）。 */
const leftovers = computed(() => {
    const input = telemetryInput(entry.value);
    return input === null ? [] : panelLeftovers(input, cells.value);
});
/** “全部模块”里的各节：按分页的次序，一个模块一节；宽时排成左右两栏（`overview-columns.ts`）。 */
const overviewColumns = computed(() => overviewSides(tabs.value.filter((item) => item.value.startsWith(DATA)).flatMap((item) => {
    const namespace = item.value.slice(DATA.length);
    const type = view.value?.namespaces[namespace]?.type ?? "";
    const partial = type === PANEL_COMPONENT && cells.value.some((cell) => cell.path?.startsWith(`${namespace}.`) === true);
    if (partial && leftovers.value.length === 0) return [];
    return [{namespace, type, label: item.label, partial, fields: partial ? leftovers.value.length : Object.keys(view.value?.namespaces[namespace]?.fields ?? {}).length}];
})));
/* ---------- 正文引处（输出 49，`citations.ts`） ---------- */

/** 初值的依据在存下的条目里，视图里没有：只在看得到字段的分页读。 */
const citedEntry = useWorldRead(world, "object", () => (dataLook.value === "card" && (tab.value === ALL || dataNamespace.value !== null) ? {ref: {kind: "entry" as const, id: props.id}} : null));
const citations = computed(() => {
    const initBasis = (citedEntry.value?.data?.object as Entry | null | undefined)?.initBasis;
    return citationsByPath({entry: props.id, changes: bandChanges.state.value?.items ?? [], chapters: chapters.value, position: position.value, ...(initBasis === undefined ? {} : {initBasis})}, text);
});
provide(CITATIONS_KEY, (path) => citations.value.get(path) ?? []);

const setPosition = (value: string): void => {
    state.position = positionFromValue(value) === null ? null : value;
};

/* ---------- 双章对比（`use-entry-compare.ts`） ---------- */

const compare = useEntryCompare({
    world,
    id: props.id,
    state,
    position: () => position.value,
    mode: () => mode.value,
    entry: () => entry.value,
    line: () => windowLine.value,
    chapters: () => chapters.value,
    nodes: () => band.value.nodes,
    moduleName: typeLabel,
    text,
    setPosition,
});
/** 换看法时收起抽屉、放下看着的来历：它们指着的值换了一处画法。 */
const setComparing = (on: boolean): void => {
    if (drawerOpen.value) closeDrawer();
    state.origin = null;
    compare.toggle(on);
};
/** 仪带各格与基准的差别；不在对比、基准还没读到时没有。 */
const cellChanges = computed(() => {
    const before = telemetryInput(compare.before.value);
    return before === null ? {} : telemetryChanges(telemetryCells(before), cells.value, text);
});
/** 下拉里列每一章的末尾；现在的锚停在某章开头时把那一处也列上，不让下拉显示成没选。 */
const comparePlaces = computed(() => {
    const anchors = compare.anchors.value;
    const starts = [anchors.base, anchors.target].filter((value) => value.endsWith(":start"));
    return [
        {value: INITIAL_POSITION, label: text("position.initial")},
        ...rows.value.flatMap((chapter) => {
            const name = [text("place.chapter", {index: chapter.index}), chapter.title].filter((part) => part !== "").join(" ");
            return [...(starts.includes(chapter.start) ? [{value: chapter.start, label: text("compare.chapterStart", {chapter: name})}] : []), {value: chapter.end, label: name}];
        }),
    ];
});
const compareLatest = computed(() => {
    const target = compare.anchors.value.target;
    const base = defaultBase(target, band.value.nodes, chapters.value);
    return positionOrder(base, chapters.value) < positionOrder(target, chapters.value) ? base : null;
});
</script>

<template>
    <div ref="hostRoot" class="min-h-full">
        <EntryPage
            :status="status"
            :name="view?.name ?? ''"
            :summary="view?.summary ?? ''"
            :same-as="entry?.sameAs ?? null"
            :kind="entry?.kind ?? ''"
            :appears="appearsText"
            :appears-lost="appearsLost"
            :portrait="portrait"
            :plate-action="plateAction"
            :cells="cells"
            :cell-changes="cellChanges"
            :open-path="drawerOpen && drawerAddress?.entry === props.id ? drawerAddress.path : null"
            :change-count="changeCount"
            :can-compare="chapters.length > 0"
            :compare-reason="textTab.editing.value ? text('textEdit.locked') : ''"
            :chapters="rows"
            :position="positionValue(position)"
            :planned="mode === 'planned'"
            :not-appeared="notAppeared"
            :position-gone="state.positionGone"
            :disconnected="world.connection.value === 'ended'"
            :read-only="readOnly === null ? '' : port.t(readOnly)"
            :tabs="tabs"
            :tab="tab"
            :wide="tab === ALL || comparing"
            :comparing="comparing"
            :deletable="blocked === null"
            :line-options="props.windowLine.options.value"
            :line="windowLine"
            :resolved-line="chapterLine(position, chapters)"
            editable
            :edit-reason="editBlocked === null ? '' : port.t(editBlocked)"
            :aliases="view?.aliases ?? []"
            :position-locked="textTab.editing.value ? text('textEdit.locked') : ''"
            :can-plan="canPlan"
            :busy="acting"
            @edit-name="(anchor: HTMLElement) => openHead('name', anchor)"
            @edit-summary="(anchor: HTMLElement) => openHead('summary', anchor)"
            @aliases="changeAliases"
            @restore="restore()"
            :looks="dataLooks"
            :look="dataLook"
            @update:look="(value: string) => (dataLook = value as DataLook)"
            :addable="addableTypes"
            @add-open="openAddMenu()"
            @add-component="(type: string) => void addComponent(type)"
            @remove-component="openDialog(); removeOpen = true"
            @properties="(focus: PropertiesFocus) => void openProperties(focus)"
            @open-look="void openPlate()"
            @pick="pickCell"
            @update:comparing="setComparing"
            @update:line="(value: string) => props.windowLine.set(value)"
            @update:position="setPosition"
            @update:planned="(value: boolean) => (state.planned = value)"
            @update:tab="(value: string) => (state.tab = value)"
            @open-entry="(id: string) => props.open({kind: 'entry', id})"
            @retry="world.retry()"
            @delete="void openDelete()"
        >
            <template v-if="chapters.length > 0" #band>
                <TimelineBand
                    :nodes="band.nodes"
                    :volumes="band.volumes"
                    :model-value="positionValue(position)"
                    :locked="textTab.editing.value ? text('textEdit.locked') : ''"
                    :base="comparing ? compare.anchors.value.base : null"
                    @update:model-value="(value: string) => (comparing ? compare.pick(value) : setPosition(value))"
                />
            </template>
            <template #bar>
                <!-- 版式稿所在的模块在别处被去掉、条目被删：分页没了，稿还在，这里写明并能放弃。 -->
                <Transition name="nb-ui-switch">
                    <div v-if="layoutOrphan !== null" role="status" class="mb-3 flex items-center gap-2 text-[length:var(--text-sm)] text-[var(--status-warning)]" data-layout-orphan>
                        <span class="min-w-0 flex-1">{{ layoutOrphan }}</span>
                        <Button size="sm" variant="ghost" @click="discardOrphan()">{{ text("layoutEdit.discard") }}</Button>
                    </div>
                </Transition>
            </template>
            <!-- 条目已删除、稿还在：页头换成“已删除”，稿列在它下面，能看、能放弃。 -->
            <template #deleted>
                <EntryTextEditor v-if="textTab.editing.value" class="mt-6" v-bind="textTab.editor.value" :inserts="inserts" :input="props.sourceInput ?? undefined" :language="ENTRY_LANGUAGE" :rich="richContext" :mode="state.textMode" :show-branches="state.showBranches" v-on="editorOn" />
                <Transition name="nb-ui-switch">
                    <div v-if="layoutOrphan !== null" role="status" class="mt-6 flex items-center gap-2 text-[length:var(--text-sm)] text-[var(--status-warning)]" data-layout-orphan>
                        <span class="min-w-0 flex-1">{{ layoutOrphan }}</span>
                        <Button size="sm" variant="ghost" @click="discardOrphan()">{{ text("layoutEdit.discard") }}</Button>
                    </div>
                </Transition>
            </template>
            <!-- 全部模块：一个模块一节，点一个值在右侧抽屉里看来历、改；宽时左右两栏，窄时一列。 -->
            <EntryCompare
                v-if="comparing"
                :entry="props.id"
                :anchors="compare.anchors.value"
                :places="comparePlaces"
                :latest-base="compareLatest"
                :result="compare.result.value"
                :only-changed="compare.onlyChanged.value"
                :failed="compare.failed.value"
                @choose="compare.choose"
                @update:only-changed="compare.setOnlyChanged"
                @value="toggleValue"
                @retry="world.retry()"
                @exit="setComparing(false)"
            />
            <ComponentAgentView v-else-if="tab === ALL && dataLook === 'agent'" v-bind="agentView" :position="positionLabel(position, chapters, text)" @retry="world.retry()" />
            <ComponentRawView v-else-if="tab === ALL && dataLook === 'raw'" v-bind="rawView" @more="rawChanges.more()" @retry="world.retry()" />
            <div v-else-if="tab === ALL" class="@container" data-module-overview>
                <div class="grid items-start gap-x-10 gap-y-7" :class="overviewColumns.length > 1 ? '@min-[50rem]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]' : ''">
                <div v-for="(column, index) in overviewColumns" :key="index" class="flex min-w-0 flex-col gap-7">
                    <ModuleCard
                        v-for="card in column"
                        :key="card.namespace"
                        :world="world"
                        :entry="props.id"
                        :namespace="card.namespace"
                        :label="card.label"
                        :fields="card.fields"
                        :position="position"
                        :mode="mode"
                        :marks="marks"
                        :tags="props.tags"
                        :view-context="viewContext"
                        :layout-reason="layoutTab.editor.value.submitBlocked"
                        @value="toggleValue"
                        @entry="(id: string) => props.open({kind: 'entry', id})"
                        @focus="state.tab = DATA + card.namespace"
                        @layout="void layoutFromCard(card.namespace)"
                        @retry="world.retry()"
                    >
                        <template v-if="card.partial" #default>
                            <component :is="fieldTableOf(card.namespace)" :fields="leftovers" />
                        </template>
                    </ModuleCard>
                </div>
                </div>
            </div>
            <Transition v-else-if="tab === 'text'" name="nb-ui-switch" mode="out-in" @after-enter="focusEditor">
                <EntryTextEditor
                    v-if="textTab.editing.value"
                    ref="editorRef"
                    key="edit"
                    v-bind="textTab.editor.value"
                    :inserts="inserts"
                    :input="props.sourceInput ?? undefined"
                    :language="ENTRY_LANGUAGE"
                    :rich="richContext"
                    :mode="state.textMode"
                    :show-branches="state.showBranches"
                    v-on="editorOn"
                />
            <EntryText
                v-else
                key="read"
                :blocks="blocks"
                :self="props.id"
                :marks="marks"
                :open="state.origin ?? undefined"
                :editable="view !== null && !view.deleted"
                :edit-reason="editBlocked === null ? '' : port.t(editBlocked)"
                :tags="props.tags"
                :view-context="viewContext"
                @value="toggleValue"
                @close="state.origin = null"
                @entry="(id: string) => props.open({kind: 'entry', id})"
                @edit="startEditing()"
            >
                <template #origin="{address}">
                    <OriginList
                        v-if="shownOrigin !== undefined"
                        :caption="text('origin.caption', {label: labelOfAddress(address)})"
                        :rows="originRows(shownOrigin, declarationOf(address), place, text, entry?.refNames)"
                        :remaining="shownOrigin.remaining"
                        :loading="shownOrigin.loading"
                        :failed="shownOrigin.failed"
                        :reason="shownOrigin.reason"
                        @more="originAddress !== null && origins.get(originAddress)?.more()"
                        @retry="originAddress !== null && origins.get(originAddress)?.retry()"
                        @change="(id: string) => openChangeFromOrigin(id)"
                    />
                </template>
            </EntryText>
            </Transition>
            <PlotList
                v-else-if="tab === 'plot'"
                :rows="plotRows(plotState?.items ?? [], props.id, labelOfPath, chapters, text)"
                :remaining="Math.max(0, (plotState?.data?.total ?? 0) - (plotState?.items.length ?? 0))"
                :loading="plotState?.loading ?? true"
                :failed="(plotState?.error ?? null) !== null"
                @open="(id: string) => props.open({kind: 'change', id})"
                @more="plot.more()"
            />
            <template v-else-if="dataNamespace !== null">
                <Transition name="nb-ui-switch" mode="out-in">
                    <ComponentAgentView v-if="dataLook === 'agent'" v-bind="agentView" :position="positionLabel(position, chapters, text)" @retry="world.retry()" />
                    <ComponentRawView v-else-if="dataLook === 'raw'" v-bind="rawView" @more="rawChanges.more()" @retry="world.retry()" />
                    <div v-else>
                        <!-- 用户视图：模块的版式（canon.model 的“版式”），视图标签与这个模块的值在这里能改。还没读到时写读取中，不先画空的。 -->
                        <p v-if="layout === null && layoutFailure === ''" role="status" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
                        <div v-else-if="layout === null" role="alert" class="flex items-center gap-2 text-[length:var(--text-sm)] text-[var(--status-warning)]" data-layout-failed>
                            <span class="min-w-0 flex-1">{{ layoutFailure }}</span>
                            <Button size="sm" variant="ghost" @click="world.retry()">{{ text("world.retry") }}</Button>
                        </div>
                        <template v-else>
                            <!-- 右上角：“…”菜单收拢“编辑版式”与“恢复默认版式”（author-ui.md 输出 55）。 -->
                            <div class="mb-2 flex items-center justify-end gap-1">
                                <DropdownMenu align="end" :items="layoutMenu" @select="onLayoutMenu">
                                    <IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="text('layoutEdit.more')" :title="text('layoutEdit.more')" data-layout-more />
                                    <template #item="{item}">
                                        <span :data-layout-edit="item.id === 'edit' ? '' : undefined" :data-layout-restore="item.id === 'restore' ? '' : undefined">{{ item.label }}</span>
                                    </template>
                                </DropdownMenu>
                            </div>
                            <Transition name="nb-ui-switch">
                                <p v-if="layoutStartError !== ''" role="alert" class="mb-2 text-[length:var(--text-sm)] text-[var(--status-warning)]">{{ layoutStartError }}</p>
                            </Transition>
                        </template>
                        <Transition v-if="layout !== null" name="nb-ui-switch" mode="out-in" @after-enter="focusLayout">
                            <EntryTextEditor
                                v-if="layoutEditing"
                                ref="layoutEditorRef"
                                key="layout-edit"
                                v-bind="layoutTab.editor.value"
                                :inserts="layoutInserts"
                                :input="props.sourceInput ?? undefined"
                                :language="ENTRY_LANGUAGE"
                                :rich="layoutRich"
                                :mode="state.textMode"
                                :show-branches="state.showBranches"
                                data-layout-editor
                                v-on="layoutEditorOn"
                            />
                            <!-- 版式画出来没有内容（删空了）：空态，带“编辑版式”与“恢复默认版式”。 -->
                            <div v-else-if="layoutEmpty" key="layout-empty" class="flex flex-col items-start gap-2 py-4" data-layout-empty>
                                <p class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("layoutEdit.empty") }}</p>
                                <div class="flex gap-2">
                                    <Button size="sm" :disabled="layoutTab.editor.value.submitBlocked !== ''" :title="layoutTab.editor.value.submitBlocked || undefined" data-layout-edit @click="startLayout()">{{ text("layoutEdit.edit") }}</Button>
                                    <Button size="sm" variant="ghost" :disabled="restoreBlocked !== ''" :title="restoreBlocked || undefined" data-layout-restore @click="openRestore()">{{ text("layoutEdit.restore") }}</Button>
                                </div>
                            </div>
                            <EntryText
                                v-else
                                :key="dataNamespace"
                                :blocks="layoutBlocks"
                                :self="props.id"
                                :marks="marks"
                                :open="state.origin ?? undefined"
                                :tags="props.tags"
                                :module="dataType"
                                :view-context="viewContext"
                                @value="toggleValue"
                                @close="state.origin = null"
                                @entry="(id: string) => props.open({kind: 'entry', id})"
                            >
                                <template #origin="{address}">
                                    <OriginList
                                        v-if="shownOrigin !== undefined"
                                        :caption="text('origin.caption', {label: labelOfAddress(address)})"
                                        :rows="originRows(shownOrigin, declarationOf(address), place, text, entry?.refNames)"
                                        :remaining="shownOrigin.remaining"
                                        :loading="shownOrigin.loading"
                                        :failed="shownOrigin.failed"
                                        :reason="shownOrigin.reason"
                                        @more="originAddress !== null && origins.get(originAddress)?.more()"
                                        @retry="originAddress !== null && origins.get(originAddress)?.retry()"
                                        @change="(id: string) => openChangeFromOrigin(id)"
                                    />
                                </template>
                            </EntryText>
                        </Transition>
                    </div>
                </Transition>
            </template>
            <template v-else-if="virtualType !== null">
                <div class="flex flex-col items-start gap-2.5 py-2 text-[length:var(--text-sm)]" :data-virtual-tab="virtualType">
                    <p class="text-[var(--text-muted)]" data-list-empty>{{ text(virtualType === REL_COMPONENT ? "virtualTab.relEmpty" : "virtualTab.knowEmpty") }}</p>
                    <p v-if="(view?.removedComponents ?? []).some((item) => item.type === virtualType)" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("virtualTab.removedHint") }}</p>
                    <Button
                        size="sm"
                        variant="ghost"
                        :disabled="editBlocked !== null || view?.deleted === true"
                        :title="editBlocked === null ? undefined : port.t(editBlocked)"
                        data-virtual-tab-add
                        @click="void openElement(virtualType === REL_COMPONENT ? 'rel' : 'know', virtualType === REL_COMPONENT ? '关系' : '知情', undefined, virtualType)"
                    >
                        <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                        {{ text(virtualType === REL_COMPONENT ? "virtualTab.relAdd" : "virtualTab.knowAdd") }}
                    </Button>
                </div>
            </template>
            <template v-else-if="extraTab !== null">
                <p v-if="extraView.failed !== null" role="alert" class="mb-3 text-[length:var(--text-sm)] text-[var(--status-warning)]">{{ text("fields.viewFailed", {reason: extraView.failed}) }}</p>
                <p v-else-if="extraView.loading" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
                <component :is="extraView.component" v-else-if="extraView.component !== null" :key="extraTab" :context="tabContextFor(extraTab)" />
            </template>
        </EntryPage>
        <EditDrawer :open="drawerOpen" :title="drawerShown.title" :kicker="drawerShown.kicker" :steps="drawerSteps" :dirty="drawerEditing && edit.bar.value?.pristine === false" @close="closeDrawer">
            <ConfirmBar
                v-if="drawerEditing"
                v-bind="edit.bar.value!"
                variant="drawer"
                :change="drawerChange"
                :ref-results="refFind.results.value"
                :ref-name="refName"
                @search-ref="refFind.search"
                @update:value="edit.update"
                @update:intent="edit.setIntent"
                @update:note="edit.setNote"
                @save="edit.save()"
                @recheck="edit.recheck()"
                @cancel="edit.cancel()"
            />
            <div v-else-if="drawerOrigin !== null" class="flex flex-col items-start gap-3" data-drawer-value>
                <p class="m-0 font-[family-name:var(--font-display)] text-[length:var(--text-lg)] text-[var(--text-main)]">{{ drawerValue === "" ? text("value.unknown") : drawerValue }}</p>
                <Button
                    v-if="drawerEditable"
                    size="sm"
                    :disabled="editBlocked !== null"
                    :title="editBlocked === null ? undefined : port.t(editBlocked)"
                    :data-edit="drawerOrigin.path"
                    @click="edit.open(drawerOrigin.path)"
                >
                    <span class="i-lucide-pencil size-3.5" aria-hidden="true" />{{ text("drawer.edit") }}
                </Button>
            </div>
            <template v-if="drawerAddress !== null" #ledger>
                <OriginList
                    v-if="drawerLedger !== undefined"
                    :rows="originRows(drawerLedger, declarationOf(drawerAddress), place, text, entry?.refNames)"
                    :remaining="drawerLedger.remaining"
                    :loading="drawerLedger.loading"
                    :failed="drawerLedger.failed"
                    :reason="drawerLedger.reason"
                    @more="origins.get(addressKey(drawerAddress))?.more()"
                    @retry="origins.get(addressKey(drawerAddress))?.retry()"
                    @change="(id: string) => openChangeFromOrigin(id)"
                />
            </template>
        </EditDrawer>
        <ElementDialog
            v-if="elementDraft !== null"
            ref="elementWindow"
            :open="elementOpen"
            :title="text(elementDraft.mode === 'add' ? 'list.addTitle' : 'list.editTitle', {field: listDeclaration(elementDraft.namespace, elementDraft.field, elementDraft.enableType)?.label ?? fallbackFieldName(elementDraft.field, text)})"
            :keyed="elementDraft.keyed"
            :editing="elementDraft.mode === 'edit'"
            :key-value="elementDraft.key"
            :key-name="elementDraft.keyName"
            :key-results="keyFind.results.value"
            :label="elementDraft.label"
            :fields="elementFields"
            :values="elementDraft.values"
            :ref-results="elementRefFind.results.value"
            :ref-names="elementRefNames"
            :intents="intentsHere()"
            :intent="elementDraft.intent"
            :dirty="elementDirty"
            :saving="acting"
            :error="dialogError"
            @update:open="(value: boolean) => (elementOpen = value)"
            @update:key-value="(value: string | null) => (elementDraft = {...elementDraft!, key: value, keyName: ''})"
            @search-key="keyFind.search"
            @update:label="(value: string) => (elementDraft = {...elementDraft!, label: value})"
            @update:value="(field: string, value: unknown) => (elementDraft = {...elementDraft!, values: {...elementDraft!.values, [field]: value}, touched: [...elementDraft!.touched, field]})"
            @search-ref="(field: string, query: string) => { elementRefField = field; elementRefFind.search(query); }"
            @update:intent="(value: EditIntent) => (elementDraft = {...elementDraft!, intent: value})"
            @confirm="confirmElement()"
        />
        <AlertDialog
            :open="removeElementOpen"
            :title="text('list.removeTitle', {item: removeElementDraft?.item ?? ''})"
            :confirm-label="text('list.removeConfirm')"
            :cancel-label="text('edit.cancel')"
            :run="runRemoveElement"
            @update:open="(value: boolean) => (removeElementOpen = value)"
            @closed="removeElementDraft = null"
        >
            <template v-if="intentsHere().length > 1" #description>
                <div class="flex flex-wrap items-center gap-2 text-[length:var(--text-sm)]">
                    <span class="text-[var(--text-secondary)]">{{ text("edit.intent") }}</span>
                    <ChoiceGroup size="sm" :aria-label="text('edit.intent')" :model-value="removeElementDraft?.intent ?? 'creative'" :options="intentsHere().map((intent) => ({value: intent, label: text(intent === 'creative' ? 'edit.creative' : 'edit.story')}))" @update:model-value="(value) => (removeElementDraft = removeElementDraft === null ? null : {...removeElementDraft, intent: value as EditIntent})" />
                </div>
            </template>
        </AlertDialog>
        <TextConflictDialog
            :open="textTab.asking.value"
            :items="textTab.conflicts.value"
            :busy="props.draft.state.phase === 'submitting'"
            @choose="textTab.choose"
            @confirm="textTab.confirmConflicts()"
            @update:open="(value: boolean) => (textTab.asking.value = value)"
        />
        <TextConflictDialog
            :open="layoutTab.asking.value"
            :items="layoutTab.conflicts.value"
            :busy="props.layoutDraft.state.phase === 'submitting'"
            @choose="layoutTab.choose"
            @confirm="layoutTab.confirmConflicts()"
            @update:open="(value: boolean) => (layoutTab.asking.value = value)"
        />
        <AlertDialog
            :open="restoreOpen"
            :title="text('layoutEdit.restoreTitle', {module: removableGroup})"
            :description="text('layoutEdit.restoreDescription')"
            :confirm-label="text('layoutEdit.restore')"
            :cancel-label="text('edit.cancel')"
            :run="restoreLayout"
            data-layout-restore-dialog
            @update:open="(value: boolean) => (restoreOpen = value)"
        />
        <AlertDialog
            v-model:open="orphanDiscardOpen"
            :title="text('textEdit.discardTitle')"
            :description="text('textEdit.discardDescription')"
            :confirm-label="text('textEdit.discardConfirm')"
            :cancel-label="text('textEdit.discardCancel')"
            data-layout-orphan-dialog
            @confirm="confirmOrphanDiscard()"
        />
        <EntryPropertiesDialog
            v-if="propertiesDraft !== null && propertiesFrom !== null"
            ref="propertiesWindow"
            :open="propertiesOpen"
            :entry="{id: props.id, name: view?.name ?? ''}"
            :from="propertiesFrom"
            :draft="propertiesDraft"
            :items="checklistItems"
            :kind-presets="presetsByKind"
            :kinds="kindNames"
            :parent-results="parentFind.results.value"
            :same-as-results="sameAsFind.results.value"
            :chapters="chapters"
            :appears-current="appearsText"
            :focus="propertiesFocus"
            :saving="acting"
            :error="dialogError"
            @update:open="(value: boolean) => (propertiesOpen = value)"
            @update:draft="(value: PropertiesDraft) => (propertiesDraft = value)"
            @search-parent="parentFind.search"
            @search-same-as="sameAsFind.search"
            @confirm="confirmProperties()"
            @closed="afterPropertiesDialog()"
        />
        <AlertDialog
            :open="removeOpen"
            :title="text('entry.removeComponent', {name: removableGroup})"
            :description="text('entry.removeComponentDescription')"
            :confirm-label="text('entry.removeComponentConfirm')"
            :cancel-label="text('edit.cancel')"
            :run="runRemove"
            @update:open="(value: boolean) => (removeOpen = value)"
        />
        <AlertDialog
            :open="deleteOpen"
            :title="text('entry.deleteTitle', {name: view?.name ?? ''})"
            :confirm-label="text('entry.deleteConfirm')"
            :cancel-label="text('edit.cancel')"
            :run="runDelete"
            @update:open="(value: boolean) => (deleteOpen = value)"
        >
            <template #description>
                <ul v-if="usageLines.length > 0" class="m-0 mb-2 flex list-none flex-col gap-0.5 p-0 text-[var(--text-main)]" data-delete-usage>
                    <li v-for="item in usageLines" :key="item.key" :data-usage="item.key">{{ item.line }}</li>
                </ul>
                <p class="m-0">{{ text("entry.deleteDescription") }}</p>
            </template>
        </AlertDialog>
        <!-- 名字、简介的就地改：锚在页头的按钮上，同人物分页的短项（输出 38、51）。 -->
        <component :is="headEditor" path="name" :anchor="headAnchors.name" />
        <component :is="headEditor" path="summary" :anchor="headAnchors.summary" />
        <PageNotices
            :notice="props.notices.current.value"
            :agent="props.notices.agent.value"
            :error="actionError"
            :hold="pageNotice.hold"
            @receipt="props.receipt"
            @undo="pageNotice.undo"
            @revisions="props.notices.openRevisions()"
            @close="pageNotice.close()"
            @close-agent="props.notices.dismissAgent()"
            @close-error="actionError = ''"
        />
    </div>
</template>
