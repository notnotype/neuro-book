/**
 * “设定”视图的宿主（docs/specs/canon/author-ui.md 输出 1 到 3、5、27）：把读取层读到的条目树折成 `EntryTree` 的 props，把树的
 * 事件翻成读取与命令。展开了哪些、选中哪个、新建条目的对话框开着没有记在窗口里（`EntriesViewState`），视图卸载再挂上时还在。
 * 新建条目（输出 4）也在这里：命令 `nbook.canon.new-entry`、标题栏的“新建条目”与树项的右键菜单都只是打开对话框。拖动放下（输出 61）
 * 在这里写成一次 `place`。
 *
 * 读取：根这一层与每个展开的条目各一个分页读取（`tree`，带缺省位置），展开时才读那一层；树跟着世界变由读取层保证（输出 3）。
 * 缺省位置跟着章表变：最新一章末尾，没有章时是初值（canon.model 输出 21）。用渲染函数写，同资源管理器的视图宿主。
 */

import {computed, defineComponent, h, onBeforeUnmount, shallowRef, watch} from "vue";
import type {Component, ShallowRef} from "vue";

import type {ComponentType, EntryOp} from "@notnotype/nb-canon";
import {useText} from "@notnotype/nb-ui/text-port";

import {viewHeadOf} from "nbook/plugins/workbench/shared/contracts";
import type {Text} from "@notnotype/nb-ui/text";

import type {CanonClient} from "../shared/contracts";
import {checklistGroup} from "./components/entry-page/component-checklist";
import type {ChecklistItem, ChecklistPreset} from "./components/entry-page/component-checklist";
import type {EntryMove, EntryPlacement} from "./components/entries/entry-drop";
import type {EntryTreeItem, EntryTreeLayer} from "./components/entries/entry-tree";
import {GROUP_ICON} from "./components/entry-page/entry-tabs";
import EntriesPanel from "./components/entries/EntriesPanel.vue";
import {FOLDER_PREFIX} from "./components/entries/entry-tree";
import {catalogKinds, filterCount, hitTree, kindTree, matchCatalog, NO_FILTER} from "./entry-catalog";
import type {CatalogTree, EntriesMode, EntryFilter} from "./entry-catalog";
import type {EntryForeshadowRegistry} from "./entry-foreshadows";
import {failureText} from "./failures";
import {useEntryCatalog} from "./use-entry-catalog";
import {foundCandidate, useEntryFind} from "./components/entries/entry-picker";
import {chapterStartPoint} from "./appears-point";
import {byKind, emptyDraft, newEntryOp, withKind} from "./new-entry";
import type {NewEntryDraft, NewEntryPlace} from "./new-entry";
import type {CanonNotices} from "./notices";
import {defaultPosition} from "./positions";
import {defaultComponents, ENTRY_KINDS, hiddenEntryKinds, kindPresets} from "../shared/entry-kinds";
import type {EntryKind} from "../shared/entry-kinds";
import {resolveKindIcon} from "./kind-icons";
import {useCanonText} from "./text";
import {useSameName} from "./same-name";
import {writeBlocked} from "./writable";
import {useWorldRead} from "./use-reads";
import {unboundView, viewContextProp, viewVisible} from "./view-visible";
import type {CanonWorld, ListHandle} from "./world";

/** 每层一次读多少项。 */
const PAGE = 100;
const ROOT = "";

/** 随窗口的视图状态。 */
export interface EntriesViewState {
    readonly expanded: ShallowRef<readonly string[]>;
    /** 作者是否已手动改动过展开状态，或已完成首次默认展开（人物）。 */
    readonly expandedTouched?: ShallowRef<boolean>;
    /** 最后打开的条目；不在树里了就不显示选中。 */
    readonly selected: ShallowRef<string | undefined>;
    /** 开着的新建条目对话框里填的东西；关着时为 null。 */
    readonly creating: ShallowRef<NewEntryDraft | null>;
    /** 新建窗口开着时又点了“新建”的次数：视图宿主据此把窗口提到最上（不重置草稿）。 */
    readonly raised?: ShallowRef<number>;
    /**
     * 树里选中的那一项所在的位置（它的上级，与不等于它种类的分组）：标题栏的“新建条目”预填成它，新建在它同一层（输出 4）。没选中、
     * 选中的不在树里时为 null。
     */
    readonly near: ShallowRef<NewEntryPlace | null>;
    /** 目录树，还是按分类平铺（“设定目录”）；树的展开态在换看法时留着。 */
    readonly mode: ShallowRef<EntriesMode>;
    /** 按分类时收起的种类。 */
    readonly collapsedKinds: ShallowRef<readonly string[]>;
    readonly finding: ShallowRef<boolean>;
    readonly query: ShallowRef<string>;
    readonly filter: ShallowRef<EntryFilter>;
}

export function entriesViewState(): EntriesViewState {
    return {expanded: shallowRef([]), expandedTouched: shallowRef(false), selected: shallowRef(undefined), creating: shallowRef(null), raised: shallowRef(0), near: shallowRef(null), mode: shallowRef("tree"), collapsedKinds: shallowRef([]), finding: shallowRef(false), query: shallowRef(""), filter: shallowRef(NO_FILTER)};
}

/** 统一「故事」侧栏顶部的无框总览入口项（`canon.sidebar-items`）。 */
export interface SidebarOverviewItem {
    readonly id: string;
    readonly title: Text;
    readonly icon: string;
    readonly command: string;
    readonly pageType?: string;
}

/** 首次打开侧栏时默认展开的分组（author-ui.md 输出 2）。 */
const DEFAULT_EXPANDED_FOLDERS: readonly string[] = [ENTRY_KINDS.person];

export interface EntriesViewHostOptions {
    /** 窗口没有绑定项目时为 null。 */
    readonly world: CanonWorld | null;
    readonly state: EntriesViewState;
    /** 打开条目页（命令 `nbook.canon.open-entry`）。 */
    readonly open: (id: string) => void;
    /** 顶部无框平铺总览入口（`canon.sidebar-items`，已按 `order` 再按贡献 id 排好）。 */
    readonly sidebarItems?: () => readonly SidebarOverviewItem[];
    /** 编辑器当前活动组的页面类型 id（空串或 null 表示普通文件或空组）。 */
    readonly activePageType?: () => string | null;
    /** 点击顶部总览入口执行其声明的命令。 */
    readonly runCommand?: (command: string) => void;
    /** 条目牵着几条伏笔；不给或没有来源时筛选里没有这一项。 */
    readonly foreshadows?: EntryForeshadowRegistry;
    /** 图鉴墙：页面类型 id 与打开它；不给时底下没有入口。 */
    readonly gallery?: {readonly page: string; readonly open: () => void};
    /** 新建条目：对话框组件、世界客户端的读取与本窗口的提示。不给时没有新建（只测树的场景）。 */
    readonly create?: {
        readonly dialog: Component;
        readonly call: CanonClient["call"];
        readonly notices: CanonNotices;
        /** 登记的条目种类（`canon.entry-kinds`，已并好、排好）；视图挂上时读一次。 */
        readonly kinds: () => readonly EntryKind[];
        /** 模块类型的图标（同条目页的分页）；不给时都是 `GROUP_ICON`。 */
        readonly iconOf?: (type: string) => string;
        /** 登记这个模块类型的插件 id：勾选列表按它分组；不给时都算“插件”。 */
        readonly componentPlugin?: (type: string) => string | null;
        /** 拖动放下的写入被拒：一条错误通知（标题是这次写入的标题）。不给时只丢掉。 */
        readonly failed?: (title: string, message: string) => void;
    };
}

/** 新建窗口已经开着：不重置作者填的草稿，让宿主把窗口提到最上。 */
function reraise(state: EntriesViewState): boolean {
    if (state.creating.value === null) return false;
    if (state.raised !== undefined) state.raised.value += 1;
    return true;
}

/**
 * 打开新建条目的对话框：给了 `parent`（右键“在它下面新建”）就建在它下面，上级的名字由视图宿主补上。没给时看入口：标题栏的“新建
 * 条目”（命令，`nearSelected`）建在树里选中的那一项同一层（输出 4）；树里右键空白处、分组行与空状态的按钮建在最上面一层。
 */
export function startNewEntry(state: EntriesViewState, parent: string | null, options: {readonly nearSelected?: boolean} = {}): void {
    if (reraise(state)) return;
    if (parent !== null) state.creating.value = emptyDraft({parent: {id: parent, name: ""}});
    else state.creating.value = emptyDraft(options.nearSelected === true ? (state.near.value ?? {}) : {});
}

/** 空状态的“新建人物”（author-ui.md 输出 37）：种类预填“人物”、分组跟着种类、勾上这个种类的默认模块。 */
export function startNewPerson(state: EntriesViewState, defaults: Readonly<Record<string, readonly string[]>>): void {
    if (reraise(state)) return;
    state.creating.value = {...withKind(emptyDraft(), ENTRY_KINDS.person, defaults), startKind: ENTRY_KINDS.person};
}

export function createEntriesViewHost(tree: Component, options: EntriesViewHostOptions): Component {
    return defineComponent({
        name: "EntriesViewHost",
        props: viewContextProp,
        setup(props) {
            const text = useCanonText();
            const port = useText();
            const {world, state} = options;
            if (world === null) return () => unboundView(text);

            // 视图停放、收起时不占着读取（输出 26）：读取层留着结果，回来时先显示旧的，同时重读。新建条目的对话框开着时要章表。
            const visible = viewVisible(props);
            const chapters = useWorldRead(world, "chapters", () => (visible.value || state.creating.value !== null ? {} : null));
            const position = computed(() => defaultPosition(chapters.value?.data?.items));
            const registered = options.create?.kinds() ?? [];
            const excludeKinds = [...new Set(hiddenEntryKinds(registered))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
            const queryKey = computed(() => JSON.stringify({position: position.value, excludeKinds}));

            // 每层一个分页读取；位置或隐藏种类变了全部换新的。展开列表里的条目 id 才读，收起的释放（读取层留着结果，再展开先显示旧的）。
            const handles = shallowRef(new Map<string, {readonly list: ListHandle<"tree">; readonly at: string}>());
            const sync = (): void => {
                const wanted = new Set(visible.value ? [ROOT, ...state.expanded.value.filter((id) => !id.startsWith("folder:"))] : []);
                const next = new Map<string, {readonly list: ListHandle<"tree">; readonly at: string}>();
                for (const [parent, held] of handles.value) {
                    if (wanted.has(parent) && held.at === queryKey.value) next.set(parent, held);
                    else held.list.release();
                }
                for (const parent of wanted) {
                    if (!next.has(parent)) {
                        next.set(parent, {
                            list: world.list("tree", {
                                parent: parent === ROOT ? null : parent,
                                position: position.value,
                                ...(excludeKinds.length > 0 ? {excludeKinds} : {}),
                            }, PAGE),
                            at: queryKey.value,
                        });
                    }
                }
                handles.value = next;
            };
            watch([() => state.expanded.value, queryKey, visible], sync, {immediate: true});
            // 首次打开（无作者手动收起记录时）默认展开「人物」分组（author-ui.md 输出 2）。
            let localTouched = state.expandedTouched?.value === true || state.expanded.value.length > 0;
            const markExpandedTouched = (): void => {
                localTouched = true;
                if (state.expandedTouched !== undefined) state.expandedTouched.value = true;
            };
            watch(() => {
                const root = handles.value.get(ROOT)?.list.state.value;
                return root === undefined ? null : {loading: root.loading, items: root.items};
            }, (root) => {
                if (localTouched || root === null || root.loading || root.items.length === 0) return;
                const folders = new Set(root.items.map((item) => item.folder).filter((folder) => folder !== ""));
                const initial = DEFAULT_EXPANDED_FOLDERS.filter((folder) => folders.has(folder)).map((folder) => `folder:${folder}`);
                markExpandedTouched();
                if (initial.length > 0) state.expanded.value = initial;
            }, {immediate: true});
            onBeforeUnmount(() => {
                for (const held of handles.value.values()) held.list.release();
            });

            const layers = computed<Record<string, EntryTreeLayer>>(() => {
                const result: Record<string, EntryTreeLayer> = {};
                for (const [parent, held] of handles.value) {
                    const page = held.list.state.value;
                    result[parent] = {
                        loading: page.loading,
                        remaining: page.data?.remaining ?? 0,
                        items: page.items.map((item): EntryTreeItem => ({id: item.id, name: item.nameAt ?? item.name, folder: item.folder, hasChildren: item.hasChildren, appeared: item.appeared ?? true, deleted: item.deleted})),
                    };
                }
                return result;
            });

            /* ---------- 按分类、搜索与筛选：读全了的平铺目录 ---------- */

            // 目录树只按展开的层读；这几样要整本书的条目（连字段与主文字），所以用到时才读，每次写入以后的重读也只在用着时有。
            const filtering = shallowRef(false);
            const wholeBook = computed(() => visible.value && (state.mode.value === "kind" || state.finding.value || filtering.value || filterCount(state.filter.value) > 0));
            const catalog = useEntryCatalog(world, () => wholeBook.value, excludeKinds);
            watch(() => filtering.value || state.filter.value.foreshadowed, (now) => {
                if (now) options.foreshadows?.want();
            }, {immediate: true});
            const foreshadows = computed(() => options.foreshadows?.counts.value ?? null);
            const items = computed(() => catalog.items.value ?? []);
            const registeredKinds = registered.map((kind) => kind.kind);
            const registeredKindIcons = new Map(registered.map((kind) => [kind.kind, kind.icon]));
            const panelKinds = computed(() => catalogKinds(items.value, registeredKinds).map((kind) => ({...kind, iconClass: resolveKindIcon(kind.kind, registeredKindIcons.get(kind.kind))})));
            const narrowing = computed(() => (state.finding.value && state.query.value.trim() !== "") || filterCount(state.filter.value) > 0);
            const hits = computed(() => (narrowing.value && catalog.items.value !== null ? matchCatalog(items.value, state.finding.value ? state.query.value : "", state.filter.value, foreshadows.value) : null));
            /** 树根这一层读到的分组，按读到的先后：命中的树照它分组与排列。 */
            const rootFolders = computed(() => new Map((handles.value.get(ROOT)?.list.state.value.items ?? []).map((item) => [item.id, item.folder])));
            /** 不是原样的目录树时画的那一棵；还没读全时为 null。 */
            const derived = computed<CatalogTree | null>(() => {
                if (catalog.items.value === null) return null;
                if (state.mode.value === "kind") return kindTree(hits.value ?? items.value, registeredKinds, narrowing.value ? [] : state.collapsedKinds.value, text("entriesPanel.unsorted"));
                return hits.value === null ? null : hitTree(items.value, hits.value, rootFolders.value);
            });
            const plainTree = computed(() => state.mode.value === "tree" && !narrowing.value);
            const shownLayers = computed<Readonly<Record<string, EntryTreeLayer>>>(() => (plainTree.value ? layers.value : (derived.value?.layers ?? {[ROOT]: {items: [], remaining: 0, loading: true}})));
            const shownExpanded = computed(() => (plainTree.value ? state.expanded.value : (derived.value?.expanded ?? [])));
            const setExpanded = (value: readonly string[]): void => {
                if (plainTree.value) {
                    markExpandedTouched();
                    state.expanded.value = value;
                    return;
                }
                // 搜索与筛选的结果总是全展开；按分类时记下收起了哪几类。
                if (state.mode.value !== "kind" || narrowing.value) return;
                state.collapsedKinds.value = (derived.value?.layers[ROOT]?.items ?? []).map((item) => item.folder).filter((folder, index, all) => all.indexOf(folder) === index && !value.includes(`${FOLDER_PREFIX}${folder}`));
            };
            const openEntry = (id: string): void => {
                state.selected.value = id;
                options.open(id);
            };

            const head = props.context === undefined ? null : viewHeadOf(props.context);

            const selected = computed(() => {
                const id = state.selected.value;
                return id !== undefined && Object.values(shownLayers.value).some((layer) => layer.items.some((item) => item.id === id)) ? id : undefined;
            });
            // 选中的那一项在哪一层、哪个分组：标题栏的“新建条目”照它预填（startNewEntry）。分组等于它种类的是缺省（作者没改过），
            // 不预填，让新条目的分组照旧跟着新条目的种类；上级的名字从上一层里读到的那一项取。
            const near = computed<NewEntryPlace | null>(() => {
                const id = selected.value;
                if (id === undefined) return null;
                const all = [...handles.value.values()].flatMap((held) => held.list.state.value.items);
                for (const [parent, held] of handles.value) {
                    const item = held.list.state.value.items.find((candidate) => candidate.id === id);
                    if (item === undefined) continue;
                    const above = parent === ROOT ? undefined : all.find((candidate) => candidate.id === parent);
                    return {parent: parent === ROOT ? null : {id: parent, name: above?.nameAt ?? above?.name ?? ""}, ...(item.folder === item.type ? {} : {folder: item.folder})};
                }
                return null;
            });
            watch(near, (place) => {
                state.near.value = place;
            }, {immediate: true});

            /* ---------- 新建条目 ---------- */

            const create = options.create;
            // 对话框开着时才读登记的类型；关上就释放。
            let componentsRead: ReturnType<typeof world.read<"components">> | null = null;
            const components = shallowRef<readonly ComponentType[]>([]);
            watch(() => state.creating.value !== null, (open) => {
                if (open && create !== undefined && componentsRead === null) {
                    componentsRead = world.read("components", {});
                    watch(componentsRead.state, (read) => {
                        components.value = read.data?.items ?? [];
                    }, {immediate: true});
                } else if (!open && componentsRead !== null) {
                    componentsRead.release();
                    componentsRead = null;
                }
            }, {immediate: true});
            onBeforeUnmount(() => componentsRead?.release());
            // 种类的候选与默认模块：登记的种类挂上时读一次（只在装插件时变）；默认模块只留读到了的类型（输入一节：没登记、不可用的当作没写）。
            // `registered` 已在上方读取，供树 `excludeKinds` 与默认模块共用。
            const kindDefaults = computed<Record<string, readonly string[]>>(() => {
                const available = new Set(components.value.map((type) => type.id));
                return Object.fromEntries(registered.map((kind) => [kind.kind, defaultComponents(registered, kind.kind, available)]));
            });
            // 登记的类型是对话框开了才读的：“新建人物”预填时可能还没读到，读到以后把还跟着默认的勾选补上（作者动过的不动）。
            watch(kindDefaults, (next, previous) => {
                const draft = state.creating.value;
                if (draft === null || draft.typesTouched) return;
                const kind = draft.kindChosen;
                if (draft.types.join("\u0000") !== (byKind(previous ?? {}, kind) ?? []).join("\u0000")) return;
                const types = byKind(next, kind) ?? [];
                if (types.join("\u0000") !== draft.types.join("\u0000")) state.creating.value = {...draft, types: [...types]};
            });
            // 勾选列表的各行与每个登记的种类的模板（输出 4）：新建时没有“已添加”。
            const checklist = computed<ChecklistItem[]>(() => components.value.map((type) => ({
                value: type.id,
                label: type.label,
                iconClass: create?.iconOf?.(type.id) ?? GROUP_ICON,
                group: checklistGroup(create?.componentPlugin?.(type.id) ?? null),
                kinds: type.kinds ?? [],
                present: false,
                restore: false,
            })));
            const presets = computed<Record<string, readonly ChecklistPreset[]>>(() => {
                const available = new Set(components.value.map((type) => type.id));
                return Object.fromEntries(registered.map((kind) => [kind.kind, kindPresets(registered, kind.kind, available)]));
            });
            const saving = shallowRef(false);
            const error = shallowRef("");
            // 窗口开着时又点了“新建”：提到最上，不开第二个（`startNewEntry` 没有重置草稿）。
            const creatingWindow = shallowRef<{raise(): void} | null>(null);
            watch(() => state.raised?.value, () => creatingWindow.value?.raise());
            /** 已读到的条目：用过的种类与分组的候选，右键新建时上级的名字。 */
            const known = computed(() => [...handles.value.values()].flatMap((held) => held.list.state.value.items).filter((item) => !item.deleted));
            // 右键“在它下面新建”只给了上级的 id：名字从读到的条目里补上（对话框的上级一项与段头要写名字）。
            watch(() => state.creating.value, (draft) => {
                if (draft === null || draft.parent === null || draft.parentName !== "") return;
                const found = known.value.find((item) => item.id === draft.parent);
                if (found !== undefined) state.creating.value = {...draft, parentName: found.nameAt ?? found.name};
            }, {immediate: true});
            // 上级条目、是谁的马甲按名字与别名在整个世界里找（同移动对话框），不只限树里读到的条目。
            const finder = (query: string) => (create === undefined ? Promise.resolve({ok: true as const, items: []}) : create.call("findEntries", {query, position: position.value, limit: 20}).then((found) => (found.ok
                ? {ok: true as const, items: found.value.items.map((item) => foundCandidate(item, {alias: (alias) => port.t(text("entryPicker.alias", {alias})), unappeared: port.t(text("entries.unappeared"))}))}
                : {ok: false as const, reason: port.t(failureText(found.failure).text)})));
            const parentFind = useEntryFind(() => finder);
            const sameAsFind = useEntryFind(() => finder);
            const sameName = useSameName({
                call: create?.call ?? (async () => ({ok: false, failure: {code: "world-unavailable"}}) as never),
                position: () => position.value,
                name: () => (create === undefined ? null : state.creating.value?.name ?? null),
                kind: () => state.creating.value?.kind ?? "",
            });
            const confirm = async (): Promise<void> => {
                const draft = state.creating.value;
                if (create === undefined || draft === null || saving.value) return;
                saving.value = true;
                error.value = "";
                if (!await sameName.confirm()) {
                    saving.value = false;
                    return;
                }
                // 选了出场的章：先按那一章开头现在的换算取点（`chapterStartPoint`）。
                const point = draft.appears === null ? undefined : await chapterStartPoint(create.call, draft.appears);
                if (point !== undefined && !point.ok) {
                    saving.value = false;
                    error.value = port.t(failureText(point.failure).text);
                    return;
                }
                const op = newEntryOp(draft, point?.value);
                const title = text("newEntry.saved", {name: op.entry.name});
                // 全是新建的一批不用读到的版本（canon.revisions 输出 25）；顺序由内核排在同层最后。
                const result = await world.write("editEntries", {input: {requestId: `new-entry-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", title, ops: [op]}});
                saving.value = false;
                if (!result.ok) {
                    error.value = port.t(failureText(result.failure).text);
                    return;
                }
                const id = result.value.ids[op.id] ?? op.id;
                state.creating.value = null;
                // 树里看得见它：展开它的上级（根下是它的分组）。
                const opened = op.entry.parent === null || op.entry.parent === undefined ? `folder:${op.entry.folder ?? op.entry.kind}` : op.entry.parent;
                if (!state.expanded.value.includes(opened)) state.expanded.value = [...state.expanded.value, opened];
                state.selected.value = id;
                // 条目页随后才挂上（命令、页面按需加载）：提示直接交给它，不按“现在有没有页面挂着”走工作台通知。
                create.notices.show({revision: result.value.revision, title}, {page: true});
                options.open(id);
            };

            /* ---------- 拖动放下（输出 61） ---------- */

            const moving = shallowRef(false);
            const placeOp = (placement: EntryPlacement): Extract<EntryOp, {op: "place"}> => ({
                op: "place",
                entry: placement.entry,
                parent: placement.parent,
                ...(placement.folder === undefined ? {} : {folder: placement.folder}),
                ...(placement.after === undefined ? {} : {after: placement.after}),
            });
            /** 一次写入、一条修订：接替位置的那一条（拖走一组的第一个条目时）在前，被拖的在后（见 entry-drop.ts 的文件头）。 */
            const move = async ({placement, keep}: EntryMove): Promise<void> => {
                if (create === undefined || moving.value) return;
                const all = [...handles.value.values()].flatMap((held) => held.list.state.value.items);
                const found = all.find((item) => item.id === placement.entry);
                const title = text("entries.moved", {name: found?.nameAt ?? found?.name ?? ""});
                // 落点按树上各层读到的顺序算：以读到的最旧那一层为准，那之后被拖的条目在别处改过就被拒（version-conflict）。
                const versions = [...handles.value.values()].map((held) => held.list.state.value.data?.version).filter((version) => version !== undefined);
                if (versions.length === 0) return;
                // 放下到写完之间不再起拖：树还是旧的，接着拖算出的位置会按旧的同级排。
                moving.value = true;
                const result = await world.write("editEntries", {input: {requestId: `move-entry-${crypto.randomUUID()}`, by: {kind: "author"}, what: "edit", title, baseVersion: Math.min(...versions), ops: [...(keep === null ? [] : [placeOp(keep)]), placeOp(placement)]}});
                moving.value = false;
                if (!result.ok) {
                    create.failed?.(port.t(title), port.t(failureText(result.failure).text));
                    return;
                }
                create.notices.show({revision: result.value.revision, title});
            };

            const blockedText = (): string => {
                const blocked = writeBlocked(world);
                return blocked === null ? "" : port.t(blocked);
            };
            const overviewNav = () => {
                const items = options.sidebarItems?.() ?? [];
                if (items.length === 0) return null;
                const active = options.activePageType?.() || null;
                return h("nav", {
                    class: "relative flex shrink-0 flex-col gap-0.5 px-1.5 py-2 after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-[var(--border-w)] after:bg-[color-mix(in_srgb,var(--divider)_72%,transparent)]",
                    "aria-label": port.t(text("views.entries.overviewLabel")),
                    "data-sidebar-items": "",
                }, items.map((item) => {
                    const isActive = item.pageType !== undefined && active === item.pageType;
                    return h("button", {
                        key: item.id,
                        type: "button",
                        class: [
                            "flex h-7 w-full items-center gap-2 rounded-[var(--radius-control)] px-2 text-left text-[length:var(--text-sm)] transition-[background-color,color] duration-[var(--motion-fast)] ease-[var(--ease-layout)] nb-ui-focus-ring",
                            isActive
                                ? "bg-[var(--accent-bg)] font-medium text-[var(--accent-text)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]",
                        ],
                        "data-sidebar-item": item.id,
                        "data-active": isActive ? "true" : undefined,
                        "aria-current": isActive ? "page" : undefined,
                        onClick: () => options.runCommand?.(item.command),
                    }, [
                        h("span", {class: [item.icon, "size-4 shrink-0", isActive ? "text-[var(--accent-text)]" : "text-[var(--text-muted)]"], "aria-hidden": "true"}),
                        h("span", {class: "min-w-0 truncate"}, port.t(item.title)),
                    ]);
                }));
            };

            // 视图声明 `layout: "fill"`：外壳不替它滚，撑满视图的高度，树在自己里面滚。
            return () => h("div", {class: "flex h-full min-h-0 flex-col"}, [
                overviewNav(),
                h(EntriesPanel, {
                    class: "min-h-0 flex-1",
                    mode: state.mode.value,
                    finding: state.finding.value,
                    query: state.query.value,
                    filter: state.filter.value,
                    kinds: panelKinds.value,
                    volumes: catalog.volumes.value,
                    hits: hits.value?.length ?? null,
                    total: catalog.items.value === null ? null : items.value.length,
                    linkable: foreshadows.value !== null,
                    creatable: create !== undefined,
                    blockedReason: blockedText(),
                    gallery: options.gallery === undefined ? null : {active: options.activePageType?.() === options.gallery.page},
                    headSlots: head?.slots.value ?? null,
                    "onUpdate:mode": (value: EntriesMode) => {
                        state.mode.value = value;
                    },
                    "onUpdate:finding": (value: boolean) => {
                        state.finding.value = value;
                        if (!value) state.query.value = "";
                    },
                    "onUpdate:query": (value: string) => {
                        state.query.value = value;
                    },
                    "onUpdate:filter": (value: EntryFilter) => {
                        state.filter.value = value;
                    },
                    onCreate: () => startNewEntry(state, null, {nearSelected: true}),
                    onOpenFirst: () => {
                        const first = hits.value?.[0];
                        if (first !== undefined) openEntry(first.id);
                    },
                    onFiltering: (open: boolean) => {
                        filtering.value = open;
                    },
                    onOpenGallery: () => options.gallery?.open(),
                }, {default: () => h(tree, {
                    class: "min-h-0 flex-1",
                    layers: shownLayers.value,
                    disconnected: world.connection.value === "ended",
                    onRetry: () => void world.retry(),
                    expanded: shownExpanded.value,
                    ...(selected.value === undefined ? {} : {selected: selected.value}),
                    "onUpdate:expanded": setExpanded,
                    onOpen: openEntry,
                    // 只有原样的目录树分页；按分类与命中的树是读全了再画的，没有“再显示”。
                    onMore: (parent: string | null) => void handles.value.get(parent ?? ROOT)?.list.more(),
                    ...(create === undefined ? {} : {
                        creatable: true,
                        blockedReason: blockedText(),
                        onCreate: (parent: string | null) => startNewEntry(state, parent),
                        // 位置只在原样的目录树里说得清：按分类与命中的树里缺了同级，放下去算不出真正的先后。
                        movable: plainTree.value && writeBlocked(world) === null && !moving.value,
                        onMove: (next: EntryMove) => void move(next),
                        // 空状态的“新建人物”只在“人物”这个种类登记了时有（输出 37）。
                        createPerson: registered.some((kind) => kind.kind === ENTRY_KINDS.person),
                        onCreatePerson: () => startNewPerson(state, kindDefaults.value),
                    }),
                })}),
                create === undefined || state.creating.value === null ? null : h(create.dialog, {
                    ref: creatingWindow,
                    open: true,
                    draft: state.creating.value,
                    kinds: [...new Set([...registered.map((kind) => kind.kind), ...known.value.map((item) => item.type).filter((kind) => kind !== "")])],
                    kindDefaults: kindDefaults.value,
                    folders: [...new Set(known.value.map((item) => item.folder).filter((folder) => folder !== ""))],
                    parentResults: parentFind.results.value,
                    sameAsResults: sameAsFind.results.value,
                    onSearchParent: parentFind.search,
                    onSearchSameAs: sameAsFind.search,
                    items: checklist.value,
                    kindPresets: presets.value,
                    chapters: chapters.value?.data?.items ?? [],
                    saving: saving.value,
                    error: error.value,
                    sameName: sameName.found.value,
                    onOpenSame: (id: string) => {
                        state.creating.value = null;
                        openEntry(id);
                    },
                    "onUpdate:draft": (draft: NewEntryDraft) => {
                        state.creating.value = draft;
                    },
                    "onUpdate:open": (open: boolean) => {
                        if (!open && !saving.value) state.creating.value = null;
                    },
                    onConfirm: () => void confirm(),
                }),
            ]);
        },
    });
}
