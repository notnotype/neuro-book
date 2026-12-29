/**
 * 每个场景停在哪个编辑器标签（docs/specs/ui/workbench-shell.md 输出 46）。
 *
 * 五个场景与 IDE 模式共用一棵布局文档，标签只有一份。场景之间“活动的是哪个”各记各的：离开时记下每块编辑组的活动标签，回来时激活回去。
 * 有标签条的场景与 IDE 模式之间则跟着走：两边看的是同一份稿子，在一边换到第 2 章，切过去还是第 2 章（`carried`）。
 * 只写布局文档里的活动标签，不插入、不移除，所以已打开的内容都停放着，光标与滚动照旧。激活是真的激活，不是只在投影里换一个：
 * 保存、关闭这些命令认文档里的活动标签，只换画面会让它们作用在看不见的那一个上。
 *
 * 场景只画属于它的标签（`tabScope`、`stageSurface`）。用户在场景里明确打开了别的东西时，不能让他点了像没反应：
 * - 有标签条的场景就地把它显示出来（`guests`，换场景时清掉）；它是别的场景的主画布、又没有和这个场景自己的标签并排着时，换到那个场景；
 * - 没有标签条的场景（因果、编排）换到认领它的场景，没有场景认领时换到 IDE 模式。
 *
 * “明确打开”经 `wrap` 过的结构操作认出来（编辑器只经它们改结构）；自己做的激活用 `own` 排除。换场景的决定推迟一个宏任务：
 * 一条命令会连着打开两张页面（全书剧情双视图先开因果、再开编排），只看最后的结果。
 */

import {computed, shallowRef, watch} from "@vue/reactivity";
import type {Ref} from "@vue/reactivity";

import {findTab, isFloating, treeLeaves} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc} from "@notnotype/nb-workbench-layout";

import {editorTabKey} from "../../shared/contracts";
import type {EditorPanels, EditorTabInfo} from "../../shared/contracts";
import {editorTabIdOf} from "../../shared/editor-panels";
import {CANON_PAGE_PREFIX} from "../../shared/scenes";
import type {SceneEntry, SceneStore} from "./scene-store";

const PAGE_SCHEME = "page://";
/** IDE 模式也记一份，与场景 id 同在一张表里；场景 id 都是点分的，不会撞。 */
const IDE = "ide";

export interface SceneTabsOptions {
    readonly scenes: SceneStore;
    /** 布局文档；记录读完之前是 null。 */
    readonly document: () => LayoutDoc | null;
    /** 编辑器交来的标签信息；编辑器区还没建好时是 null。 */
    readonly info: Readonly<Ref<EditorTabInfo | null>>;
    readonly signal: AbortSignal;
}

export interface SceneTabs {
    /** 这个标签此刻在场景里画不画；IDE 模式里全都画。响应式。 */
    shown(key: string): boolean;
    /** 不画标签条的那块编辑组（场景声明了 `hideEditorTabs` 时主画布所在的那块）；没有时为 null。响应式。 */
    stagePanel(): string | null;
    /** 包一层结构操作，认出用户明确打开与关闭的标签；控制器自己激活时也经它。 */
    wrap(panels: EditorPanels): EditorPanels;
}

/** 场景停在哪：每块编辑组的活动标签与活动编辑组。 */
interface Pointer {
    readonly actives: Readonly<Record<string, string>>;
    readonly current: string | null;
}

/** 页面地址里的页面 id；文件地址是 null。 */
function pageOf(address: string): string | null {
    return address.startsWith(PAGE_SCHEME) ? (address.slice(PAGE_SCHEME.length).split("?")[0] ?? "") : null;
}

/** 与主画布同一个插件的页面：`nbook.plot.causal-net` 认 `nbook.plot.` 开头的。 */
const siblingsOf = (page: string): string => page.slice(0, page.lastIndexOf(".") + 1);

/** 这个地址算不算场景的。对话是主舞台的场景（Agent 景）不筛：对照文档里放什么由用户定。 */
export function inSceneScope(scene: SceneEntry, address: string): boolean {
    const {primaryRegion, stageSurface, tabScope} = scene.declaration;
    if (primaryRegion === "auxiliarybar") return true;
    const page = pageOf(address);
    if (stageSurface !== undefined) return page?.startsWith(siblingsOf(stageSurface)) === true;
    if (tabScope === "manuscript") return page === null;
    if (tabScope === "canon") return page?.startsWith(CANON_PAGE_PREFIX) === true;
    return true;
}

/** 树里的编辑组，按树序；浮动的编辑组不归场景管。 */
const treeEditors = (doc: LayoutDoc): string[] => treeLeaves(doc.tree.root).map((leaf) => leaf.id).filter((id) => doc.panels[id]?.role === "editor");

export function createSceneTabs(options: SceneTabsOptions): SceneTabs {
    const {scenes, document, info} = options;
    const pointers = new Map<string, Pointer>();
    const guests = shallowRef<ReadonlySet<string>>(new Set());
    /** 要打开、页面还没登记好的那一张（贡献它的插件比编辑器晚激活）。 */
    const wanted = shallowRef<{readonly key: string; readonly page: string} | null>(null);
    let panels: EditorPanels | null = null;
    let own = false;
    /** 换场景是控制器自己决定的：离开的场景停在被打开的那个标签上，不记。 */
    let routing = false;

    const scene = computed<SceneEntry | null>(() => (scenes.state.mode === "scene" ? scenes.state.activeScene : null));
    const addressOf = (key: string): string | null => {
        const tabId = editorTabIdOf(key);
        return tabId === null ? null : (info.value?.address(tabId) ?? null);
    };
    /** 地址还不知道（编辑器没建好、标签的记录丢了）时照画：不凭空藏东西。 */
    const inScope = (of: SceneEntry, key: string): boolean => {
        const address = addressOf(key);
        return address === null || inSceneScope(of, address);
    };
    const shownIn = (of: SceneEntry | null, key: string): boolean => of === null || inScope(of, key) || guests.value.has(key);
    const activeOf = (doc: LayoutDoc, panel: string): string | null => doc.panels[panel]?.active ?? null;

    function quietly(run: () => void): void {
        const before = own;
        own = true;
        try {
            run();
        } finally {
            own = before;
        }
    }
    function activate(key: string): void {
        const tabId = editorTabIdOf(key);
        if (tabId !== null) quietly(() => info.value?.activate(tabId));
    }
    const setCurrent = (panel: string): void => quietly(() => panels?.tree.setCurrent(panel));

    function read(): Pointer | null {
        const doc = document();
        if (doc === null) return null;
        return {
            actives: Object.fromEntries(treeEditors(doc).flatMap((id) => {
                const active = activeOf(doc, id);
                return active === null ? [] : [[id, active]];
            })),
            current: doc.currentEditor,
        };
    }

    function restore(pointer: Pointer): void {
        for (const key of Object.values(pointer.actives)) {
            const doc = document();
            const hit = doc === null ? null : findTab(doc, key);
            // 期间关掉了、浮出去了的不管；已经是活动的不用再激活。
            if (doc === null || hit === null || isFloating(doc, hit.panel) || activeOf(doc, hit.panel) === key) continue;
            activate(key);
        }
        const doc = document();
        if (doc !== null && pointer.current !== null && pointer.current !== doc.currentEditor && doc.panels[pointer.current]?.role === "editor") setCurrent(pointer.current);
    }

    /** 这张单例页面开在树里的哪个标签上。 */
    const opensAt = (doc: LayoutDoc, page: string): string | undefined => treeEditors(doc)
        .flatMap((id) => doc.panels[id]?.tabs.map((tab) => (tab.kind === "tab" ? editorTabKey(tab.tabId) : "")) ?? [])
        .find((key) => addressOf(key) === `${PAGE_SCHEME}${page}`);

    /** 主画布要打开的页面：开着就激活，没开就打开，页面还没登记时等它。 */
    function ensurePage(of: SceneEntry, page: string): void {
        const doc = document();
        if (doc === null) return;
        const open = opensAt(doc, page);
        if (open !== undefined) {
            const panel = findTab(doc, open)?.panel;
            if (panel !== undefined && activeOf(doc, panel) !== open) activate(open);
            return;
        }
        if (info.value?.pageAvailable(page) !== true) {
            wanted.value = {key: of.id, page};
            return;
        }
        quietly(() => info.value?.openPage(page));
    }

    /** 场景的首页总是开着；`show` 为假时只补开，活动标签与活动编辑组照旧。 */
    function ensureHome(of: SceneEntry, page: string, show: boolean): void {
        if (show) {
            ensurePage(of, page);
            return;
        }
        const doc = document();
        if (doc === null || opensAt(doc, page) !== undefined) return;
        const before = read();
        ensurePage(of, page);
        if (before !== null) restore(before);
    }

    /** 让场景里有东西可看：活动标签不属于它的编辑组换到属于它的标签，主画布、缺省页面打开，活动编辑组落在画出来的那一块。 */
    function settle(of: SceneEntry): void {
        const {primaryRegion, stageSurface, defaultPage} = of.declaration;
        if (primaryRegion === "auxiliarybar") return;
        if (stageSurface !== undefined) {
            ensurePage(of, stageSurface);
        } else {
            const doc = document();
            for (const id of doc === null ? [] : treeEditors(doc)) {
                const active = activeOf(doc!, id);
                if (active === null || shownIn(of, active)) continue;
                const mine = doc!.panels[id]!.tabs.map((tab) => (tab.kind === "tab" ? editorTabKey(tab.tabId) : "")).find((key) => key !== "" && inScope(of, key));
                if (mine !== undefined) activate(mine);
            }
        }
        const doc = document();
        if (doc === null) return;
        const visible = treeEditors(doc).filter((id) => {
            const active = activeOf(doc, id);
            return active !== null && shownIn(of, active);
        });
        if (stageSurface === undefined && defaultPage !== undefined) ensureHome(of, defaultPage, visible.length === 0);
        const first = visible[0];
        if (first !== undefined && (doc.currentEditor === null || !visible.includes(doc.currentEditor)) && !(doc.currentEditor !== null && isFloating(doc, doc.currentEditor))) setCurrent(first);
    }

    /**
     * 从 IDE 模式进有标签条的场景：IDE 模式里停着的标签照样停着，不退回这个场景上次的那一个。属于场景的都带过来；不属于的只在
     * 用户按“场景 | IDE”切回来时带、只带眼前那一块编辑组的（就地显示，同在场景里打开它一样），点名去某个场景（命令、启动参数）是要看那个
     * 场景自己的东西。别的场景的主画布不带：场景条写着“写作”，画面却是因果网，两边对不上。没带过来的编辑组用场景自己记的。
     */
    function carried(of: SceneEntry, kept: Pointer | undefined): Pointer | undefined {
        const now = read();
        if (now === null) return kept;
        const guest = scenes.state.arrivedBy === "mode" ? now.current : null;
        const staged = (key: string): boolean => {
            const page = pageOf(addressOf(key) ?? "");
            return page !== null && scenes.state.scenes.some((entry) => entry.declaration.stageSurface === page);
        };
        // 目标场景的按需右岛已托管该视图对应的分屏页（如写作景的 `nbook.plot.chapter-cheat`）时，不作为 guest 带入，避免叠出双份。
        const auxHosted = (key: string): boolean => {
            const page = pageOf(addressOf(key) ?? "");
            return page !== null && (of.declaration.onDemandAuxViews ?? []).includes(page);
        };
        const taken = Object.fromEntries(Object.entries(now.actives).filter(([panel, key]) => inScope(of, key) || (panel === guest && !staged(key) && !auxHosted(key))));
        return {
            actives: {...kept?.actives, ...taken},
            current: now.current !== null && now.current in taken ? now.current : (kept?.current ?? null),
        };
    }

    /** `first`：窗口刚打开，文档里的活动标签就是上次停在这个场景时的样子，刷新不改变看到的东西。 */
    function enter(key: string, first: boolean, from: string | null): void {
        wanted.value = null;
        const tabbed = scene.value !== null && scene.value.declaration.stageSurface === undefined;
        const kept = first ? (read() ?? undefined) : pointers.get(key);
        const pointer = from === IDE && tabbed && !routing ? carried(scene.value!, kept) : kept;
        const of = scene.value;
        // 对话是主舞台的场景看不见编辑组：不动标签，外壳看见活动标签变了会以为是别处打开的，把对照文档展开。
        if (of?.declaration.primaryRegion === "auxiliarybar") return;
        guests.value = new Set(of === null || of.declaration.stageSurface !== undefined || pointer === undefined ? [] : Object.values(pointer.actives).filter((active) => !inScope(of, active)));
        if (pointer !== undefined) restore(pointer);
        if (of !== null) settle(of);
    }

    /** 布局、场景记录与编辑器都就绪之后才开始；场景 id 或 `IDE`。 */
    const place = computed(() => (document() !== null && scenes.state.ready && info.value !== null ? (scene.value?.id ?? IDE) : null));
    // `@vue/reactivity` 的 watch 是同步的：回调跑的时候文档还停在上一个场景的标签上，正好记下来。
    const stop = [
        watch(place, (next, previous) => {
            if (previous != null && !routing) {
                const pointer = read();
                // 只记这个场景里画着的：它是空的时候，文档的活动标签是别处的，记下来下次进来就成了就地打开的东西。
                const left = scenes.state.scenes.find((entry) => entry.id === previous) ?? null;
                // 从主画布（因果、编排）去 IDE 模式时回到进画布之前看的标签；别的场景离开时看着什么，IDE 模式就停在什么上。
                if (pointer !== null && left?.declaration.stageSurface === undefined) pointers.set(IDE, pointer);
                if (pointer !== null && previous !== IDE) pointers.set(previous, {...pointer, actives: Object.fromEntries(Object.entries(pointer.actives).filter(([, active]) => shownIn(left, active)))});
            }
            if (next !== null) enter(next, previous == null && pointers.size === 0, previous ?? null);
        }, {immediate: true}),
        watch(() => wanted.value !== null && info.value?.pageAvailable(wanted.value.page) === true, (available) => {
            const page = wanted.value;
            const of = scene.value;
            if (!available || page === null || of?.id !== page.key) return;
            wanted.value = null;
            settle(of);
        }),
    ];

    /** 认领这个地址的场景：以它为主画布的在先，再看标签范围；`all` 的场景不认领。 */
    function claimant(address: string): SceneEntry | null {
        const page = pageOf(address);
        const list = scenes.state.scenes;
        const staged = page === null ? undefined : list.find((entry) => entry.declaration.stageSurface === page);
        const scoped = list.find((entry) => entry.declaration.stageSurface === undefined && (entry.declaration.tabScope ?? "all") !== "all" && inSceneScope(entry, address));
        return staged ?? scoped ?? null;
    }

    function routeTo(target: SceneEntry | null, key: string): void {
        const now = read();
        const doc = document();
        const panel = doc === null ? undefined : findTab(doc, key)?.panel;
        const place = target?.id ?? IDE;
        if (now !== null && panel !== undefined) {
            const kept = pointers.get(place);
            pointers.set(place, {actives: {...kept?.actives, [panel]: key}, current: panel});
        }
        routing = true;
        try {
            if (target === null) scenes.actions.setMode("ide");
            else scenes.actions.selectScene(target.id);
        } finally {
            routing = false;
        }
    }

    let pending: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    function decide(): void {
        timer = null;
        const key = pending;
        pending = null;
        const of = scene.value;
        const doc = document();
        if (key === null || of === null || doc === null) return;
        const panel = findTab(doc, key)?.panel;
        const address = addressOf(key);
        if (panel === undefined || address === null || activeOf(doc, panel) !== key || isFloating(doc, panel)) return;
        const {stageSurface} = of.declaration;
        const target = claimant(address);
        if (stageSurface === undefined) {
            // 有标签条的场景只为别人的主画布让路，别的已经就地显示了。旁边那一组还画着自己的标签时也不让：那是并排着看（稿面旁边开编排）。
            const beside = treeEditors(doc).some((id) => {
                const active = activeOf(doc, id);
                return id !== panel && active !== null && inScope(of, active);
            });
            if (!beside && target !== null && target.id !== of.id && target.declaration.stageSurface !== undefined) routeTo(target, key);
            return;
        }
        if (!inSceneScope(of, address)) {
            routeTo(target, key);
            return;
        }
        // 主画布还画着（全书剧情双视图）就不换场景。
        const staged = treeEditors(doc).some((id) => {
            const active = activeOf(doc, id);
            return active !== null && addressOf(active) === `${PAGE_SCHEME}${stageSurface}`;
        });
        if (!staged && target !== null && target.id !== of.id && target.declaration.stageSurface !== undefined) routeTo(target, key);
    }

    function opened(tabId: string): void {
        const of = scene.value;
        if (own || of === null || of.declaration.primaryRegion === "auxiliarybar" || place.value === null) return;
        const key = editorTabKey(tabId);
        const address = addressOf(key);
        if (address === null) return;
        if (of.declaration.stageSurface === undefined && !inSceneScope(of, address) && !guests.value.has(key)) guests.value = new Set([...guests.value, key]);
        pending = key;
        timer ??= setTimeout(decide, 0);
    }
    function closed(): void {
        const of = scene.value;
        if (!own && of !== null && place.value !== null) settle(of);
    }

    options.signal.addEventListener("abort", () => {
        for (const end of stop) end();
        if (timer !== null) clearTimeout(timer);
    }, {once: true});

    return {
        shown: (key) => shownIn(scene.value, key),
        stagePanel: () => {
            const of = scene.value;
            const doc = document();
            if (of === null || doc === null || of.declaration.hideEditorTabs !== true) return null;
            const visible = treeEditors(doc).filter((id) => {
                const active = activeOf(doc, id);
                return active === null || shownIn(of, active);
            });
            const staged = visible.find((id) => {
                const active = activeOf(doc, id);
                return active !== null && addressOf(active) === `${PAGE_SCHEME}${of.declaration.stageSurface ?? ""}`;
            });
            return staged ?? visible[0] ?? treeEditors(doc)[0] ?? null;
        },
        wrap: (inner) => {
            panels = inner;
            const {tabs} = inner;
            const then = (ok: boolean, run: () => void): boolean => {
                if (ok) run();
                return ok;
            };
            return {
                ...inner,
                tabs: {
                    ...tabs,
                    visible: (tabId) => shownIn(scene.value, editorTabKey(tabId)),
                    fixed: (tabId) => {
                        const home = scene.value?.declaration.stageSurface === undefined ? scene.value?.declaration.defaultPage : undefined;
                        return home !== undefined && addressOf(editorTabKey(tabId)) === `${PAGE_SCHEME}${home}`;
                    },
                    insert: (panel, tabId, index) => then(tabs.insert(panel, tabId, index), () => opened(tabId)),
                    replace: (tabId, next) => then(tabs.replace(tabId, next), () => opened(next)),
                    activate: (tabId) => then(tabs.activate(tabId), () => opened(tabId)),
                    remove: (tabId) => then(tabs.remove(tabId), closed),
                },
            };
        },
    };
}
