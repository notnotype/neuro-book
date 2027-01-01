/**
 * 工作台双维与场景状态 store（w00066/t05）：
 * - 持久化 `mode`（`"scene"` 默认 / `"ide"`）与 `activeSceneId`（默认写作景，所选场景不存在时自动回落到首个已注册场景）；
 * - 收集并排序所有 `workbench.scenes` 贡献声明（内置与第三方插件，不写死 3 个），同时预留 `registerCustomScene` / `unregisterCustomScene` 接口供后续用户保存自定义场景；
 * - 持久化场景自己的摆法（右侧视图是右岛还是浮着、浮在哪），按场景各一份；
 * - 维护每个场景内的临时开关覆盖（左岛换看哪个视图、右栏按需打开哪个视图、Agent 景的对照文档、底部面板等），不污染底层 IDE 布局文档；
 *   每个场景停在哪个编辑器标签不在这里，见 `scene-tabs.ts`。
 */

import {manifestFormat} from "@notnotype/nb-plugin-format/neurobook";
import {computed, effect, shallowRef} from "@vue/reactivity";

import type {ContributionDescriptor} from "@notnotype/nb-runtime/plugins";
import type {LayoutFloatRect} from "@notnotype/nb-workbench-layout";

import {defineStore} from "nbook/shared/store/store";

import {DEFAULT_SCENE_ID} from "../../shared/scenes";
import type {SceneDeclaration, SceneViewForm, WorkbenchMode} from "../../shared/scenes";
import {COMPANION_STATE_RECORDS, SCENE_ARRANGEMENT_RECORDS, SCENE_PANEL_RECORDS, SCENE_STATE_RECORDS} from "./records";
import type {CompanionStateRecord, SceneArrangement, SceneArrangementsRecord, ScenePanelStateRecord, ScenePartPlacement, SceneStateRecord} from "./records";
import {SCENE_NARROW_WIDTH} from "./scene-floats";

/** 第三方场景未写 `order` 时的缺省排序，排在内置场景之后（同视图缺省 1000）。 */
const THIRD_PARTY_SCENE_ORDER = 1000;

export interface SceneEntry {
    readonly id: string;
    readonly plugin: string;
    readonly order: number;
    readonly custom: boolean;
    readonly declaration: SceneDeclaration;
}

/** 从已接受的 `workbench.scenes` 贡献构建排序后的场景列表。 */
export function buildSceneCatalog(contributions: ReadonlyArray<ContributionDescriptor<SceneDeclaration>>): ReadonlyArray<SceneEntry> {
    return contributions
        .map((contribution): SceneEntry => ({
            id: contribution.id,
            plugin: contribution.plugin,
            order: contribution.declaration.order ?? (manifestFormat.isBuiltinId(contribution.plugin) ? 0 : THIRD_PARTY_SCENE_ORDER),
            custom: false,
            declaration: contribution.declaration,
        }))
        .sort(compareScenes);
}

function compareScenes(left: SceneEntry, right: SceneEntry): number {
    return left.order - right.order || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

// 桌面首启收起成右下角的胶囊：展开的浮窗会压住稿面右侧的正文，用户点胶囊或标题栏入口再展开（开发者 2026-12-17 定）。
const INITIAL_COMPANION: CompanionStateRecord = {mode: "collapsed", restore: "float", position: null};

/**
 * 记录还没有时的缺省，来自首次引导里选的两项写作偏好（`nbook.onboarding`）：新作品按 `mode` 开；搭子按 `assist` 呈现，
 * 纯手搓隐藏（外壳不画搭子与标题栏入口），轻量协作收成胶囊，深度共创直接展开浮窗。只是缺省：用户在这个窗口里自己动过之后
 * 记录就存在了，缺省不再影响它。
 */
export interface SceneDefaults {
    readonly mode: WorkbenchMode;
    readonly assist: "manual" | "light" | "deep";
}

const INITIAL_DEFAULTS: SceneDefaults = {mode: "scene", assist: "light"};

/**
 * 禅模式（写作景只剩一张稿纸）自己的一份开合。进去时全收着，出来就丢掉：剧情、写作助手、目录在普通工作台里开没开、浮在哪，都不经它改，
 * 所以退出后原样回来。只在内存里，刷新回到普通工作台。
 */
export interface ZenState {
    /** 左边的目录抽屉。 */
    readonly directory: boolean;
    /** 开着的按需视图（本章剧情）；null 是收着。 */
    readonly auxView: string | null;
    /** 它的浮窗拖到哪、多大；null 是没动过。 */
    readonly auxRect: LayoutFloatRect | null;
    /** 从它里面分出来的几面怎么摆；这里没有右岛，只有叠着与浮着。 */
    readonly parts: Readonly<Record<string, ScenePartPlacement>>;
    readonly companion: boolean;
    readonly companionPosition: CompanionStateRecord["position"];
    readonly companionSize?: CompanionStateRecord["size"];
    /** 正文里的全部标记暂时不画。 */
    readonly marksHidden: boolean;
}

const INITIAL_ZEN: ZenState = {directory: false, auxView: null, auxRect: null, parts: {}, companion: false, companionPosition: null, marksHidden: false};

export interface LiftedPart {
    readonly viewId: string;
    /** 从主视图里拿起来的，窗从哪里起；拖的是已经浮着的窗时为 null。 */
    readonly rect: LayoutFloatRect | null;
    /** 拿起来的只是它露出来的一截：`rect` 的高是最多能到多高，窗跟着内容长。 */
    readonly peek?: boolean;
    /** 此刻停在主视图上面，松手就叠回去。 */
    readonly returning: boolean;
    /** 已经松手，正滑进原处：第几次。滑到位时只清自己这一次的，中途又拿起来的不动。 */
    readonly landing?: number;
}

/** 场景内的临时交互覆写，除了 `arrangement` 都只在内存里；都不改写用户 IDE 布局记录。 */
export interface SceneEphemeralState {
    /** 正在禅模式里；null 是普通工作台。换场景、换模式时回到 null。 */
    readonly zen: ZenState | null;
    /** 左岛换看的视图（键为场景 id，值是场景 `sidebarTabs` 里的一个）；没有这一键就是缺省的那个。 */
    readonly sidebarView: Readonly<Record<string, string>>;
    /** 右栏按需打开着的视图（键为场景 id，值是场景 `onDemandAuxViews` 里的一个）；没有这一键就是收着。 */
    readonly auxView: Readonly<Record<string, string>>;
    /** 正拿在手里、还没放下的一面：按浮着画，跟着指针。放下才记成摆法，取消就当没发生过。 */
    readonly lifted: LiftedPart | null;
    /** 场景自己的摆法（键为场景 id），存着的那份读入后放在这里；没有这一键就是缺省的摆法。读它经 `sceneAuxPlacement`。 */
    readonly arrangement: Readonly<Record<string, SceneArrangement>>;
    /** Agent 景按需打开的对照编辑区。 */
    readonly stageEditorOpen: boolean;
    /** 场景模式持久记住的底部面板开合（与 IDE 布局独立，缺省收起）。 */
    readonly scenePanelOpen?: boolean;
    /** 场景内用户显式打开/关闭的底部面板（键为场景 id，覆盖 `scenePanelOpen`）。 */
    readonly panelOpen: Readonly<Record<string, boolean>>;
    /** 场景底部面板当前选中的容器 id（不改写 IDE 布局）；null 表示按场景声明或默认。 */
    readonly panelContainer?: string | null;
    /** 场景底部面板显式打开的视图 id（待命视图或被 IDE 移走时由投影借回底部面板）；不改写 IDE 布局。 */
    readonly panelView?: string | null;
    /** 场景底部面板自己记住的高度（px，不改写 IDE 布局）；null 表示走缺省高度。 */
    readonly panelHeight?: number | null;
    /** 场景内用户显式隐藏/显示的侧栏（键为场景 id）。 */
    readonly sidebarHidden: Readonly<Record<string, boolean>>;
    /** Agent 景右轨默认展开联系人与会话列表；用户主动收起时记为 true。 */
    readonly agentRailCollapsed: boolean;
    /** 主舞台换看的右栏容器（键为场景 id）；没有这一键、或那个容器已经不在右栏时是消息视图。 */
    readonly stageContainer: Readonly<Record<string, string>>;
}

const INITIAL_EPHEMERAL: SceneEphemeralState = {
    zen: null,
    sidebarView: {},
    auxView: {},
    lifted: null,
    arrangement: {},
    stageEditorOpen: false,
    scenePanelOpen: false,
    panelOpen: {},
    panelContainer: null,
    panelView: null,
    panelHeight: null,
    sidebarHidden: {},
    agentRailCollapsed: false,
    stageContainer: {},
};

/** 去掉一个键；没有这个键时交回同一个对象，读它的不重算。 */
function without<T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> {
    if (!(key in record)) return record;
    const {[key]: _dropped, ...rest} = record;
    return rest;
}

/** 左岛此刻看的视图：用户换过就是换的那个，否则是 `sidebarTabs` 的第一个；场景没有声明 `sidebarTabs` 时为 null。 */
export function sceneSidebarView(scene: SceneEntry, ephemeral: SceneEphemeralState): string | null {
    const tabs = scene.declaration.sidebarTabs ?? [];
    // 禅模式的抽屉只放目录（缺省的那个）。
    if (ephemeral.zen !== null) return tabs[0] ?? null;
    const chosen = ephemeral.sidebarView[scene.id];
    return chosen !== undefined && tabs.includes(chosen) ? chosen : (tabs[0] ?? null);
}

/** 右栏此刻按需打开着的视图；收着、或声明里没有它时为 null。 */
export function sceneAuxView(scene: SceneEntry, ephemeral: SceneEphemeralState): string | null {
    const open = ephemeral.zen === null ? ephemeral.auxView[scene.id] : (ephemeral.zen.auxView ?? undefined);
    return open !== undefined && (scene.declaration.onDemandAuxViews ?? []).includes(open) ? open : null;
}

const DEFAULT_AUX_PLACEMENT: SceneArrangement["aux"] = {form: "island", position: null};

const placementOf = ({x, y, width, height}: LayoutFloatRect): Pick<SceneArrangement["aux"], "position" | "size"> => ({position: {x, y}, size: {width, height}});

type PlacementLike = Pick<ScenePartPlacement, "form" | "position" | "size" | "card">;
const samePlacement = (a: PlacementLike, b: PlacementLike): boolean => a.form === b.form && a.position?.x === b.position?.x && a.position?.y === b.position?.y
    && a.size?.width === b.size?.width && a.size?.height === b.size?.height && a.card?.width === b.card?.width && a.card?.height === b.card?.height;

/** 右侧按需打开的视图在这个场景里怎么摆。禅模式只有浮着这一种（放一座岛要挪稿纸），位置与大小是它自己的。 */
export function sceneAuxPlacement(scene: SceneEntry, ephemeral: SceneEphemeralState): SceneArrangement["aux"] {
    if (ephemeral.zen === null) return ephemeral.arrangement[scene.id]?.aux ?? DEFAULT_AUX_PLACEMENT;
    return {form: "float", ...(ephemeral.zen.auxRect === null ? {position: null} : placementOf(ephemeral.zen.auxRect))};
}

/** 右侧按需打开的视图此刻要浮着的话，是哪个；收着、或摆成右岛时为 null。`width` 是画布或窗口的宽，0 是还没量到。 */
export function sceneAuxFloat(scene: SceneEntry, ephemeral: SceneEphemeralState, width: number): string | null {
    const narrow = width > 0 && width < SCENE_NARROW_WIDTH;
    return narrow || sceneAuxPlacement(scene, ephemeral).form === "float" ? sceneAuxView(scene, ephemeral) : null;
}

const DEFAULT_PART: ScenePartPlacement = {form: "stacked", position: null};
const partsOf = (sceneId: string, ephemeral: SceneEphemeralState): Readonly<Record<string, ScenePartPlacement>> => (ephemeral.zen === null ? ephemeral.arrangement[sceneId]?.parts : ephemeral.zen.parts) ?? {};

/** 场景右侧的一块：`from` 为 null 是按需打开的那个主视图，否则是从 `from` 里分出来的一面。 */
export interface ScenePiece {
    readonly viewId: string;
    readonly from: string | null;
    readonly form: SceneViewForm;
    /** 能停进右岛（主视图总能）。 */
    readonly dockable: boolean;
    /** 叠着时左右各缩进多少（场景声明的）；主视图与没声明的没有。 */
    readonly inset?: number | undefined;
    readonly placement: Omit<ScenePartPlacement, "form">;
}

/**
 * 场景右侧此刻的每一块，主视图在前。叠着的那几面也在里面：它们能单独摆，只是还没有。主视图收着时只剩浮着的那几面：它们各是一扇窗，不跟着它收。
 * `width` 是画布或窗口的宽，0 是还没量到；窄窗口里只有主视图的浮窗，那几面不能单独摆、不在里面。
 */
export function scenePieces(scene: SceneEntry, ephemeral: SceneEphemeralState, width: number): ReadonlyArray<ScenePiece> {
    const main = sceneAuxView(scene, ephemeral);
    const narrow = width > 0 && width < SCENE_NARROW_WIDTH;
    const parts = partsOf(scene.id, ephemeral);
    const {lifted} = ephemeral;
    return [
        ...(main === null ? [] : [{viewId: main, from: null, form: sceneAuxFloat(scene, ephemeral, width) === null ? "island" : "float", dockable: true, placement: sceneAuxPlacement(scene, ephemeral)} satisfies ScenePiece]),
        ...(narrow ? [] : (scene.declaration.detachableViews ?? [])).flatMap(({view, from, dockable = true, inset}): ScenePiece[] => {
            const placement = lifted?.viewId === view && lifted.rect !== null ? {form: "float" as const, ...placementOf(lifted.rect), ...(lifted.peek === true ? {size: undefined, card: {width: lifted.rect.width, height: lifted.rect.height}} : {})} : (parts[view] ?? DEFAULT_PART);
            const form = placement.form === "island" && (ephemeral.zen !== null || !dockable) ? "stacked" : placement.form;
            return from === main || (main === null && form === "float") ? [{viewId: view, from, form, dockable, inset, placement}] : [];
        }),
    ];
}

function defineSceneStore(bound: boolean) {
    return defineStore("workbench-scene", ({persist}) => {
        const field = persist<SceneStateRecord>(SCENE_STATE_RECORDS[bound ? "project" : "user"], {
            initial: {mode: "scene", activeSceneId: DEFAULT_SCENE_ID},
        });
        const panelField = persist<ScenePanelStateRecord>(SCENE_PANEL_RECORDS[bound ? "project" : "user"], {
            initial: {open: false},
        });
        const companionField = persist<CompanionStateRecord>(COMPANION_STATE_RECORDS[bound ? "project" : "user"], {initial: INITIAL_COMPANION});
        const arrangementField = persist<SceneArrangementsRecord>(SCENE_ARRANGEMENT_RECORDS[bound ? "project" : "user"], {initial: {scenes: {}}});
        const defaults = shallowRef<SceneDefaults>(INITIAL_DEFAULTS);
        /** 读到的或用户动过的记录；还没有时为 null，呈现取缺省。 */
        const companionLocal = shallowRef<CompanionStateRecord | null>(null);
        const companionCurrent = computed<CompanionStateRecord>(() => companionLocal.value ?? (defaults.value.assist === "deep" ? {mode: "float", restore: "float", position: null} : INITIAL_COMPANION));
        /** 纯手搓且这个窗口里没有动过搭子：不出现搭子。 */
        const companionHidden = computed(() => companionLocal.value === null && companionField.ready && defaults.value.assist === "manual");
        const declared = shallowRef<ReadonlyArray<SceneEntry>>([]);
        const custom = shallowRef<ReadonlyArray<SceneEntry>>([]);
        const local = shallowRef<SceneStateRecord | null>(null);
        const current = computed<SceneStateRecord>(() => local.value ?? {mode: defaults.value.mode, activeSceneId: DEFAULT_SCENE_ID});
        const ephemeral = shallowRef<SceneEphemeralState>(INITIAL_EPHEMERAL);
        /** 最近一次换场景或换模式是怎么来的：按“场景 | IDE”（`mode`）还是点名去某个场景（`scene`）。只在内存里，`scene-tabs.ts` 读它。 */
        const arrivedBy = shallowRef<"mode" | "scene">("scene");

        // 首次从持久化记录读入一次（同 layout-doc-store：不在打开后被别的窗口强行拉走）。
        let opened = false;
        effect(() => {
            if (opened || !field.ready) return;
            opened = true;
            if (field.base?.status === "ok") local.value = field.base.value;
        });

        let panelOpened = false;
        let panelTouched = false;
        effect(() => {
            if (panelOpened || !panelField.ready) return;
            panelOpened = true;
            if (!panelTouched && panelField.base?.status === "ok") {
                const saved = panelField.base.value;
                ephemeral.value = {
                    ...ephemeral.value,
                    scenePanelOpen: saved.open,
                    panelHeight: saved.height ?? null,
                    panelContainer: saved.container ?? null,
                };
            }
        });

        let companionOpened = false;
        effect(() => {
            if (companionOpened || !companionField.ready) return;
            companionOpened = true;
            if (companionField.base?.status === "ok") companionLocal.value = companionField.base.value;
        });

        let arrangementOpened = false;
        effect(() => {
            if (arrangementOpened || !arrangementField.ready) return;
            arrangementOpened = true;
            // 读完之前用户已经摆过的场景以用户的为准。
            if (arrangementField.base?.status === "ok") ephemeral.value = {...ephemeral.value, arrangement: {...arrangementField.base.value.scenes, ...ephemeral.value.arrangement}};
        });

        const scenes = computed<ReadonlyArray<SceneEntry>>(() => [...declared.value, ...custom.value].sort(compareScenes));
        const mode = computed<WorkbenchMode>(() => current.value.mode);

        /** 当前生效的场景 id：若已记录的场景不存在于目录中，自动回落到默认场景或首个已注册场景，不立刻写回覆盖原记录（遵守 frontend.md 存储规则）。 */
        const activeScene = computed<SceneEntry | null>(() => {
            const list = scenes.value;
            if (list.length === 0) return null;
            return list.find((entry) => entry.id === current.value.activeSceneId)
                ?? list.find((entry) => entry.id === DEFAULT_SCENE_ID)
                ?? list[0]
                ?? null;
        });
        const activeSceneId = computed<string>(() => activeScene.value?.id ?? DEFAULT_SCENE_ID);
        const ready = computed(() => field.ready && panelField.ready);
        /**
         * 沉浸的稿面（写作景）旁边，右缘此刻被右岛或展开的搭子占着：批注页边让给它。IDE 模式与别的场景里没有稿纸要让，
         * 恒为假。
         */
        const rightEdgeTaken = computed(() => {
            const scene = activeScene.value;
            if (mode.value !== "scene" || scene === null || scene.declaration.focusEditor !== true) return false;
            return sceneAuxView(scene, ephemeral.value) !== null || (!companionHidden.value && companion.value.mode !== "collapsed");
        });

        const zen = computed<ZenState | null>(() => ephemeral.value.zen);
        function setZen(next: ZenState | null): void {
            if (ephemeral.value.zen !== next) ephemeral.value = {...ephemeral.value, zen: next};
        }
        /** 改禅模式自己的那一份；不在禅模式里时什么都不做，交回 false，调用方照普通工作台走。 */
        function patchZen(patch: Partial<ZenState>): boolean {
            const now = ephemeral.value.zen;
            if (now === null) return false;
            setZen({...now, ...patch});
            return true;
        }

        function setLifted(next: LiftedPart | null): void {
            if (ephemeral.value.lifted !== next) ephemeral.value = {...ephemeral.value, lifted: next};
        }

        function commitState(next: SceneStateRecord): void {
            setZen(null);
            setLifted(null);
            if (next.mode === current.value.mode && next.activeSceneId === current.value.activeSceneId) return;
            local.value = next;
            void field.commit(() => next);
        }

        function commitPanelPatch(patch: Partial<ScenePanelStateRecord>): void {
            panelTouched = true;
            void panelField.commit((base) => {
                const existing: ScenePanelStateRecord = base ?? {open: ephemeral.value.scenePanelOpen === true};
                return {
                    open: patch.open ?? existing.open,
                    ...(patch.height !== undefined ? {height: patch.height} : existing.height !== undefined ? {height: existing.height} : {}),
                    ...(patch.container !== undefined ? {container: patch.container} : existing.container !== undefined ? {container: existing.container} : {}),
                };
            });
        }

        function commitCompanion(next: CompanionStateRecord): void {
            const previous = companionCurrent.value;
            if (next.mode === previous.mode && next.restore === previous.restore && next.position?.x === previous.position?.x && next.position?.y === previous.position?.y
                && next.size?.width === previous.size?.width && next.size?.height === previous.size?.height) return;
            companionLocal.value = next;
            void companionField.commit(() => next);
        }
        /** 改一个场景的摆法并存下；没变时不写。 */
        function commitAux(sceneId: string, patch: Partial<SceneArrangement["aux"]>): void {
            const previous = ephemeral.value.arrangement[sceneId]?.aux ?? DEFAULT_AUX_PLACEMENT;
            const aux = {...previous, ...patch};
            if (!samePlacement(aux, previous)) commitArrangement(sceneId, {...ephemeral.value.arrangement[sceneId], aux});
        }
        function commitArrangement(sceneId: string, next: SceneArrangement): void {
            ephemeral.value = {...ephemeral.value, arrangement: {...ephemeral.value.arrangement, [sceneId]: next}};
            // 只换这一个场景：别的窗口可能刚存了另一个场景的。
            // 上面那一下可能同步引来又一次改动（刚浮出来的一面马上定位置），它先存了：这里存此刻的，不拿旧的盖回去。
            const latest = ephemeral.value.arrangement[sceneId] ?? next;
            void arrangementField.commit((current) => ({scenes: {...current.scenes, [sceneId]: latest}}));
        }
        /** 改分出来的一面怎么摆；禅模式里改它自己的那一份。场景没有声明这一面、或没变时不写。 */
        function commitPart(sceneId: string, viewId: string, patch: Partial<ScenePartPlacement>, unsized = false): void {
            if (scenes.value.find((entry) => entry.id === sceneId)?.declaration.detachableViews?.some(({view}) => view === viewId) !== true) return;
            const parts = partsOf(sceneId, ephemeral.value);
            const previous = parts[viewId] ?? DEFAULT_PART;
            const {size, ...rest} = {...previous, ...patch};
            // 没有大小时不留这一键：写成 undefined 整条记录都存不进去。
            const part: ScenePartPlacement = unsized || size === undefined ? rest : {...rest, size};
            if (samePlacement(part, previous) && part.ratio === previous.ratio) return;
            commitParts(sceneId, {...parts, [viewId]: part});
        }
        function commitParts(sceneId: string, parts: Readonly<Record<string, ScenePartPlacement>>): void {
            if (!patchZen({parts})) commitArrangement(sceneId, {aux: ephemeral.value.arrangement[sceneId]?.aux ?? DEFAULT_AUX_PLACEMENT, parts});
        }
        /** 窗口窄到浮窗会盖住整页（由外壳告知）。 */
        const companionNarrow = shallowRef(false);
        /** 用户是在窄窗口里自己展开的搭子（宽窗口里展开的不算）。 */
        const companionOpenedInNarrow = shallowRef(false);
        // 窄窗口里没有自己展开过时按收起呈现：只改呈现，不写记录，宽窗口照旧。
        const companion = computed<CompanionStateRecord>(() => (zen.value !== null
            ? {mode: zen.value.companion ? "float" : "collapsed", restore: "float", position: zen.value.companionPosition, ...(zen.value.companionSize === undefined ? {} : {size: zen.value.companionSize})}
            : companionNarrow.value && !companionOpenedInNarrow.value
            ? {...companionCurrent.value, mode: "collapsed"}
            : companionCurrent.value));
        function collapseCompanion(): void {
            if (patchZen({companion: false})) return;
            companionOpenedInNarrow.value = false;
            if (companionCurrent.value.mode !== "collapsed") commitCompanion({...companionCurrent.value, mode: "collapsed"});
        }
        /**
         * 右侧视图与展开的搭子平时各有地方（`scene-floats.ts`），窗口窄到一扇就盖住整页时只开一样。搭子的开合各场景共用，所以每个场景的都收：
         * 只收当前场景的话，在别的场景里展开搭子再换回来，两样会一起开着。
         */
        function clearAuxInNarrow(): void {
            if (companionNarrow.value && Object.keys(ephemeral.value.auxView).length > 0) ephemeral.value = {...ephemeral.value, auxView: {}};
        }
        /** 在禅模式里展开搭子；不在禅模式里时交回 false。 */
        const expandInZen = (): boolean => patchZen({companion: true, ...(companionNarrow.value ? {auxView: null} : {})});
        function expandShownCompanion(): void {
            if (expandInZen()) return;
            clearAuxInNarrow();
            companionOpenedInNarrow.value = companionNarrow.value;
            const shown = companionCurrent.value;
            if (shown.mode === "collapsed") commitCompanion({...shown, mode: shown.restore});
        }

        return {
            state: {mode, activeSceneId, activeScene, arrivedBy, scenes, ready, ephemeral, field, companion, companionHidden, rightEdgeTaken, zen},
            actions: {
                /** 进禅模式；当前场景没有声明 `zen`、或在 IDE 模式里时交回 false。 */
                enterZen(): boolean {
                    if (mode.value !== "scene" || activeScene.value?.declaration.zen === undefined) return false;
                    if (zen.value === null) setZen(INITIAL_ZEN);
                    return true;
                },
                exitZen(): void {
                    setZen(null);
                },
                setZenDirectory(open: boolean): void {
                    patchZen({directory: open});
                },
                setZenMarksHidden(hidden: boolean): void {
                    patchZen({marksHidden: hidden});
                },
                /** 引导里选的两项写作偏好变了：只影响还没有记录的缺省。 */
                setDefaults(next: SceneDefaults): void {
                    if (next.mode !== defaults.value.mode || next.assist !== defaults.value.assist) defaults.value = next;
                },
                acceptScenes(entries: ReadonlyArray<SceneEntry>): void {
                    declared.value = [...entries].sort(compareScenes);
                },
                /** 预留给后续“用户从 IDE 保存自定义场景”的注册接口；同 id 覆盖更新。 */
                registerCustomScene(id: string, declaration: SceneDeclaration): void {
                    const entry: SceneEntry = {
                        id,
                        plugin: "user",
                        order: declaration.order ?? THIRD_PARTY_SCENE_ORDER + 100,
                        custom: true,
                        declaration,
                    };
                    custom.value = [...custom.value.filter((item) => item.id !== id), entry].sort(compareScenes);
                },
                unregisterCustomScene(id: string): void {
                    if (!custom.value.some((item) => item.id === id)) return;
                    custom.value = custom.value.filter((item) => item.id !== id);
                },
                setMode(nextMode: WorkbenchMode): void {
                    arrivedBy.value = "mode";
                    commitState({mode: nextMode, activeSceneId: activeSceneId.value});
                },
                toggleMode(): WorkbenchMode {
                    const nextMode: WorkbenchMode = current.value.mode === "scene" ? "ide" : "scene";
                    arrivedBy.value = "mode";
                    commitState({mode: nextMode, activeSceneId: activeSceneId.value});
                    return nextMode;
                },
                selectScene(sceneId: string): boolean {
                    if (!scenes.value.some((entry) => entry.id === sceneId)) return false;
                    arrivedBy.value = "scene";
                    commitState({mode: "scene", activeSceneId: sceneId});
                    return true;
                },
                /** 左岛换看 `viewId`（要在场景的 `sidebarTabs` 里）；收着的侧栏一并展开，不然换了也看不到。 */
                showSidebarView(sceneId: string, viewId: string): void {
                    const scene = scenes.value.find((entry) => entry.id === sceneId);
                    if (scene === undefined || !(scene.declaration.sidebarTabs ?? []).includes(viewId)) return;
                    if (zen.value !== null) {
                        // 目录有抽屉；别的侧栏视图在禅模式里没有地方画，回普通工作台看它。
                        if (viewId === scene.declaration.sidebarTabs?.[0]) {
                            patchZen({directory: true});
                            return;
                        }
                        setZen(null);
                    }
                    ephemeral.value = {
                        ...ephemeral.value,
                        sidebarView: {...ephemeral.value.sidebarView, [sceneId]: viewId},
                        sidebarHidden: {...ephemeral.value.sidebarHidden, [sceneId]: false},
                    };
                },
                /** 在右侧按需打开 `viewId`（要在场景的 `onDemandAuxViews` 里）；null 收起。窄窗口里收起展开的搭子。 */
                setAuxView(sceneId: string, viewId: string | null): void {
                    if (viewId === null) {
                        if (patchZen({auxView: null})) return;
                        const auxView = without(ephemeral.value.auxView, sceneId);
                        if (auxView !== ephemeral.value.auxView) ephemeral.value = {...ephemeral.value, auxView};
                        return;
                    }
                    const scene = scenes.value.find((entry) => entry.id === sceneId);
                    if (scene === undefined || !(scene.declaration.onDemandAuxViews ?? []).includes(viewId)) return;
                    if (!patchZen({auxView: viewId})) ephemeral.value = {...ephemeral.value, auxView: {...ephemeral.value.auxView, [sceneId]: viewId}};
                    if (companionNarrow.value) collapseCompanion();
                },
                /** 批注页边要用右缘：收起右侧的视图与展开的搭子。 */
                yieldRightEdge(): void {
                    if (patchZen({auxView: null, companion: false})) return;
                    if (Object.keys(ephemeral.value.auxView).length > 0) ephemeral.value = {...ephemeral.value, auxView: {}};
                    collapseCompanion();
                },
                /** 右岛与浮窗之间切换，开着的仍开着。禅模式里没有右岛，不动。 */
                setAuxFloating(sceneId: string, floating: boolean): void {
                    if (zen.value !== null) return;
                    commitAux(sceneId, {form: floating ? "float" : "island"});
                },
                /** 浮在这个地方、这么大（相对画布）：拖动、缩放落账，从右岛拖出来也是它。 */
                setAuxRect(sceneId: string, rect: LayoutFloatRect): void {
                    if (!patchZen({auxRect: rect})) commitAux(sceneId, {form: "float", ...placementOf(rect)});
                },
                /** 分出来的一面换一种摆法。禅模式里没有右岛，不动。 */
                arrangePart(sceneId: string, viewId: string, form: SceneViewForm): void {
                    if (form === "island" && zen.value !== null) return;
                    commitPart(sceneId, viewId, {form});
                },
                /** 分出来的一面浮在这个地方、这么大（缩放落账）。`widthFollows`：作者只拉了高，宽不记，照旧跟着它叠着时的那一栏。 */
                setPartRect(sceneId: string, viewId: string, rect: LayoutFloatRect, widthFollows = false): void {
                    const {position, size} = placementOf(rect);
                    commitPart(sceneId, viewId, {form: "float", position, size: widthFollows ? {height: rect.height} : size});
                },
                /** 分出来的一面浮在这个地方。没缩放过的不记大小：它跟着内容长。用手拿出来的带上那张卡多大（`card`），早先缩放过的就不算了：手里多大，放下就多大。 */
                movePart(sceneId: string, viewId: string, placement: Pick<ScenePartPlacement, "position" | "size" | "card">): void {
                    commitPart(sceneId, viewId, {form: "float", ...placement}, placement.card !== undefined);
                },
                /** 浮着的几面全部叠回去；停在右岛的不动。交回叠了几面。 */
                stackParts(sceneId: string): number {
                    const parts = partsOf(sceneId, ephemeral.value);
                    const floating = Object.values(parts).filter((part) => part.form === "float").length;
                    if (floating > 0) commitParts(sceneId, Object.fromEntries(Object.entries(parts).map(([viewId, part]) => [viewId, part.form === "float" ? {...part, form: "stacked" as const} : part])));
                    return floating;
                },
                /** 拿起、挪动中的一面；null 是放下或取消。 */
                setLifted,
                /** 上下摆时它占右岛多高（0 到 1）。 */
                setPartRatio(sceneId: string, viewId: string, ratio: number): void {
                    commitPart(sceneId, viewId, {ratio});
                },
                setStageEditorOpen(open: boolean): void {
                    if (ephemeral.value.stageEditorOpen === open) return;
                    ephemeral.value = {...ephemeral.value, stageEditorOpen: open};
                },
                toggleStageEditorOpen(): boolean {
                    const next = !ephemeral.value.stageEditorOpen;
                    ephemeral.value = {...ephemeral.value, stageEditorOpen: next};
                    return next;
                },
                setScenePanelOpen(_sceneId: string, open: boolean): void {
                    // 底部面板在禅模式里没有地方画；关它没有东西可关，不改普通工作台的那一份。
                    if (zen.value !== null) {
                        if (!open) return;
                        setZen(null);
                    }
                    const changed = ephemeral.value.scenePanelOpen !== open || Object.keys(ephemeral.value.panelOpen).length > 0;
                    if (changed) {
                        ephemeral.value = {...ephemeral.value, scenePanelOpen: open, panelOpen: {}};
                        commitPanelPatch({open});
                    }
                },
                setScenePanelHeight(height: number): void {
                    const clamped = Math.max(80, Math.min(2000, Math.round(height)));
                    if (ephemeral.value.panelHeight === clamped) return;
                    ephemeral.value = {...ephemeral.value, panelHeight: clamped};
                    commitPanelPatch({height: clamped});
                },
                setScenePanelContainer(container: string | null, viewId?: string | null): void {
                    const nextView = viewId === undefined ? null : viewId;
                    if ((ephemeral.value.panelContainer ?? null) === container && (ephemeral.value.panelView ?? null) === nextView) return;
                    ephemeral.value = {...ephemeral.value, panelContainer: container, panelView: nextView};
                    commitPanelPatch({container});
                },
                setSceneSidebarHidden(sceneId: string, hidden: boolean): void {
                    if (patchZen({directory: !hidden})) return;
                    if (ephemeral.value.sidebarHidden[sceneId] === hidden) return;
                    ephemeral.value = {...ephemeral.value, sidebarHidden: {...ephemeral.value.sidebarHidden, [sceneId]: hidden}};
                },
                /** 搭子浮层换形态；换到展开形态时记作 `restore`，收起后回到它。 */
                setCompanionMode(nextMode: CompanionStateRecord["mode"]): void {
                    if (nextMode === "collapsed" ? patchZen({companion: false}) : expandInZen()) return;
                    companionOpenedInNarrow.value = companionNarrow.value && nextMode !== "collapsed";
                    if (nextMode !== "collapsed") clearAuxInNarrow();
                    const shown = companionCurrent.value;
                    commitCompanion({...shown, mode: nextMode, restore: nextMode === "collapsed" ? shown.restore : nextMode});
                },
                /** 浮窗被拖动后的位置（null 回到默认右下角）。 */
                setCompanionPosition(position: CompanionStateRecord["position"]): void {
                    if (!patchZen({companionPosition: position})) commitCompanion({...companionCurrent.value, position});
                },
                /** 浮窗被缩放后的大小。 */
                setCompanionSize(size: CompanionStateRecord["size"]): void {
                    if (!patchZen({companionSize: size})) commitCompanion({...companionCurrent.value, size});
                },
                /** 别处要看消息视图（`focus-session` 等）：收起着就回到收起前的形态，已展开不动。 */
                expandCompanion(): void {
                    expandShownCompanion();
                },
                setCompanionNarrow(narrow: boolean): void {
                    companionNarrow.value = narrow;
                },
                /** 标题栏的入口：展开着就收起，收起着就回到收起前的形态。 */
                toggleCompanion(): CompanionStateRecord["mode"] {
                    if (companion.value.mode === "collapsed") {
                        expandShownCompanion();
                    } else {
                        collapseCompanion();
                    }
                    return companion.value.mode;
                },
                /** 主舞台换看右栏里的另一个容器；null 回到消息视图。 */
                showStageContainer(sceneId: string, container: string | null): void {
                    if ((ephemeral.value.stageContainer[sceneId] ?? null) === container) return;
                    const stageContainer = container === null ? without(ephemeral.value.stageContainer, sceneId) : {...ephemeral.value.stageContainer, [sceneId]: container};
                    ephemeral.value = {...ephemeral.value, stageContainer};
                },
                setAgentRailCollapsed(collapsed: boolean): void {
                    if (ephemeral.value.agentRailCollapsed === collapsed) return;
                    ephemeral.value = {...ephemeral.value, agentRailCollapsed: collapsed};
                },
            },
        };
    });
}

const STORES = {user: defineSceneStore(false), project: defineSceneStore(true)};

export type SceneStoreDefinition = (typeof STORES)["user"];
export type SceneStore = ReturnType<SceneStoreDefinition["create"]>;

/** 窗口绑定了项目时场景状态落在 project 分区，否则落在 user 分区。 */
export function sceneStoreFor(bound: boolean): SceneStoreDefinition {
    return bound ? STORES.project : STORES.user;
}
