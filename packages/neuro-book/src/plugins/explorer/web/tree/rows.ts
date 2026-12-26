/**
 * 树的呈现投影（docs/specs/workbench/files-explorer.md 的“文件夹类型呈现”与“内容文件夹的呈现条件”）：把根、目录缓存
 * 与展开集合按深度优先展开成可见行。只用列出结果，不读正文。
 *
 * 一层目录按内容文件夹呈现，条件是它带内容根且清单状态为 `ok`；内容树里的子目录自身的文件夹类型是普通目录，不能只看
 * 类型。清单不是 `ok` 时退回普通目录的呈现，`index.md` 照常成行。
 *
 * 目录的状态（列出中、读取失败、清单不合法）挂在目录自己的行上（`problem`），不另出状态行；空目录展开后没有行。
 */

import type {TreeRow} from "@notnotype/nb-tree";

import type {DirectoryEntry, FolderKind, Listing} from "nbook/plugins/files/shared/contracts";

import {childAddress, depthOf, pathOf} from "./address";
import type {DirectorySlot, RootGroup, RootState, RootStatus} from "./model";

/** 目录行上的状态：正在列出、读取失败（`code` 是失败码）、清单不合法或读不出（`code` 是清单状态）。 */
export type Problem =
    | {readonly kind: "loading"}
    | {readonly kind: "error" | "manifest"; readonly code: string; readonly detail: string | null};

/**
 * 行带共用树的结构字段（`TreeRow`）：只有根与资源行能聚焦、能选中；输入行的按下归输入框，空的虚拟根下那一行淡字不进选择与
 * 方向键的序列。
 */
export interface RootRow extends TreeRow {
    readonly kind: "root";
    readonly id: string;
    readonly depth: 0;
    readonly parent: null;
    /** 没有绑定项目的项目根不能展开。 */
    readonly expandable: boolean;
    readonly scheme: string;
    readonly address: string;
    /** 本地方案的根（真实目录）或挂载方案的虚拟根。 */
    readonly root: RootState["kind"];
    readonly group: RootGroup;
    /** 每组第一个根（第一组除外）：分隔线画在它的上沿。 */
    readonly groupStart: boolean;
    readonly readOnly: boolean;
    /** 能往里新建、移入、粘贴：本地方案的可写根。挂载方案的虚拟根下是挂载点，不能新建。 */
    readonly accepts: boolean;
    readonly expanded: boolean;
    /** 展开着的虚拟根列出来没有条目：下面画一行淡字，读屏从根行的描述里读到同一句。 */
    readonly empty: boolean;
    readonly status: RootStatus;
    readonly problem: Problem | null;
}

export interface EntryRow extends TreeRow {
    readonly kind: "entry";
    readonly id: string;
    readonly depth: number;
    readonly address: string;
    readonly parent: string;
    readonly name: string;
    /** 显示的名字：内容文件夹里取清单的展示名，缺省真实名字。 */
    readonly label: string;
    /**
     * 名字之后的淡色副标题：展示名与真实名字不同时是真实名字，让路径可辨；内容文件夹与活页夹去掉了类型后缀时是后缀
     * （`.content`、`.binder`）。
     */
    readonly subtitle: string | null;
    readonly icon: string | null;
    readonly type: DirectoryEntry["kind"];
    readonly folder: FolderKind | null;
    /** 这一层按内容文件夹呈现：目录是节点，排序与展示名改清单。 */
    readonly content: boolean;
    /** 内容文件夹里的目录：节点行，打开区打开它的正文。 */
    readonly node: boolean;
    /** 节点有正文（`index.md`）。 */
    readonly body: boolean;
    /** 内容文件夹里是否列在清单中；不在内容文件夹里为 `null`。 */
    readonly listed: boolean | null;
    readonly manifest: boolean;
    /** 活页夹：本应用没有剧情插件，按普通目录显示并提示。 */
    readonly binder: boolean;
    readonly expandable: boolean;
    readonly expanded: boolean;
    /** 打开时的地址：文件本身，或节点的 `index.md`；不能打开为 `null`。 */
    readonly opens: string | null;
    /** 同层的位置（从 1 开始）与同层总数，按完整的同层集合计。 */
    readonly position: number;
    readonly siblings: number;
    /** 在本窗口剪贴板里等着剪切粘贴。 */
    readonly cut: boolean;
    /** 挂载方案的挂载点（一个会话、一个 Profile 的目录）：显示注册方给的标题，不能改名、删除。 */
    readonly mount: boolean;
    /** 挂载点的重点子目录（会话的 `home`）：不能改名、删除。 */
    readonly focus: boolean;
    /** 不能改动：所在方案只读，或是挂载点那一层除重点子目录以外的条目（`session.jsonl`，调淡）。 */
    readonly readOnly: boolean;
    /** 挂载点那一层除重点子目录以外的条目：调淡。 */
    readonly dim: boolean;
    /** 所在的根是本地方案还是挂载方案。 */
    readonly root: RootState["kind"];
    /** 能往里新建、移入、粘贴的目录：所在方案可写，且不是有重点子目录的挂载点那一层（会话目录本身只放宿主的文件）。 */
    readonly accepts: boolean;
    /** 能改名、删除、剪切、拖走：所在方案可写，不是挂载点、重点子目录，也不是缺失条目。 */
    readonly movable: boolean;
    /** 当前对话的会话（按会话起名的挂载方案里）或它的 Profile（按 Profile 起名的）的挂载点：行尾强调色圆点。 */
    readonly current: boolean;
    readonly problem: Problem | null;
    /** 往这一行里新建、粘贴、移入时落到哪个目录；不给时是它自己。会话行是它的 `home/`。 */
    readonly target?: string;
    /** 会话视图的会话行：行尾的时间与圆点、搜索标字。 */
    readonly session?: {readonly updatedAt: number | null; readonly open: boolean; readonly match: string};
    /** 名字由界面按语言给出的行：没有标题的会话、会话下面的“临时文件”。 */
    readonly named?: "untitledSession" | "loadingSession" | "temps";
}

/** 新建时的内联输入行：插在目标目录的第一个子项之前，内容文件夹里插在 `before` 之前。 */
export interface EditRow extends TreeRow {
    readonly kind: "edit";
    readonly id: string;
    readonly depth: number;
    readonly parent: string;
    readonly expandable: false;
    readonly expanded: false;
    readonly focusable: false;
    readonly entry: "file" | "directory";
}

/** 挂载方案的虚拟根展开了却没有条目（还没有临时文件）：一行淡字，不能选中。 */
export interface EmptyRow extends TreeRow {
    readonly kind: "empty";
    readonly id: string;
    readonly depth: 1;
    /** 虚拟根的地址。 */
    readonly parent: string;
    readonly expandable: false;
    readonly expanded: false;
    readonly focusable: false;
    readonly scheme: string;
}

/** 会话视图里一个会话的“子会话”分组：只用来收展，不是文件，不能选中，也没有文件操作。 */
export interface SessionGroupRow extends TreeRow {
    readonly kind: "session-group";
    readonly id: string;
    readonly depth: number;
    /** 所属的会话行。 */
    readonly parent: string;
    readonly expandable: true;
    readonly expanded: boolean;
    readonly selectable: false;
    readonly position: number;
    readonly siblings: number;
}

export type Row = RootRow | EntryRow | EditRow | EmptyRow | SessionGroupRow;

/** 正在新建的项：目标目录、类型与插入位置。 */
export interface Creating {
    readonly parent: string;
    readonly entry: "file" | "directory";
    readonly before: string | null;
}

/** 新建输入行的 id。 */
export function creatingId(parent: string): string {
    return `${parent}#new`;
}

/** 会话的“子会话”分组的行 id，也是它在展开集合里的键：不是文件地址，`#` 不会出现在会话 id 里，不列出也不订阅。 */
export function sessionGroupId(mount: string): string {
    return `${mount}#children`;
}

export interface ProjectionInput {
    readonly roots: ReadonlyArray<RootState>;
    readonly slots: ReadonlyMap<string, DirectorySlot>;
    readonly expanded: ReadonlySet<string>;
    readonly showManifests: boolean;
    readonly creating?: Creating | null;
    /** 剪切中的地址：源被改名或移走后地址不再出现，标记随之消失。 */
    readonly cut?: ReadonlySet<string>;
    /** 当前对话的会话 id 与 Profile：按会话起名的挂载方案里它排第一并标出，按 Profile 起名的标出那个 Profile。 */
    readonly current?: CurrentConversation;
    /** 虚拟根不列来源是用户的条目（参考资料视图）。 */
    readonly hideUserEntries?: boolean;
}

/** 虚拟根这次要列的条目。 */
function virtualEntries(input: ProjectionInput, address: string): ReadonlyArray<{readonly name: string; readonly title?: string; readonly origin?: string}> | null {
    const virtual = input.slots.get(address)?.virtual;
    if (virtual === undefined || virtual === null) return null;
    return input.hideUserEntries === true ? virtual.entries.filter((entry) => entry.origin !== "user") : virtual.entries;
}

export interface CurrentConversation {
    readonly session: string | null;
    readonly profile: string | null;
}

export function contentLayer(listing: Listing): boolean {
    return listing.contentRoot !== null && listing.manifest?.status === "ok";
}

export function projectRows(input: ProjectionInput): Row[] {
    const rows: Row[] = [];
    input.roots.forEach((root, index) => {
        const expanded = root.status.kind !== "unbound" && input.expanded.has(root.address);
        const groupStart = index > 0 && input.roots[index - 1]?.group !== root.group;
        const accepts = root.kind === "local" && !root.readOnly && root.status.kind === "live";
        const virtual = virtualEntries(input, root.address);
        const empty = expanded && root.kind === "mounted" && virtual !== null && virtual.length === 0;
        rows.push({kind: "root", id: root.address, depth: 0, parent: null, expandable: root.status.kind !== "unbound", scheme: root.scheme, address: root.address, root: root.kind, group: root.group, groupStart, readOnly: root.readOnly, accepts, expanded, empty, status: root.status, problem: expanded ? problemOf(input, root.address) : null});
        if (!expanded) return;
        directory(input, root.address, 1, rows, root);
        if (empty) rows.push({kind: "empty", id: `${root.address}#empty`, depth: 1, parent: root.address, expandable: false, expanded: false, focusable: false, scheme: root.scheme});
    });
    return rows;
}

/**
 * 一个展开的目录此刻的状态：还没有列出结果为列出中（之前列出失败则为读取失败）；有结果时，刷新失败为读取失败，它是内容根而
 * 清单不合法或读不出为清单问题（清单缺失是普通情形，不算）。收起的目录不看。
 */
function problemOf(input: Pick<ProjectionInput, "slots">, address: string): Problem | null {
    const slot = input.slots.get(address);
    // 挂载点的订阅结束了：列出结果还在，但不再跟着外部变化；行上照读取失败画，点“重试”重订。
    if (slot?.ended != null && !slot.loading) return {kind: "error", code: slot.ended, detail: null};
    // 读取失败后重新列出：列出期间显示转圈，不再显示上一次的失败。
    if (slot?.error != null && !slot.loading) return {kind: "error", code: slot.error.code, detail: slot.error.detail};
    if (slot?.error != null) return {kind: "loading"};
    if (slot === undefined || slot.listing === null) return {kind: "loading"};
    const {listing} = slot;
    if (listing.contentRoot !== null && listing.contentRoot === pathOf(address) && listing.manifest !== undefined && listing.manifest.status !== "ok" && listing.manifest.status !== "absent") {
        return {kind: "manifest", code: listing.manifest.status, detail: listing.manifest.detail};
    }
    return null;
}

/** 内容文件夹与活页夹自己的行：名字去掉类型后缀，后缀作副标题；只有后缀的名字不去。 */
function suffixOf(entry: DirectoryEntry): string | null {
    if (entry.kind !== "directory" || (entry.folder !== "content" && entry.folder !== "binder")) return null;
    const suffix = `.${entry.folder}`;
    return entry.name.endsWith(suffix) && entry.name.length > suffix.length ? suffix : null;
}

/** `parent` 是这一层在树上挂在哪一行下面：通常就是目录自己；会话视图里 `home/` 不成行，它的内容挂在会话行下。 */
function directory(input: ProjectionInput, address: string, depth: number, rows: Row[], root: RootState, parent: string = address): void {
    const slot = input.slots.get(address);
    if (slot === undefined || slot.listing === null) return;
    const {listing} = slot;
    const mounted = root.kind === "mounted";
    /** 虚拟根的条目：挂载点的标题。 */
    const virtual = virtualEntries(input, address);
    const titles = new Map((virtual ?? []).map((entry) => [entry.name, entry.title ?? null]));
    const content = contentLayer(listing);
    const listed = virtual === null ? null : new Set(virtual.map((entry) => entry.name));
    const filtered = listing.entries.filter((entry) => (entry.role !== "body" || !content) && (entry.role !== "manifest" || input.showManifests) && (listed === null || listed.has(entry.name)));
    // 挂载点那一层：当前对话的挂载点名字。会话按会话 id 排第一（排序只在浏览器端做），Profile 只标出不挪位置。
    const currentName = !mounted || depthOf(address) !== 0 ? null : root.mounts === "session" ? (input.current?.session ?? null) : root.mounts === "profile" ? (input.current?.profile ?? null) : null;
    const shown = currentName !== null && root.mounts === "session" ? [...filtered.filter((entry) => entry.name === currentName), ...filtered.filter((entry) => entry.name !== currentName)] : filtered;
    const creating = input.creating?.parent === address ? input.creating : null;
    const editRow: EditRow | null = creating === null ? null : {kind: "edit", id: creatingId(address), depth, parent, expandable: false, expanded: false, focusable: false, entry: creating.entry};
    const insertAt = editRow === null ? -1 : Math.max(0, creating?.before === null ? 0 : shown.findIndex((entry) => entry.name === creating?.before));
    if (editRow !== null && insertAt >= shown.length) rows.push(editRow);
    shown.forEach((entry, index) => {
        if (index === insertAt && editRow !== null) rows.push(editRow);
        const child = childAddress(address, entry.name);
        const isDirectory = entry.kind === "directory";
        const node = content && isDirectory;
        // 叶子节点（目录里只有正文）没有展开控件；清单不合法时内容树按普通目录显示，叶子标记不算。
        const expandable = isDirectory && !(node && entry.leaf === true);
        const expanded = expandable && input.expanded.has(child);
        const body = node && entry.body === true;
        const titled = content && entry.title !== undefined;
        const suffix = titled ? null : suffixOf(entry);
        // 挂载点与它下面一层按地址里第几段认，不按画出来的缩进：会话视图里缩进少一到两层。
        const level = depthOf(child);
        const mount = mounted && level === 1;
        const focus = mounted && level === 2 && root.focus !== null && entry.name === root.focus;
        const dim = mounted && level === 2 && root.focus !== null && !focus;
        const title = mount ? (titles.get(entry.name) ?? null) : null;
        const label = title ?? (titled ? (entry.title as string) : suffix === null ? entry.name : entry.name.slice(0, -suffix.length));
        rows.push({
            kind: "entry",
            id: child,
            depth,
            address: child,
            parent,
            name: entry.name,
            label,
            // 挂载点的名字是会话 id 这类不给人看的标识，有标题时不作副标题（悬停时看完整地址）。
            subtitle: mount ? null : (suffix ?? (label === entry.name ? null : entry.name)),
            icon: content ? (entry.icon ?? null) : null,
            type: entry.kind,
            folder: entry.folder ?? null,
            content,
            node,
            body,
            listed: content ? (entry.listed ?? null) : null,
            manifest: entry.role === "manifest",
            binder: entry.folder === "binder",
            expandable,
            expanded,
            opens: entry.kind === "file" ? child : body ? childAddress(child, "index.md") : null,
            position: index + 1,
            siblings: shown.length,
            cut: input.cut?.has(child) === true,
            mount,
            focus,
            readOnly: root.readOnly || dim,
            dim,
            root: root.kind,
            accepts: isDirectory && !root.readOnly && !dim && !(mount && root.focus !== null),
            movable: !root.readOnly && !dim && !mount && !focus && entry.kind !== "missing",
            current: mount && currentName !== null && entry.name === currentName,
            problem: expanded ? problemOf(input, child) : null,
        });
        if (expanded) directory(input, child, depth + 1, rows, root);
    });
}

export interface SessionNode {
    readonly id: string;
    readonly title: string | null;
    readonly updatedAt: number | null;
    readonly hasTemps: boolean;
    readonly open: boolean;
    readonly current: boolean;
    /** 直接的子会话；没有时不画“子会话”分组。 */
    readonly children?: ReadonlyArray<SessionNode>;
}

export interface SessionRowsInput extends Omit<ProjectionInput, "roots" | "hideUserEntries"> {
    /** 按会话起名的两个方案：有重点子目录的是会话（`sessions://`），另一个是临时文件（`temps://`）。 */
    readonly roots: ReadonlyArray<RootState>;
    readonly sessions: ReadonlyArray<SessionNode>;
    /** 每个会话末尾列出会话日志。 */
    readonly showLog: boolean;
    /** 搜索词，行上标出命中。 */
    readonly query: string;
}

/** 会话日志在会话目录里的名字。 */
const SESSION_LOG = "session.jsonl";

/**
 * 会话视图的行（docs/specs/workbench/files-explorer.md 的“会话视图”）：顶层是会话行，不经 `sessions://` 的根；展开后先是“子会话”
 * 分组（有子会话时，里面是同样的会话行），再平铺 `home/` 里的内容，有临时文件时接一行“临时文件”，开着会话日志时最后是它。会话行代表 `home/`：在它上面新建落进去。
 */
export function projectSessionRows(input: SessionRowsInput): Row[] {
    const sessions = input.roots.find((root) => root.focus !== null);
    if (sessions === undefined || sessions.focus === null) return [];
    const temps = input.roots.find((root) => root.focus === null);
    const rows: Row[] = [];
    const common = {kind: "entry", folder: null, content: false, node: false, body: false, listed: null, manifest: false, binder: false, opens: null, cut: false, focus: false, root: "mounted", subtitle: null, icon: null} as const;
    const project = (session: SessionNode, index: number, count: number, depth: number, parent: string): void => {
        const mount = childAddress(sessions.address, session.id);
        const home = childAddress(mount, sessions.focus as string);
        const expanded = input.expanded.has(mount);
        rows.push({
            ...common,
            id: mount, depth, address: mount, parent, name: session.id,
            label: session.title ?? session.id,
            // 摘要还没取到时不说它没有标题。
            ...(session.title === null ? {named: session.updatedAt === null ? "loadingSession" as const : "untitledSession" as const} : {}),
            type: "directory", expandable: true, expanded, position: index + 1, siblings: count,
            mount: true, readOnly: sessions.readOnly, dim: false, accepts: !sessions.readOnly, movable: false,
            current: session.current,
            problem: expanded ? sessionProblem(input, mount, home) : null,
            target: home,
            session: {updatedAt: session.updatedAt, open: session.open, match: input.query},
        });
        if (!expanded) return;
        const from = rows.length;
        const children = session.children ?? [];
        if (children.length > 0) {
            const group = sessionGroupId(mount);
            const open = input.expanded.has(group);
            rows.push({kind: "session-group", id: group, depth: depth + 1, parent: mount, expandable: true, expanded: open, selectable: false, position: 1, siblings: 1});
            if (open) children.forEach((child, at) => project(child, at, children.length, depth + 2, group));
        }
        const listing = input.slots.get(mount)?.listing ?? null;
        // `home/` 在第一次写文件时才建：会话目录里还没有它时没有子行，正在往里新建的照样给输入行。
        if (input.slots.get(home)?.listing != null) directory(input, home, depth + 1, rows, sessions, mount);
        else if (input.creating?.parent === home) rows.push({kind: "edit", id: creatingId(home), depth: depth + 1, parent: mount, expandable: false, expanded: false, focusable: false, entry: input.creating.entry});
        if (temps !== undefined && session.hasTemps) {
            const address = childAddress(temps.address, session.id);
            const open = input.expanded.has(address);
            rows.push({
                ...common,
                id: address, depth: depth + 1, address, parent: mount, name: session.id, label: session.id, named: "temps",
                type: "directory", expandable: true, expanded: open, position: 1, siblings: 1,
                mount: true, readOnly: temps.readOnly, dim: false, accepts: !temps.readOnly, movable: false, current: false,
                problem: open ? problemOf(input, address) : null,
            });
            if (open) directory(input, address, depth + 2, rows, temps);
        }
        if (input.showLog && listing?.entries.some((entry) => entry.name === SESSION_LOG) === true) {
            const address = childAddress(mount, SESSION_LOG);
            rows.push({
                ...common,
                id: address, depth: depth + 1, address, parent: mount, name: SESSION_LOG, label: SESSION_LOG,
                type: "file", expandable: false, expanded: false, opens: address, position: 1, siblings: 1,
                mount: false, readOnly: true, dim: true, accepts: false, movable: false, current: false, problem: null,
            });
        }
        // 会话行下直接的几项（“子会话”分组、`home/` 的内容、临时文件、日志）是同一层：位置与总数一起编。
        const direct = rows.slice(from).flatMap((row, at) => ((row.kind === "entry" || row.kind === "session-group") && row.parent === mount ? [from + at] : []));
        direct.forEach((at, position) => {
            rows[at] = {...rows[at] as EntryRow | SessionGroupRow, position: position + 1, siblings: direct.length};
        });
    };
    input.sessions.forEach((session, index) => project(session, index, input.sessions.length, 0, sessions.address));
    return rows;
}

/** 展开的会话行上的状态：会话目录读不了，或它的 `home/` 读不了（还没建出来不算）。 */
function sessionProblem(input: Pick<ProjectionInput, "slots">, mount: string, home: string): Problem | null {
    const own = problemOf(input, mount);
    if (own !== null) return own;
    const inside = input.slots.get(home);
    return inside?.error != null && inside.error.code !== "not-found" && !inside.loading ? {kind: "error", code: inside.error.code, detail: inside.error.detail} : null;
}

/**
 * 行上显示的名字：设置“隐藏 Markdown 扩展名”打开时，没有展示名的 `.md` 文件不显示 `.md`（只有扩展名的名字不去）。
 * 改名框与悬停提示用完整名字，不经这里。
 */
export function displayLabel(row: EntryRow, hideMarkdownExtension: boolean): string {
    if (!hideMarkdownExtension || row.type === "directory" || row.label !== row.name) return row.label;
    return /.\.md$/iu.test(row.name) ? row.name.slice(0, -3) : row.label;
}
