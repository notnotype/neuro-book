/**
 * 资源管理器的树模型（docs/specs/workbench/files-explorer.md）：根、按需列出的目录缓存、展开集合与经订阅的增量刷新。只依赖
 * 文件客户端；呈现投影见 `rows.ts`。
 *
 * 根由本地方案（项目、用户资产）加服务端方案表里的挂载方案组成，方案表随 `watchSchemes` 重取。订阅按单位分开：
 * - 本地方案的根整个一条订阅，从建模型起一直开着；
 * - 挂载方案的虚拟根（会话列表）在它展开、看得见时订阅 `watchRoot`，收起即撤；
 * - 挂载方案的一个挂载点（一个会话）在它展开、看得见时按挂载点订阅，收起即撤。一个挂载点的订阅结束只影响它下面的条目，
 *   不改根的状态；`root-gone`、`watch-gone`（目录被整个换掉、监视目录没了）立即重订，别的原因等用户收起再展开或刷新。
 *
 * 目录槽的时序：
 * - 一个槽同一时刻至多一个列出在途；事件既能标脏已加载的槽，也能标脏正在列出的槽（标脏的在结果到达后再列一次）。
 * - 结果只在槽仍拥有这个请求时应用：槽被作废（目录被删、改名、换了类型）或又发了新请求，旧结果丢弃。
 * - 收起的目录不重列：收到变化只记为过期，再展开时重列一次。列不出就停在失败上，等用户重试、刷新或目录再变，不自动重试。
 * - 所属订阅 `ready` 之前发出的列出可能漏掉其间的变化：`ready` 到达时把它们标脏。
 */

import {shallowRef, triggerRef} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

import {parseFileAddress, watchUnitKey} from "nbook/plugins/files/shared/contracts";
import type {FilesResult, FilesService, Listing, RootsMessage, SchemeInfo, SchemeVirtualListing, WatchMessage, WatchUnit} from "nbook/plugins/files/shared/contracts";

import {childAddress, depthOf, isWithin, nameOf, parentAddress, rebase, rootAddress, schemeOf} from "./address";
import {invalidation} from "./invalidate";

export type RootStatus = {readonly kind: "unbound"} | {readonly kind: "live"} | {readonly kind: "ended"; readonly reason: string};

/** 根的分组：作品（项目、用户资产）、Agent、参考资料；组间画分隔线（docs/specs/workbench/files-explorer.md）。 */
export type RootGroup = "work" | "agent" | "reference";

export interface RootState {
    readonly scheme: string;
    readonly address: string;
    /** 本地方案的根是真实目录；挂载方案的根是虚拟目录，第一层是挂载点。 */
    readonly kind: "local" | "mounted";
    readonly group: RootGroup;
    /** 方案没有写能力：行尾画锁，菜单里不出现改动的项。 */
    readonly readOnly: boolean;
    /** 挂载方案的重点子目录（会话的 `home`）；没有为 null。 */
    readonly focus: string | null;
    /** 挂载点按什么起名（会话 id 或 Profile 名）：当前会话、当前 Profile 据此排序与标出；没有为 null。 */
    readonly mounts: "session" | "profile" | null;
    readonly status: RootStatus;
}

/** 一个目录的缓存：最后一份列出结果、最后一次失败、是否正在列出、收起期间是否过期。 */
export interface DirectorySlot {
    readonly listing: Listing | null;
    /** 挂载方案的虚拟根：条目（挂载点）的标题与元数据。`listing` 里同时有按目录列出的同一组条目。 */
    readonly virtual?: SchemeVirtualListing | null;
    readonly error: {readonly code: string; readonly detail: string} | null;
    readonly loading: boolean;
    readonly stale: boolean;
    /** 挂载点的订阅以不重订的原因结束了（原因码）：树上它下面不再随外部变化更新，行上显示，用户“重试”或“刷新”时重订。 */
    readonly ended?: string | null;
}

/** 展开、选择与焦点要跟着改写或移除的地址（改名与删除事件）。 */
export interface PathChanges {
    readonly moves: ReadonlyArray<{readonly from: string; readonly to: string}>;
    readonly removed: ReadonlyArray<string>;
}

export interface TreeModelOptions {
    readonly files: FilesService;
    /** 窗口绑定了项目时才有 `project://` 根。 */
    readonly bound: boolean;
    /** 初始展开的目录（完整地址，含根）；缺省时项目根展开、其余折叠。 */
    readonly expanded?: Iterable<string>;
    /** 展开集合变了：持久化据此保存。 */
    readonly onExpandedChange?: (expanded: ReadonlySet<string>) => void;
    /** 改名与删除改写了地址：选择与焦点据此跟随。 */
    readonly onPathsChanged?: (changes: PathChanges) => void;
    /** 监听者里抛出的异常等意外：交给诊断。 */
    readonly report: (error: unknown) => void;
    /** 预期之内的失败（名字被拒、目录列不出）的码与原文：界面上只写得下原因，原文记进诊断。`report` 只收意外的错误。 */
    readonly recordFailure?: (message: string) => void;
}

export interface TreeModel {
    readonly roots: Readonly<ShallowRef<ReadonlyArray<RootState>>>;
    /** 方案表取过一次了（取到或没取到）：这之后根里还没有的方案就是没有，不是还没读到。 */
    readonly schemesLoaded: Readonly<ShallowRef<boolean>>;
    /** 目录地址 → 缓存。读它的 `computed` 随任何槽的变化重新求值。 */
    readonly slots: Readonly<ShallowRef<ReadonlyMap<string, DirectorySlot>>>;
    readonly expanded: Readonly<ShallowRef<ReadonlySet<string>>>;
    /** 展开一个目录；展开挂载点时连带展开它的重点子目录。 */
    expand(address: string): void;
    collapse(address: string): void;
    /** 收起除根以外的全部目录；给 `within` 时只收它认的那些。 */
    collapseAll(within?: (address: string) => boolean): void;
    /** 重列全部已加载的目录（用户点“刷新”）；结束了的挂载点订阅重新订阅。 */
    refresh(): void;
    /** 重列一个目录（读取失败后的“重试”）。 */
    retry(address: string): void;
    /** 根的订阅结束后重新订阅并重列。 */
    reconnect(scheme: string): void;
    /** 整体换成一组展开的目录（偏好的重读与放弃）。 */
    setExpanded(addresses: Iterable<string>): void;
    /**
     * 这些挂载点直接看得见：展开了就列出、订阅，不要求虚拟根展开，虚拟根的列出里没有它们也不收起（会话视图的会话不受
     * `sessions://` 根列出的上限限制）。每次整份换掉。
     */
    pin(mounts: Iterable<string>): void;
    isPinned(address: string): boolean;
    dispose(): void;
}

interface Slot {
    listing: Listing | null;
    virtual: SchemeVirtualListing | null;
    error: {code: string; detail: string} | null;
    request: {readonly seq: number; readonly abort: AbortController} | null;
    /** 请求在途期间又变了：结果到达后再列一次。 */
    dirty: boolean;
    stale: boolean;
    /** 请求在所属订阅 `ready` 之前发出。 */
    early: boolean;
}

/** 订阅单位：本地方案的根、挂载方案的虚拟根、挂载方案的一个挂载点。键同时是 `ready` 与订阅表的键。 */
type Unit =
    | {readonly kind: "local"; readonly key: string; readonly unit: WatchUnit; readonly scheme: string}
    | {readonly kind: "root"; readonly key: string; readonly scheme: string}
    | {readonly kind: "mount"; readonly key: string; readonly unit: WatchUnit; readonly scheme: string; readonly address: string};

/** 订阅结束后立即重订的原因：目录被整个换掉、监视目录没了，挂载点本身还在（同编辑器的文档存储）。 */
const RESUBSCRIBE = new Set(["root-gone", "watch-gone"]);

const LOCAL_ROOTS = ["project", "user"] as const;
const LOCAL_KEYS: ReadonlySet<string> = new Set(LOCAL_ROOTS.map((scheme) => watchUnitKey({kind: "local", scheme})));

/** 订阅表里的键是不是挂载点的（另两种是本地根与 `root:` 开头的虚拟根）。 */
const unitKeyIsMount = (key: string): boolean => !key.startsWith("root:") && !LOCAL_KEYS.has(key);

function unitOf(address: string): Unit {
    const parsed = parseFileAddress(address);
    if (!parsed.ok) throw new RangeError(parsed.detail);
    const target = parsed.address;
    if (target.kind === "local") {
        const unit: WatchUnit = {kind: "local", scheme: target.resource.scheme};
        return {kind: "local", key: watchUnitKey(unit), unit, scheme: target.resource.scheme};
    }
    if (target.mount === "") return {kind: "root", key: `root:${target.scheme}`, scheme: target.scheme};
    const unit: WatchUnit = {kind: "mounted", scheme: target.scheme, mount: target.mount};
    return {kind: "mount", key: watchUnitKey(unit), unit, scheme: target.scheme, address: rootAddress(target.scheme) + target.mount};
}

/** 虚拟根按目录列出：条目都是挂载点（目录），标题与元数据另存在槽的 `virtual` 里。 */
function virtualListing(virtual: SchemeVirtualListing): Listing {
    return {folder: "plain", contentRoot: null, entries: virtual.entries.map((entry) => ({name: entry.name, kind: "directory"}))};
}

function mountedRoot(info: SchemeInfo, previous: RootState | undefined): RootState {
    return {
        scheme: info.name,
        address: rootAddress(info.name),
        kind: "mounted",
        group: info.group,
        readOnly: info.readOnly,
        focus: info.focus,
        mounts: info.mounts,
        status: previous?.status ?? {kind: "live"},
    };
}

export function createTreeModel(options: TreeModelOptions): TreeModel {
    const {files} = options;
    const roots = shallowRef<RootState[]>(LOCAL_ROOTS.map((scheme): RootState => ({
        scheme,
        address: rootAddress(scheme),
        kind: "local",
        group: "work",
        readOnly: false,
        focus: null,
        mounts: null,
        status: scheme === "project" && !options.bound ? {kind: "unbound"} : {kind: "live"},
    })));
    const schemesLoaded = shallowRef(false);
    const store = new Map<string, Slot>();
    const slots = shallowRef<Map<string, DirectorySlot>>(new Map());
    const expanded = shallowRef<Set<string>>(new Set(options.expanded ?? [rootAddress("project")]));
    const ready = new Set<string>();
    const watches = new Map<string, () => void>();
    /** 不经虚拟根就看得见的挂载点（`pin`）。 */
    let pinned: ReadonlySet<string> = new Set();
    /** 结束了、不立即重订的挂载点订阅（键 → 原因）：收起（不再需要）、重试或刷新时清掉，之后再需要时重开。 */
    const ended = new Map<string, string>();
    let seq = 0;
    let schemesSeq = 0;
    let disposed = false;

    const publish = (address: string): void => {
        const slot = store.get(address);
        if (slot === undefined) slots.value.delete(address);
        else slots.value.set(address, {listing: slot.listing, virtual: slot.virtual, error: slot.error, loading: slot.request !== null, stale: slot.stale, ended: endedAt(address)});
        triggerRef(slots);
    };
    /** 挂载点自己那一格上的结束原因；别的目录没有。 */
    const endedAt = (address: string): string | null => {
        const unit = unitOf(address);
        return unit.kind === "mount" && unit.address === address ? (ended.get(unit.key) ?? null) : null;
    };
    /** 改了 `ended` 之后重发挂载点那一格。 */
    const publishMount = (key: string): void => {
        for (const address of store.keys()) {
            const unit = unitOf(address);
            if (unit.kind === "mount" && unit.key === key && unit.address === address) publish(address);
        }
    };
    const expandedChanged = (): void => {
        triggerRef(expanded);
        options.onExpandedChange?.(expanded.value);
    };
    const rootOf = (address: string): RootState | undefined => {
        const scheme = schemeOf(address);
        return roots.value.find((root) => root.scheme === scheme);
    };
    const live = (address: string): boolean => rootOf(address)?.status.kind === "live";

    /** 目录在树上可见：它与全部祖先都展开、祖先都已列出，所在的根还在。 */
    const visible = (address: string): boolean => {
        if (!expanded.value.has(address)) return false;
        if (pinned.has(address)) return rootOf(address) !== undefined;
        const parent = parentAddress(address);
        if (parent === null) return rootOf(address) !== undefined;
        return visible(parent) && store.get(parent)?.listing != null;
    };

    const request = (address: string): void => {
        let slot = store.get(address);
        if (slot === undefined) {
            slot = {listing: null, virtual: null, error: null, request: null, dirty: false, stale: false, early: false};
            store.set(address, slot);
        }
        slot.request?.abort.abort();
        const current = {seq: ++seq, abort: new AbortController()};
        slot.request = current;
        slot.dirty = false;
        slot.early = !ready.has(unitOf(address).key);
        publish(address);
        const root = rootOf(address);
        const virtual = root?.kind === "mounted" && address === root.address;
        const pending: Promise<FilesResult<{readonly listing: Listing; readonly virtual: SchemeVirtualListing | null}>> = virtual
            ? files.listRoot(root.scheme, {signal: current.abort.signal}).then((result) => (result.ok ? {ok: true, value: {listing: virtualListing(result.value), virtual: result.value}} : result))
            : files.list(address, {signal: current.abort.signal}).then((result) => (result.ok ? {ok: true, value: {listing: result.value, virtual: null}} : result));
        void pending.then((result) => {
            const owner = store.get(address);
            if (disposed || owner === undefined || owner.request !== current) return;
            owner.request = null;
            // 失败也清：留着过期的话，下面的 `ensureVisible` 会立刻再发一次，一直失败就一直重列，行上也一直是“正在列出”。
            owner.stale = false;
            if (result.ok) {
                owner.listing = result.value.listing;
                owner.virtual = result.value.virtual;
                owner.error = null;
                // 在途期间已经变了（例如子目录改了名、展开已改写到新地址）：旧快照不能证明谁不在了，等重列的结果再修剪。
                if (!owner.dirty) prune(address, result.value.listing);
            } else {
                const before = owner.error;
                owner.error = {code: result.code, detail: result.detail};
                // 行上只写得下原因，原文记诊断。目录会反复重列，同一个失败只记一次；不在了的原文没有更多可说。
                if (result.code !== "not-found" && (before?.code !== result.code || before.detail !== result.detail)) options.recordFailure?.(`listing ${address} failed: ${result.code}: ${result.detail}`);
            }
            const again = owner.dirty;
            owner.dirty = false;
            publish(address);
            if (again) relist(address);
            ensureVisible();
        });
    };

    /** 目录变了：在途的等结果后再列；可见的立即重列；收起的记为过期。 */
    const relist = (address: string): void => {
        const slot = store.get(address);
        if (slot === undefined) return;
        if (slot.request !== null) slot.dirty = true;
        else if (visible(address) && live(address)) request(address);
        else {
            slot.stale = true;
            publish(address);
        }
    };

    /** 展开集合里、父目录已列出但自己还没列出（或已过期）的目录：发出列出；再按可见的目录开、撤订阅。 */
    const ensureVisible = (): void => {
        if (disposed) return;
        for (const address of expanded.value) {
            if (!live(address) || !visible(address)) continue;
            const slot = store.get(address);
            if (slot === undefined || (slot.stale && slot.request === null)) request(address);
        }
        syncWatches();
    };

    /**
     * 挂载点的重点子目录（会话的 `home`）：还没建出来时也留在展开集合里，建出之后直接展开（新对话先展开、Agent 第一次写之后
     * 树上就出现文件）。
     */
    const isFocus = (address: string): boolean => {
        const root = rootOf(address);
        return root?.kind === "mounted" && root.focus !== null && depthOf(address) === 2 && nameOf(address) === root.focus;
    };

    /** 父目录列出后，确认不在了的展开子目录连同后代从展开集合里去掉；没加载到的保留。 */
    const prune = (directory: string, listing: Listing): void => {
        const present = new Set(listing.entries.filter((entry) => entry.kind === "directory").map((entry) => childAddress(directory, entry.name)));
        const absent = [...expanded.value].filter((address) => parentAddress(address) === directory && !present.has(address) && !isFocus(address) && !pinned.has(address));
        if (absent.length === 0) return;
        for (const address of [...expanded.value]) if (absent.some((gone) => isWithin(address, gone))) expanded.value.delete(address);
        expandedChanged();
    };

    const drop = (prefix: string): void => {
        for (const [address, slot] of [...store]) {
            if (!isWithin(address, prefix)) continue;
            slot.request?.abort.abort();
            store.delete(address);
            publish(address);
        }
    };

    /** 属于这个订阅单位的已缓存目录：挂载方案的虚拟根不属于任何挂载点。 */
    const scopedTo = (unit: Unit): string[] => [...store.keys()].filter((address) => unitOf(address).key === unit.key);

    /** 撤销单位里在途的列出：结束之后到达的结果属于旧的资格，按请求不再归属丢弃。 */
    const abortIn = (unit: Unit): void => {
        for (const address of scopedTo(unit)) {
            const slot = store.get(address) as Slot;
            if (slot.request === null) continue;
            slot.request.abort.abort();
            slot.request = null;
            slot.dirty = false;
            publish(address);
        }
    };

    const onChanges = (unit: Unit, message: WatchMessage): void => {
        if (message.kind === "ready") {
            ready.add(unit.key);
            for (const address of scopedTo(unit)) {
                const slot = store.get(address) as Slot;
                if (!slot.early) continue;
                slot.early = false;
                relist(address);
            }
            return;
        }
        if (message.kind === "resync") {
            for (const address of scopedTo(unit)) relist(address);
            return;
        }
        if (message.kind === "ended") {
            ready.delete(unit.key);
            watches.delete(unit.key);
            abortIn(unit);
            if (unit.kind === "local") {
                roots.value = roots.value.map((root) => (root.scheme === unit.scheme ? {...root, status: {kind: "ended", reason: message.reason}} : root));
                return;
            }
            if (unit.kind === "mount") {
                // 挂载点没了或换了目录：它与它的父目录（虚拟根）都重列，不在的按删除收起；目录还在就重订。
                if (!RESUBSCRIBE.has(message.reason)) ended.set(unit.key, message.reason);
                for (const address of scopedTo(unit)) relist(address);
                relist(rootAddress(unit.scheme));
                ensureVisible();
            }
            return;
        }
        const change = invalidation(unit.scheme, message.events, scopedTo(unit));
        for (const prefix of change.gone) drop(prefix);
        if (change.moves.length > 0 || change.removed.length > 0) {
            const next = new Set<string>();
            for (const address of expanded.value) {
                if (change.removed.some((prefix) => isWithin(address, prefix))) continue;
                next.add(change.moves.reduce((current, move) => rebase(current, move.from, move.to), address));
            }
            expanded.value = next;
            options.onExpandedChange?.(next);
            options.onPathsChanged?.({moves: change.moves, removed: change.removed});
        }
        for (const address of change.dirty) relist(address);
        ensureVisible();
    };

    const onRoot = (unit: Unit, message: RootsMessage): void => {
        const address = rootAddress(unit.scheme);
        if (message.kind === "ready") {
            ready.add(unit.key);
            const slot = store.get(address);
            if (slot?.early === true) {
                slot.early = false;
                relist(address);
            }
            return;
        }
        if (message.kind === "changed") {
            relist(address);
            return;
        }
        ready.delete(unit.key);
        watches.delete(unit.key);
        abortIn(unit);
        roots.value = roots.value.map((root) => (root.scheme === unit.scheme ? {...root, status: {kind: "ended", reason: message.reason}} : root));
        // 根停了，它下面的挂载点订阅也撤掉；重连时按可见的再开。
        syncWatches();
    };

    const guarded = <T>(handle: (message: T) => void) => (message: T): void => {
        if (disposed) return;
        try {
            handle(message);
        } catch (error) {
            options.report(error);
        }
    };

    const open = (unit: Unit): void => {
        watches.get(unit.key)?.();
        // 订阅可能在 `watch` 返回之前就同步结束（并已删掉登记、甚至重订了一条）：先占位，返回后登记已不是这个占位就撤掉它。
        const placeholder = (): void => undefined;
        watches.set(unit.key, placeholder);
        const release = unit.kind === "root"
            ? files.watchRoot(unit.scheme, guarded((message: RootsMessage) => onRoot(unit, message)))
            : files.watch(unit.unit, guarded((message: WatchMessage) => onChanges(unit, message)));
        if (disposed || watches.get(unit.key) !== placeholder) {
            release();
            return;
        }
        watches.set(unit.key, release);
    };

    const close = (key: string): void => {
        const release = watches.get(key);
        watches.delete(key);
        ready.delete(key);
        release?.();
    };

    /**
     * 按可见的目录开、撤挂载方案的订阅：虚拟根展开且可见时订它的根，挂载点里有可见的展开目录时订这个挂载点。本地方案的根
     * 一直订着，不经这里。
     */
    const syncWatches = (): void => {
        const wanted = new Map<string, Unit>();
        for (const address of expanded.value) {
            const root = rootOf(address);
            if (root?.kind !== "mounted" || root.status.kind !== "live" || !visible(address)) continue;
            const unit = unitOf(address);
            wanted.set(unit.key, unit);
        }
        for (const key of [...watches.keys()]) if (!LOCAL_KEYS.has(key) && !wanted.has(key)) close(key);
        for (const key of [...ended.keys()]) {
            if (wanted.has(key)) continue;
            ended.delete(key);
            publishMount(key);
        }
        for (const [key, unit] of wanted) {
            if (watches.has(key) || ended.has(key)) continue;
            // 订阅之前已缓存的目录可能漏掉了变化：`ready` 后重列。
            for (const address of scopedTo(unit)) (store.get(address) as Slot).early = true;
            open(unit);
        }
    };

    const watchLocal = (scheme: "project" | "user"): void => open(unitOf(rootAddress(scheme)));

    /** 方案表到了（或重取了）：挂载方案的根按表排在本地根之后，撤回的方案连同缓存与订阅一起去掉。 */
    const adoptSchemes = (infos: ReadonlyArray<SchemeInfo>): void => {
        const previous = new Map(roots.value.map((root) => [root.scheme, root]));
        const next: RootState[] = roots.value.filter((root) => root.kind === "local");
        for (const info of infos) if (!(LOCAL_ROOTS as ReadonlyArray<string>).includes(info.name)) next.push(mountedRoot(info, previous.get(info.name)));
        const kept = new Set(next.map((root) => root.scheme));
        for (const root of roots.value) {
            if (kept.has(root.scheme)) continue;
            drop(root.address);
            for (const key of [...watches.keys()]) if (key === `root:${root.scheme}` || key.startsWith(root.address)) close(key);
        }
        roots.value = next;
        ensureVisible();
    };

    const loadSchemes = (): void => {
        const mine = ++schemesSeq;
        void files.schemes().then((result) => {
            if (disposed || mine !== schemesSeq) return;
            if (result.ok) adoptSchemes(result.value);
            else options.report(new Error(`取不到方案表：${result.code} ${result.detail}`));
            schemesLoaded.value = true;
        });
    };

    for (const scheme of LOCAL_ROOTS) if (scheme !== "project" || options.bound) watchLocal(scheme);
    const stopSchemes = files.watchSchemes(() => {
        if (!disposed) loadSchemes();
    });
    loadSchemes();
    ensureVisible();

    return {
        roots,
        schemesLoaded,
        slots,
        expanded,
        expand: (address) => {
            const added = [address];
            const root = rootOf(address);
            if (root?.kind === "mounted" && root.focus !== null && depthOf(address) === 1) added.push(childAddress(address, root.focus));
            let changed = false;
            for (const item of added) {
                if (expanded.value.has(item)) continue;
                expanded.value.add(item);
                changed = true;
            }
            if (!changed) return;
            expandedChanged();
            ensureVisible();
        },
        collapse: (address) => {
            if (!expanded.value.delete(address)) return;
            expandedChanged();
            syncWatches();
        },
        collapseAll: (within) => {
            const kept = new Set([...expanded.value].filter((address) => parentAddress(address) === null || (within !== undefined && !within(address))));
            if (kept.size === expanded.value.size) return;
            expanded.value = kept;
            options.onExpandedChange?.(kept);
            syncWatches();
        },
        refresh: () => {
            const stopped = [...ended.keys()];
            ended.clear();
            for (const key of stopped) publishMount(key);
            // 挂载点的订阅也重开：订阅还开着却已不跟踪（例如监视目录被删了又建）时，用户能靠“刷新”恢复。
            for (const key of [...watches.keys()]) if (unitKeyIsMount(key)) close(key);
            for (const address of [...store.keys()]) relist(address);
            ensureVisible();
        },
        retry: (address) => {
            const unit = unitOf(address);
            if (unit.kind === "mount" && unit.address === address && ended.delete(unit.key)) {
                publishMount(unit.key);
                ensureVisible();
            }
            if (store.get(address)?.request == null && live(address)) request(address);
        },
        reconnect: (scheme) => {
            const root = roots.value.find((candidate) => candidate.scheme === scheme);
            if (root === undefined || root.status.kind !== "ended") return;
            roots.value = roots.value.map((candidate) => (candidate.scheme === scheme ? {...candidate, status: {kind: "live"}} : candidate));
            // 断开期间的变化都可能漏掉：已缓存的全部按订阅之前发出处理，`ready` 后重列。
            for (const [address, slot] of store) if (schemeOf(address) === scheme) slot.early = true;
            if (root.kind === "local") watchLocal(scheme as "project" | "user");
            ensureVisible();
        },
        pin: (mounts) => {
            pinned = new Set(mounts);
            ensureVisible();
        },
        isPinned: (address) => pinned.has(address),
        setExpanded: (addresses) => {
            expanded.value = new Set(addresses);
            options.onExpandedChange?.(expanded.value);
            ensureVisible();
        },
        dispose: () => {
            disposed = true;
            stopSchemes();
            for (const release of watches.values()) release();
            watches.clear();
            for (const slot of store.values()) slot.request?.abort.abort();
        },
    };
}
