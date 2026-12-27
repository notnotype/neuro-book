/**
 * 章节目录的改动（`ChaptersView.md` 的“改动”）：起名、新建、挪动、删除与右键菜单。目录的数据由宿主给，这里不自己改：每一次改动
 * 交给 `ChaptersEditor`，新目录读回来以后画面才变。
 *
 * 一次改动的结果与新目录谁先到不一定，所以要等新目录的那几样（焦点落到哪、亮哪一行、卷改名后的收起状态）记在 `landing` 里，
 * 结果到了与目录变了时各试一次。
 */

import {computed, nextTick, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import type {ContextMenuItem} from "@notnotype/nb-ui/components";

import type {ChapterDigest, ChapterEditOutcome, ChapterPlace, VolumePlace} from "../../../shared/contracts";
import type {WordCount} from "../../chapter-words";
import type {useCanonText} from "../../text";
import {freeOrdinalName} from "../../../shared/binder-files";
import {nameProblem, siblingNames, spotOf, stepChapters, stepMove, volumesIn, wouldChangeOutline} from "./chapters-edit";
import type {ChaptersEditor, OutlineMove, Spot} from "./chapters-edit";
import {chapterRowId, countChapters} from "./chapters-outline";
import type {OutlineChapter, OutlineNode} from "./chapters-outline";
import type {OutlineEdit} from "./chapters-tree";

export interface OutlineEditOptions {
    readonly text: ReturnType<typeof useCanonText>;
    readonly editor: () => ChaptersEditor | null;
    readonly outline: () => readonly OutlineNode[];
    readonly counts: () => Readonly<Record<string, WordCount>>;
    readonly digests: () => Readonly<Record<string, ChapterDigest>>;
    readonly collapsed: () => readonly string[];
    readonly setCollapsed: (keys: string[]) => void;
    readonly searching: ComputedRef<boolean>;
    readonly closeFind: () => void;
    readonly focus: Readonly<Ref<string | null>>;
    readonly setFocus: (id: string | null) => void;
    /** 当前按先序排列的已多选章 id 列表。 */
    readonly selectedChapters: () => readonly string[];
    readonly setSelectedChapters: (chapters: readonly string[], focusChapter?: string | null) => void;
    readonly focusTree: () => void;
    readonly reveal: (id: string) => void;
    readonly open: (chapter: string, aside: boolean) => void;
    /** 看这一章的版本历史；交回 null 时菜单里没有这一项。 */
    readonly versions: () => ((chapter: string) => void) | null;
    /** 没有做成：标题与原因。 */
    readonly refused: (title: string, message: string) => void;
}

/** 亮一下的动画走完以后撤掉标记：行重新挂上（卷收起再展开）时不再亮。 */
const LANDED_MS = 1500;

/** 全书只有散章时建卷，后端先把它们收进的那一卷的名字（docs/specs/plot/beats.md 输出 17）。 */
const WRAPPING_VOLUME = "正文";

const EMPTY_SET: ReadonlySet<string> = new Set();

type Landing =
    | {readonly chapters: readonly string[]; readonly reveal: boolean; readonly restoreSelection?: boolean; readonly beforeOutline?: readonly OutlineNode[]}
    | {readonly volume: number; readonly title: string; readonly from: string | null; readonly beforeOutline?: readonly OutlineNode[]};

type DeletingTarget =
    | {readonly kind: "single"; readonly node: OutlineNode}
    | {readonly kind: "batch"; readonly chapters: readonly OutlineChapter[]};

export function useOutlineEdit(options: OutlineEditOptions) {
    const {text, setFocus} = options;
    const edit = shallowRef<OutlineEdit | null>(null);
    const name = shallowRef("");
    const nameError = shallowRef<string | null>(null);
    const renamed = shallowRef<{readonly id: string; readonly title: string} | null>(null);
    const landedSet = shallowRef<ReadonlySet<string>>(EMPTY_SET);
    /** 有一次改动在路上：目录里的卷按序号认，新目录没回来之前不接着改。 */
    const working = shallowRef(false);
    let submit: (title: string) => Promise<ChapterEditOutcome> = () => Promise.resolve({ok: false, reason: ""});
    let landing: Landing | null = null;
    let landedTimer: ReturnType<typeof setTimeout> | null = null;

    const spot = (id: string): Spot | null => spotOf(options.outline(), id);
    const nameOf = (node: OutlineNode): string => (node.kind === "group" ? node.title : node.title ?? text("chapterOutline.untitled", {index: node.index}));
    /** 现在能不能改；`blocked` 是不能的原因。没有写入来源时目录是只读的。 */
    const editable = computed(() => options.editor() !== null);
    const blocked = computed(() => options.editor()?.blocked ?? null);
    const writable = (): ChaptersEditor | null => {
        const editor = options.editor();
        return editor === null || editor.blocked !== null || working.value ? null : editor;
    };

    async function run(work: () => Promise<ChapterEditOutcome>): Promise<ChapterEditOutcome> {
        working.value = true;
        try {
            return await work();
        } catch {
            return {ok: false, reason: text("chapterOutline.unexpected")};
        } finally {
            working.value = false;
        }
    }

    /* ---------- 改完以后：焦点与亮一下 ---------- */

    function show(ids: readonly string[], primary?: string): void {
        if (ids.length === 0) return;
        const head = primary ?? ids[0]!;
        setFocus(head);
        landedSet.value = new Set(ids);
        if (landedTimer !== null) clearTimeout(landedTimer);
        landedTimer = setTimeout(() => {
            landedSet.value = EMPTY_SET;
        }, LANDED_MS);
        void nextTick(() => options.reveal(head));
    }
    const expand = (keys: readonly string[]): void => {
        if (keys.some((key) => options.collapsed().includes(key))) options.setCollapsed(options.collapsed().filter((key) => !keys.includes(key)));
    };
    /** 一项所在的每一层卷的键。 */
    function ancestors(id: string): string[] {
        const parent = spot(id)?.parent ?? null;
        return parent === null ? [] : [...ancestors(parent.key), parent.key];
    }
    function settle(): void {
        const target = landing;
        if (target === null) return;
        // 移动与撤销操作的是旧树上本就存在的节点：若 RPC 先于目录刷新返回，留在 landing 等新目录引用到达后再结算，避免在旧树上误展开或错恢复选区。
        if (target.beforeOutline !== undefined && options.outline() === target.beforeOutline) return;
        if ("chapters" in target) {
            const rowIds = target.chapters.map(chapterRowId);
            if (rowIds.length === 0 || rowIds.some((id) => spot(id) === null)) return;
            const firstId = rowIds[0]!;
            const allAncestors = [...new Set(rowIds.flatMap((id) => ancestors(id)))];
            const closed = ancestors(firstId).find((key) => options.collapsed().includes(key));
            if (closed !== undefined && !target.reveal) {
                landing = null;
                show([closed]);
                return;
            }
            // 目标章所在卷仍收起时先发展开，待受控 collapsed 刷新、章节真正进入可见行后再恢复多选与落点。
            if (allAncestors.some((key) => options.collapsed().includes(key))) {
                expand(allAncestors);
                return;
            }
            landing = null;
            if (target.restoreSelection === true) {
                options.setSelectedChapters(target.chapters, target.chapters[0] ?? null);
            }
            show(rowIds, firstId);
            return;
        }
        const group = volumesIn(options.outline()).find((item) => item.volume === target.volume && item.title === target.title);
        if (group === undefined) return;
        landing = null;
        // 收起状态按“上级加卷名”记：改了名字，它与里面各卷的键都换了，跟着搬过去。
        const {from} = target;
        if (from !== null && from !== group.key) {
            const carried = options.collapsed().map((key) => (key === from || key.startsWith(`${from}/`) ? group.key + key.slice(from.length) : key));
            if (carried.some((key, at) => key !== options.collapsed()[at])) options.setCollapsed(carried);
        }
        show([group.key]);
    }
    watch(options.outline, () => {
        renamed.value = null;
        settle();
        // 正在改名的那一项、要插在它后面的那一项没了（别处删掉、挪走）：收起输入框。
        const current = edit.value;
        const anchor = current?.mode === "rename" ? current.id : current?.after ?? current?.parent ?? null;
        if (anchor !== null && !working.value && spot(anchor) === null) edit.value = null;
    }, {flush: "post"});
    watch(options.collapsed, () => {
        settle();
    }, {flush: "post"});
    function land(next: Landing): void {
        landing = next;
        settle();
    }

    /* ---------- 起名：改名与新建共用一个输入框 ---------- */

    const untitled = (index: number): string => text("chapterOutline.untitled", {index});
    /** 建卷会先把散章收进一卷：那一卷占着一个名字，也占着“第 1 卷”的位置。 */
    const wraps = (): boolean => volumesIn(options.outline()).length === 0 && options.outline().length > 0;
    /** 正在起的这个名字不能与谁重。 */
    function taken(current: OutlineEdit): string[] {
        const parent = current.mode === "create" ? current.parent : spot(current.id)?.parent?.key ?? null;
        const names = siblingNames(options.outline(), current.kind, parent, current.mode === "rename" ? current.id : null, untitled);
        return current.mode === "create" && current.kind === "volume" && wraps() ? [...names, WRAPPING_VOLUME] : names;
    }
    const placeholder = computed(() => {
        const outline = options.outline();
        const current = edit.value;
        const names = current === null ? [] : taken(current);
        if (current?.kind !== "volume") return freeOrdinalName(countChapters(outline) + 1, names, untitled);
        return freeOrdinalName(wraps() ? 2 : volumesIn(outline).length + 1, names, (index) => text("chapterOutline.untitledVolume", {index}));
    });
    function startName(next: OutlineEdit, title: string, commit: (title: string) => Promise<ChapterEditOutcome>): void {
        name.value = title;
        nameError.value = null;
        submit = commit;
        edit.value = next;
    }
    function rename(id: string): void {
        if (options.selectedChapters().length > 1) return;
        const editor = writable();
        const node = spot(id)?.node;
        if (editor === null || node === undefined) return;
        setFocus(id);
        const title = nameOf(node);
        if (node.kind === "chapter") startName({mode: "rename", kind: "chapter", id, title}, title, (next) => editor.renameChapter(node.chapter, next));
        else startName({mode: "rename", kind: "volume", id, title}, title, (next) => editor.renameVolume(node.volume, next));
    }
    /** 新建一章：跟在 `after` 这一项后面，或放进它这一卷的末尾；不给时放在全书末尾。 */
    function createChapter(at: string | null): void {
        const editor = writable();
        if (editor === null) return;
        if (options.searching.value) options.closeFind();
        const found = at === null ? null : spot(at);
        const into = found === null ? volumesIn(options.outline()).at(-1) ?? null : found.node.kind === "group" ? found.node : null;
        const place: ChapterPlace | null = into !== null ? {volume: into.volume} : found?.node.kind === "chapter" ? {after: found.node.chapter} : null;
        const parent = into?.key ?? found?.parent?.key ?? null;
        if (parent !== null) expand([...ancestors(parent), parent]);
        startName({mode: "create", kind: "chapter", parent, after: into === null && at !== null ? at : null}, "", (title) => editor.createChapter(title, place));
    }
    /** 新建一卷：跟在 `after` 这一卷后面（给的是章时跟在它所在的卷后面）；不给、或是散章时放在全书末尾。 */
    function createVolume(at: string | null): void {
        const editor = writable();
        if (editor === null) return;
        if (options.searching.value) options.closeFind();
        const found = at === null ? null : spot(at);
        const beside = found === null ? null : found.node.kind === "group" ? found.node : found.parent;
        const place: VolumePlace = beside === null ? null : {after: beside.volume};
        const parent = beside === null ? null : spot(beside.key)?.parent?.key ?? null;
        startName({mode: "create", kind: "volume", parent, after: beside?.key ?? null}, "", (title) => editor.createVolume(title, place));
    }

    function closeName(via: "enter" | "blur"): void {
        edit.value = null;
        if (via === "enter") options.focusTree();
    }
    function cancelName(): void {
        if (!working.value) closeName("enter");
    }
    async function commitName(via: "enter" | "blur"): Promise<void> {
        const current = edit.value;
        if (current === null || working.value) return;
        const typed = name.value.trim();
        const creating = current.mode === "create";
        if (current.mode === "rename" ? typed === current.title : typed === "" && via === "blur") {
            closeName(via);
            return;
        }
        const title = creating && typed === "" ? placeholder.value : typed;
        const problem = nameProblem(current.kind, title, taken(current));
        if (problem !== null) {
            // 点到别处时不留着一个写错的输入框。
            if (via === "blur") closeName(via);
            else nameError.value = text(`chapterOutline.${problem}`);
            return;
        }
        nameError.value = null;
        const result = await run(() => submit(title));
        if (!result.ok) {
            if (edit.value === current) nameError.value = result.reason;
            else options.refused(text("chapterOutline.saveFailed", {name: title}), result.reason);
            return;
        }
        if (edit.value === current) closeName(via);
        if (current.mode === "rename") {
            const node = spot(current.id)?.node;
            // 新目录先到了就不用盖：`renamed` 只在下一次目录变化时撤。
            if (node !== undefined && nameOf(node) !== title) renamed.value = {id: current.id, title};
        }
        if (result.volume !== undefined) land({volume: result.volume, title, from: current.mode === "rename" ? current.id : null});
        else if (creating && result.chapter !== undefined) land({chapters: [result.chapter], reveal: true});
    }

    /* ---------- 挪动与撤销 ---------- */

    async function move(next: OutlineMove, id: string, reveal: boolean): Promise<void> {
        const editor = writable();
        if (editor === null) return;
        const beforeOutline = options.outline();
        if (next.kind === "chapters") {
            const result = await run(() => editor.moveChapters(next.chapters, next.place));
            if (!result.ok) {
                options.refused(text("chapterOutline.moveManyFailed", {count: next.chapters.length}), result.reason);
            } else if (!result.noop) {
                land({chapters: result.chapters ?? next.chapters, reveal, restoreSelection: next.chapters.length > 1, beforeOutline});
            }
            return;
        }
        const node = spot(id)?.node;
        if (node === undefined) return;
        const result = await run(() => (next.kind === "chapter" ? editor.moveChapter(next.chapter, next.place) : editor.moveVolume(next.volume, next.place)));
        if (!result.ok) options.refused(text("chapterOutline.moveFailed", {name: nameOf(node)}), result.reason);
        else if (!result.noop && node.kind === "chapter") land({chapters: [node.chapter], reveal, beforeOutline});
        else if (!result.noop && node.kind === "group" && result.volume !== undefined) land({volume: result.volume, title: node.title, from: null, beforeOutline});
    }
    function step(id: string, direction: -1 | 1): void {
        const batch = options.selectedChapters();
        if (batch.length > 1) {
            const planned = stepChapters(options.outline(), batch, direction);
            if (planned.status === "ok") void move(planned.move, id, true);
            else if (planned.status === "cross-volume") {
                options.refused(text("chapterOutline.moveManyFailed", {count: batch.length}), text("chapterOutline.moveCrossVolumeDisabled"));
            }
            return;
        }
        const next = stepMove(options.outline(), id, direction);
        if (next !== null) void move(next, id, true);
    }

    async function historyStep(kind: "undo" | "redo"): Promise<void> {
        const editor = writable();
        if (editor === null) return;
        const beforeOutline = options.outline();
        const result = await run(() => (kind === "undo" ? editor.undo() : editor.redo()));
        if (!result.ok) {
            options.refused(text(kind === "undo" ? "chapterOutline.undoFailed" : "chapterOutline.redoFailed"), result.reason);
            return;
        }
        if (result.noop) return;
        const chapters = result.chapters ?? (result.chapter === undefined ? [] : [result.chapter]);
        if (chapters.length > 0) {
            land({chapters, reveal: true, restoreSelection: chapters.length > 1, beforeOutline});
        }
    }
    const undo = (): Promise<void> => historyStep("undo");
    const redo = (): Promise<void> => historyStep("redo");

    /* ---------- 删除：只删空章与空卷，先问一次 ---------- */

    const deleting = shallowRef<DeletingTarget | null>(null);
    const deleteOpen = shallowRef(false);
    /** 不能删的原因；能删（或要等后端看过才知道）为 null。 */
    function undeletable(node: OutlineNode): string | null {
        if (node.kind === "group") return node.chapters > 0 ? text("chapterOutline.volumeNotEmpty") : null;
        const count = options.counts()[node.chapter];
        return count?.kind === "ready" && count.words > 0 ? text("chapterOutline.chapterNotEmpty") : null;
    }
    function batchChapterNodes(chapters: readonly string[]): OutlineChapter[] {
        return chapters
            .map((ch) => spot(chapterRowId(ch))?.node)
            .filter((node): node is OutlineChapter => node !== undefined && node.kind === "chapter");
    }
    function batchUndeletable(nodes: readonly OutlineChapter[]): string | null {
        return nodes.some((node) => {
            const count = options.counts()[node.chapter];
            return count?.kind === "ready" && count.words > 0;
        })
            ? text("chapterOutline.chaptersNotEmpty")
            : null;
    }
    function remove(id: string): void {
        if (writable() === null) return;
        const batch = options.selectedChapters();
        if (batch.length > 1) {
            const nodes = batchChapterNodes(batch);
            if (nodes.length === 0) return;
            const reason = batchUndeletable(nodes);
            if (reason !== null) {
                options.refused(text("chapterOutline.deleteManyFailed", {count: nodes.length}), reason);
                return;
            }
            deleting.value = {kind: "batch", chapters: nodes};
            deleteOpen.value = true;
            return;
        }
        const node = spot(id)?.node;
        if (node === undefined) return;
        const reason = undeletable(node);
        if (reason !== null) {
            options.refused(text("chapterOutline.deleteFailed", {name: nameOf(node)}), reason);
            return;
        }
        deleting.value = {kind: "single", node};
        deleteOpen.value = true;
    }
    const deleteDialog = computed(() => {
        const target = deleting.value;
        if (target === null) return {title: "", description: ""};
        if (target.kind === "batch") {
            const beats = target.chapters.reduce((sum, ch) => sum + (options.digests()[ch.chapter]?.beats ?? 0), 0);
            return {
                title: text("chapterOutline.deleteChapters", {count: target.chapters.length}),
                description: beats === 0 ? "" : text("chapterOutline.deleteChaptersBeats", {count: beats}),
            };
        }
        const {node} = target;
        const beats = node.kind === "chapter" ? options.digests()[node.chapter]?.beats ?? 0 : 0;
        return {
            title: text(node.kind === "chapter" ? "chapterOutline.deleteChapter" : "chapterOutline.deleteVolume", {name: nameOf(node)}),
            description: beats === 0 ? "" : text("chapterOutline.deleteBeats", {count: beats}),
        };
    });
    async function confirmDelete(): Promise<string | null> {
        const target = deleting.value;
        const editor = writable();
        if (target === null || editor === null) return blocked.value ?? text("chapterOutline.unexpected");
        if (target.kind === "batch") {
            return run(async () => {
                for (const ch of target.chapters) {
                    const res = await editor.deleteChapter(ch.chapter);
                    if (!res.ok) return res;
                }
                return {ok: true};
            }).then((res) => (res.ok ? null : res.reason));
        }
        const {node} = target;
        const result = await run(() => (node.kind === "chapter" ? editor.deleteChapter(node.chapter) : editor.deleteVolume(node.volume)));
        return result.ok ? null : result.reason;
    }

    /* ---------- 菜单 ---------- */

    function batchMenuItems(id: string, chapters: readonly string[]): ContextMenuItem[] {
        if (!editable.value) return [];
        const nodes = batchChapterNodes(chapters);
        if (nodes.length <= 1) return [];
        const reason = blocked.value;
        const locked = reason === null ? {} : {disabled: true, title: reason};
        const item = (label: string, iconClass: string, action: () => void, more: Partial<ContextMenuItem> = {}): ContextMenuItem => ({
            label,
            iconClass,
            action,
            ...more,
            ...locked,
        });
        const stuck = batchUndeletable(nodes);
        const allVolumes = volumesIn(options.outline());
        const stepOption = (direction: -1 | 1): Partial<ContextMenuItem> => {
            const planned = stepChapters(options.outline(), chapters, direction);
            return {
                shortcut: direction < 0 ? "Alt+↑" : "Alt+↓",
                ...(planned.status === "ok"
                    ? {}
                    : {
                        disabled: true,
                        ...(planned.status === "cross-volume" ? {title: text("chapterOutline.moveCrossVolumeDisabled")} : {}),
                    }),
            };
        };
        const separator: ContextMenuItem = {separator: true};
        const moveEntries: ContextMenuItem[] = options.searching.value ? [] : [
            item(text("chapterOutline.moveUp"), "i-lucide-arrow-up", () => step(id, -1), stepOption(-1)),
            item(text("chapterOutline.moveDown"), "i-lucide-arrow-down", () => step(id, 1), stepOption(1)),
            ...(allVolumes.length === 0 ? [] : [{
                label: text("chapterOutline.moveManyTo", {count: nodes.length}),
                iconClass: "i-lucide-folder-input",
                children: allVolumes.map((group) => ({
                    label: group.title,
                    disabled: !wouldChangeOutline(options.outline(), chapters, {volume: group.volume}),
                    action: () => void move({kind: "chapters", chapters, place: {volume: group.volume}}, id, true),
                })),
                ...locked,
            }]),
            separator,
        ];
        return [
            ...moveEntries,
            item(text("chapterOutline.delete"), "i-lucide-trash-2", () => remove(id), {
                tone: "danger",
                shortcut: "Delete",
                ...(stuck === null ? {} : {disabled: true, title: stuck}),
            }),
        ];
    }

    function menuItems(id: string | null): ContextMenuItem[] {
        const reason = blocked.value;
        const locked = reason === null ? {} : {disabled: true, title: reason};
        const item = (key: Parameters<typeof text>[0], iconClass: string, action: () => void, more: Partial<ContextMenuItem> = {}): ContextMenuItem => ({label: text(key), iconClass, action, ...more, ...locked});
        const found = id === null ? null : spot(id);
        if (id === null || found === null) {
            return editable.value
                ? [item("chapterOutline.newChapter", "i-lucide-file-plus", () => createChapter(null)), item("chapterOutline.newVolume", "i-lucide-folder-plus", () => createVolume(null))]
                : [];
        }
        const batch = options.selectedChapters();
        if (found.node.kind === "chapter" && batch.length > 1 && batch.includes(found.node.chapter)) {
            return batchMenuItems(id, batch);
        }
        const {node, parent} = found;
        const versions = options.versions();
        const opening: ContextMenuItem[] = node.kind === "group" ? [] : [
            {label: text("chapterOutline.open"), iconClass: "i-lucide-book-open", shortcut: "Enter", action: () => options.open(node.chapter, false)},
            {label: text("chapterOutline.openAside"), iconClass: "i-lucide-columns-2", shortcut: "Ctrl+Enter", action: () => options.open(node.chapter, true)},
            ...(versions === null ? [] : [{label: text("chapterOutline.versions"), iconClass: "i-lucide-history", action: () => versions(node.chapter)}]),
        ];
        if (!editable.value) return opening;
        const stuck = undeletable(node);
        const step1 = (direction: -1 | 1): Partial<ContextMenuItem> => ({disabled: stepMove(options.outline(), id, direction) === null, shortcut: direction < 0 ? "Alt+↑" : "Alt+↓"});
        const others = node.kind === "chapter" ? volumesIn(options.outline()).filter((group) => group.key !== parent?.key) : [];
        const separator: ContextMenuItem = {separator: true};
        return [
            ...opening,
            ...(opening.length === 0 ? [] : [separator]),
            item(node.kind === "group" ? "chapterOutline.newChapterIn" : "chapterOutline.newChapterAfter", "i-lucide-file-plus", () => createChapter(id)),
            // 章上不放“新建卷”：多这一项菜单就过了 8 项，“删除”会落到滚动区外面。
            ...(node.kind === "group" ? [item("chapterOutline.newVolumeAfter", "i-lucide-folder-plus", () => createVolume(id))] : []),
            separator,
            item("chapterOutline.rename", "i-lucide-pencil", () => rename(id), {shortcut: "F2"}),
            // 查找时目录里只剩命中的，挪动看不出落在哪。
            ...(options.searching.value ? [] : [
                item("chapterOutline.moveUp", "i-lucide-arrow-up", () => step(id, -1), step1(-1)),
                item("chapterOutline.moveDown", "i-lucide-arrow-down", () => step(id, 1), step1(1)),
                ...(others.length === 0 || node.kind !== "chapter" ? [] : [{
                    label: text("chapterOutline.moveTo"),
                    iconClass: "i-lucide-folder-input",
                    children: others.map((group) => ({label: group.title, action: () => void move({kind: "chapter", chapter: node.chapter, place: {volume: group.volume}}, id, true)})),
                    ...locked,
                }]),
            ]),
            separator,
            item("chapterOutline.delete", "i-lucide-trash-2", () => remove(id), {tone: "danger", shortcut: "Delete", ...(stuck === null ? {} : {disabled: true, title: stuck})}),
        ];
    }

    return {
        edit, name, nameError, naming: working as Readonly<Ref<boolean>>, placeholder, renamed, landedSet, editable, blocked,
        writable, rename, createChapter, createVolume, commitName, cancelName, move, step, undo, redo, remove, menuItems, nameOf,
        deleteOpen, deleteDialog, confirmDelete,
        dispose: () => {
            landing = null;
            if (landedTimer !== null) clearTimeout(landedTimer);
        },
    };
}
