/**
 * 资源管理器的控制器（docs/specs/workbench/files-explorer.md 的“新应用的插件、命令与界面”）：持有树模型、选择、显示
 * 偏好、正在进行的编辑与确认、提示与操作结果。入口在视图第一次挂上时建一个，活到入口停止；视图停放、移动、渲染重试
 * 只解绑再绑定同一个控制器。组件经它取数据、发动作，不持有文件客户端或网络协议。
 *
 * 四个视图共用这一个控制器（“四个视图”）：树模型、剪贴板与进行中的操作一份；选择也是一份，记着它在哪个视图
 * （`selectionView`），在另一个视图里选就换掉。输入框、确认框、结果与提示画在它们对象所在的视图里（`viewOf`），同一时刻只画一份。
 * 各方法的 `view` 省略时是不分视图的整棵树。
 *
 * 写操作都经文件服务、由服务端排他重验；树不做乐观更新，结果经变更事件回到树上。写操作的对象在发起时冻结（改名与
 * 删除带 `identify` 的令牌），之后选择怎么变都不改投。
 */

import {click, contextSelect, EMPTY_SELECTION, prune} from "@notnotype/nb-tree";
import type {Modifiers, MotionNote, Selection, TreeKey} from "@notnotype/nb-tree";
import {computed, shallowRef, watch} from "@vue/reactivity";
import type {ComputedRef, ShallowRef} from "@vue/reactivity";

import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import type {DocumentCoordinator, DocumentLease} from "nbook/plugins/editor/shared/contracts";
import type {BatchHandle, BatchResult, FilesResult, FilesService, ItemResult, ManifestIssue, OperationDone} from "nbook/plugins/files/shared/contracts";
import type {DisplayText} from "nbook/shared/localized-text";

import {dropKey, resolveBlankDrop, resolveDrop, resolveEditorDrop} from "./actions/drop";
import type {DropAction, DropOver} from "./actions/drop";
import {candidateName, planNames} from "./actions/paste-plan";
import type {CollisionChoice, PlanSource} from "./actions/paste-plan";
import {shiftNames} from "./actions/reorder-plan";
import {childAddress, depthOf, isWithin, nameOf, parentAddress, pathOf, rootAddress, schemeOf, transferUnitOf} from "./tree/address";
import {treeKey} from "./tree/keys";
import {createTreeModel} from "./tree/model";
import type {RootState, TreeModel} from "./tree/model";
import {creatingId, projectRows, projectSessionRows, sessionGroupId} from "./tree/rows";
import type {Creating, CurrentConversation, EntryRow, Row} from "./tree/rows";
import {followPaths} from "./tree/follow-paths";
import {EXPLORER_VIEW_KINDS, userCounterpart, viewKindOfRoot} from "./tree/views";
import type {ExplorerViewKind, ViewScope} from "./tree/views";
import type {SessionItem, SessionList, SessionScope} from "./sessions/session-list";

/** 打开编辑器的命令；编辑器区随 t71 登记它。 */
export const OPEN_COMMAND = "nbook.editor.open";

export type OpenMode = "preview" | "permanent";

/** 单项写操作的名字：提示里据此说明是哪个动作没做成。 */
export type ActionName = "create" | "rename" | "delete" | "create-content" | "convert" | "display" | "include" | "drop" | "reorder" | "copy" | "cut" | "move";

/** 批量动作：删除、复制（粘贴复制的项）与移动（粘贴剪切的项、拖动移入）。 */
export type BatchAction = "delete" | "copy" | "move";

/** 结果区的一条提示。 */
export type Notice =
    | {readonly kind: "editor-missing"; readonly address: string}
    /** `reason` 是打开命令给的原因，显示时才按当前语言翻。 */
    | {readonly kind: "open-failed"; readonly address: string; readonly reason: DisplayText}
    /** `reason`：码不是文件服务的（复制之前请编辑器保存）时由拥有者给的原因；没有时按码取。 */
    | {readonly kind: "failed"; readonly action: ActionName; readonly address: string; readonly code: string; readonly reason?: DisplayText; readonly detail: string}
    /** 文件已改而清单没改成（docs/specs/workspace/folder-kinds.md 的“失败与恢复”）。 */
    | {readonly kind: "manifest"; readonly action: ActionName; readonly address: string; readonly issues: ReadonlyArray<ManifestIssue>};

/**
 * 内联输入的名字错误：空、含 `/` 等不合法字符、同名，服务端的失败码（`failure`），或要先在编辑器里处理的文档（`unsettled` 的
 * `detail` 是它们的地址）。
 */
export type NameError = {readonly code: "empty" | "invalid" | "conflict"} | {readonly code: "failed"; readonly failure: string} | {readonly code: "unsettled"; readonly detail: string};

export type Editing =
    | {readonly mode: "create"; readonly creating: Creating; readonly name: string; readonly error: NameError | null; readonly busy: boolean}
    | {readonly mode: "rename"; readonly address: string; readonly token: string; readonly name: string; readonly error: NameError | null; readonly busy: boolean};

/** 冻结的操作对象：地址与发起时取得的身份令牌。 */
export interface Frozen {
    readonly address: string;
    readonly token: string;
}

/** 剪贴板里的一项：冻结的地址与令牌，加上排名字要用的名字与是否目录。 */
export interface ClipItem extends Frozen {
    readonly name: string;
    readonly directory: boolean;
}

/**
 * 本窗口的文件剪贴板：资源引用与复制或剪切的意图，不存字节、不碰系统剪贴板。`id` 每次复制或剪切都换新，迟到的粘贴
 * 结果据此判断剪贴板是不是还是发起时的那一份。
 */
export interface Clipboard {
    readonly id: number;
    readonly mode: "copy" | "cut";
    /** 搬运单位（`transferUnitOf`）：只能粘贴到同一单位里。 */
    readonly unit: string;
    readonly items: ReadonlyArray<ClipItem>;
}

export type Dialog =
    /** `unsaved`：删除后会丢掉未保存修改的打开文档（编辑器的文档协调给出）。 */
    | {readonly kind: "delete"; readonly items: ReadonlyArray<Frozen>; readonly busy: boolean; readonly unsaved: ReadonlyArray<string>}
    /** 复制的源里有未保存修改的打开文档：先保存再复制、复制磁盘版本或取消（docs/specs/workbench/editor.md 输出 23）。 */
    /** `saveable` 为假：其中有文档的视图写不出（docs/specs/workbench/editor.md 输出 61），不能“先保存再复制”。 */
    | {readonly kind: "dirty-copy"; readonly documents: ReadonlyArray<string>; readonly saveable: boolean}
    | {readonly kind: "display"; readonly address: string; readonly name: string; readonly title: string; readonly icon: string; readonly busy: boolean}
    /** 粘贴或拖动移入时同名：源与目标的真实地址、预填的候选名，以及改名输入的错误。 */
    | {readonly kind: "collision"; readonly action: "copy" | "move"; readonly source: string; readonly target: string; readonly candidate: string; readonly error: NameError | null; readonly busy: false};

/** 逐项结果：服务端的结果，或用户在碰撞对话框里跳过、取消了剩余而没有提交的项。 */
export type ReportResult = ItemResult | {readonly status: "declined"; readonly reason: "skip" | "cancel"};

/** 一次批量的逐项结果：与发起时的对象按下标对齐；复制与移动带目标地址。 */
export interface OperationReport {
    readonly action: BatchAction;
    readonly items: ReadonlyArray<{readonly address: string; readonly target: string | null; readonly result: ReportResult}>;
    readonly manifests: ReadonlyArray<ManifestIssue>;
    readonly truncated: boolean;
}

/** 正在进行的批量：结果区显示“进行中”与“取消”。 */
export interface Running {
    readonly action: BatchAction;
    readonly count: number;
    /** 这一批的第一个对象，决定它画在哪个视图里。 */
    readonly address: string;
    cancel(): void;
}

/** 结果未知的批量：在用户放弃之前挡住复制、剪切、粘贴、拖动与删除。 */
export interface Unknown {
    readonly action: BatchAction;
    readonly items: ReadonlyArray<{readonly address: string; readonly target: string | null}>;
    /** 发起它的剪贴板；放弃时一并清掉。拖动发起的为 `null`。 */
    readonly clipboard: number | null;
}

/** 拖动中：冻结的源与最后显示过的落点动作。放下时只提交与它相同的动作。 */
export interface DragState {
    readonly sources: ReadonlyArray<string>;
    readonly over: DropOver | null;
    readonly action: DropAction;
}

/** 各动作此刻能不能做：菜单、公开键与命令共用。 */
export interface Availability {
    readonly create: boolean;
    readonly rename: boolean;
    readonly delete: boolean;
    readonly createContent: boolean;
    readonly convert: boolean;
    readonly display: boolean;
    readonly include: boolean;
    readonly drop: boolean;
    readonly moveUp: boolean;
    readonly moveDown: boolean;
    readonly copy: boolean;
    readonly cut: boolean;
    readonly paste: boolean;
}

/** 动作的结果：做不了时给出原因的键（见 `messages.ts`），由命令转成 `unavailable`。 */
export type ActionResult = {readonly ok: true} | {readonly ok: false; readonly reason: UnavailableReason};

export type UnavailableReason = "no-target" | "no-selection" | "not-applicable" | "busy" | "stopped" | "unknown-outcome" | "empty-clipboard" | "cross-root" | "copy-failed";

/** 树内按键的结果：没处理、处理了，或要在某一行打开右键菜单。 */
export type KeyOutcome = "none" | "handled" | {readonly menu: string};

export interface ExplorerControllerOptions {
    readonly files: FilesService;
    readonly commands: Pick<CommandService, "execute">;
    /** 窗口绑定了项目。 */
    readonly bound: boolean;
    readonly expanded?: Iterable<string>;
    readonly onExpandedChange?: (expanded: ReadonlySet<string>) => void;
    readonly showManifests?: boolean;
    /** 编辑器的文档协调：复制、移动、改名与删除前结算未保存的修改；编辑器没有加载时为空，直接放行。 */
    readonly documents?: DocumentCoordinator;
    /** 系统剪贴板（“复制路径”）；浏览器里是 `navigator.clipboard`，没有时复制路径不可用。 */
    readonly clipboard?: {writeText(text: string): Promise<void>};
    /** 当前对话的会话与 Profile（agent 的公开状态）；响应式读取。不给时没有当前会话。 */
    readonly current?: () => CurrentConversation;
    /** 设置“跟随当前对话”；响应式读取。不给时不跟随。 */
    readonly follow?: () => boolean;
    /** 会话视图的会话从哪来；不给时按会话起名的方案照普通挂载方案画（官网的演示、Lab、测试）。后两项响应式读取。 */
    readonly sessions?: {readonly list: SessionList; readonly scope: () => SessionScope; readonly showLog: () => boolean; readonly focus: (sessionId: string) => void};
    readonly report: (error: unknown) => void;
    /** 预期之内的失败（名字被拒、目录列不出）的码与原文：界面上只写得下原因，原文记进诊断。`report` 只收意外的错误。 */
    readonly recordFailure?: (message: string) => void;
}

/** 行上被点的部位：展开箭头只展开收起，其余部位是行本身（节点行的打开区）。 */
export type RowPart = "twisty" | "row";

export interface ExplorerController {
    readonly model: TreeModel;
    /** 建控制器时给的会话视图来源；没有时为 undefined。 */
    readonly sessions: ExplorerControllerOptions["sessions"];
    /** 不分视图的全部行。 */
    readonly rows: ComputedRef<ReadonlyArray<Row>>;
    /** 一个视图的行。 */
    rowsOf(view: ViewScope): ReadonlyArray<Row>;
    readonly selection: Readonly<ShallowRef<Selection>>;
    readonly selectionView: Readonly<ShallowRef<ViewScope>>;
    /** 这个视图里看得到的选择：不是它的时是空的。 */
    selectionIn(view: ViewScope): Selection;
    /** 地址所在的视图。 */
    viewOf(address: string): ExplorerViewKind;
    readonly showManifests: Readonly<ShallowRef<boolean>>;
    readonly notice: Readonly<ShallowRef<Notice | null>>;
    readonly editing: Readonly<ShallowRef<Editing | null>>;
    readonly dialog: Readonly<ShallowRef<Dialog | null>>;
    readonly report: Readonly<ShallowRef<OperationReport | null>>;
    readonly running: Readonly<ShallowRef<Running | null>>;
    readonly clipboard: Readonly<ShallowRef<Clipboard | null>>;
    readonly unknown: Readonly<ShallowRef<Unknown | null>>;
    readonly drag: Readonly<ShallowRef<DragState | null>>;
    /** 最近一次提交的结构变化预告（树据此放动画）；没有过为 null。 */
    readonly motion: Readonly<ShallowRef<MotionNote | null>>;
    /** 按 `selectionView` 的选择算。 */
    readonly available: ComputedRef<Availability>;
    /** 文件视图此刻能不能新建：它标题上的按钮不因为别的视图里选着只读的东西而不能点。 */
    readonly canCreateInFiles: ComputedRef<boolean>;
    /** 树要重新拿到焦点（编辑或确认结束）：视图看到它变化就把焦点放回树上。 */
    readonly focusRequest: Readonly<ShallowRef<number>>;
    focusRequestOf(view: ViewScope): number;
    /** 要滚进视野的行（跟随当前对话）：只滚动，不改选择与焦点；`seq` 每次加一。 */
    readonly scrollRequest: Readonly<ShallowRef<{readonly id: string; readonly seq: number} | null>>;
    click(id: string, modifiers: Modifiers, part: RowPart, view?: ViewScope): void;
    /**
     * 揭示一个地址（打开作品时编辑器恢复出的活动文件）：展开它的各级祖先，行出现后选中它、焦点给它，树随焦点滚到可见处；
     * 不移动页面焦点。行出现之前用户点了别的行，揭示作废。
     */
    reveal(address: string): void;
    /** 双击：以常驻方式打开。 */
    activate(id: string): void;
    /**
     * 以常驻方式打开选中项里能打开的（文件与有正文的节点），按树里的顺序；`side` 时第一项打开到活动组右侧的组，其余跟着
     * 打开在那一组（docs/specs/workbench/files-explorer.md 的 `open`、`open-to-side`）。
     */
    openSelection(side: boolean): ActionResult;
    /** 在对话里打开选中的会话（只选着一个会话行时）。 */
    openConversation(): ActionResult;
    /** 把选中资源的路径按树里的顺序每行一个写进系统剪贴板：服务端机器上的绝对路径，或相对所在根的路径；根行不算。 */
    copyPaths(relative: boolean): Promise<ActionResult>;
    contextSelect(id: string, view?: ViewScope): void;
    key(key: TreeKey, page: number, view?: ViewScope): KeyOutcome;
    /** 收起这个视图里除根以外的目录。 */
    collapseAll(view?: ViewScope): void;
    setShowManifests(show: boolean): void;
    dismissNotice(): void;
    dismissReport(): void;
    // 具名动作：命令的实现调用它们。需要界面输入的动作只打开输入或确认，提交另有方法。
    /** 不给 `view` 时在选择所在的视图里新建，那里建不了就落到文件视图。 */
    create(entry: "file" | "directory", view?: ViewScope): ActionResult;
    createView(requested?: ViewScope): ViewScope;
    rename(): Promise<ActionResult>;
    delete(): Promise<ActionResult>;
    createContent(): Promise<ActionResult>;
    convert(): Promise<ActionResult>;
    editDisplay(): ActionResult;
    include(): Promise<ActionResult>;
    drop(): Promise<ActionResult>;
    move(direction: "up" | "down"): Promise<ActionResult>;
    copy(): Promise<ActionResult>;
    cut(): Promise<ActionResult>;
    paste(): Promise<ActionResult>;
    clearCut(): ActionResult;
    /** 重新列出一行；会话行连同它代表的 `home/`。 */
    retry(id: string): void;
    /** 结果未知：重新列出只核对，不解除；放弃解除门禁并清掉这份意图与它的剪贴板。 */
    recheck(): void;
    abandon(): void;
    // 拖动：手势归视图，判定与提交归控制器。
    startDrag(id: string, view?: ViewScope): boolean;
    /** 这个落点此刻的动作，只读：手势放下时要在不改显示状态的情况下再判一次。 */
    previewDrop(over: DropOver | null): DropAction;
    hoverDrag(over: DropOver | null): void;
    dropDrag(over: DropOver | null): Promise<void>;
    cancelDrag(): void;
    // 内联输入与确认框。
    editName(name: string): void;
    commitEdit(): Promise<void>;
    cancelEdit(): void;
    confirmDelete(): Promise<void>;
    commitDisplay(title: string, icon: string): Promise<void>;
    /** 碰撞对话框的回答；`all` 为真时对其余同名项都这样（改名用各自的候选名）。 */
    resolveCollision(choice: CollisionChoice, all: boolean): void;
    /** 回答“复制有未保存修改的文档”的询问。 */
    answerDirtyCopy(choice: "save" | "disk" | "cancel"): void;
    closeDialog(): void;
    dispose(): void;
}

const NOT_AVAILABLE: Availability = {create: false, rename: false, delete: false, createContent: false, convert: false, display: false, include: false, drop: false, moveUp: false, moveDown: false, copy: false, cut: false, paste: false};

/** 两个落点动作相同：放下时重判的动作要与最后显示过的相同才提交。 */
function sameDrop(a: DropAction, b: DropAction): boolean {
    return dropKey(a) === dropKey(b);
}

/** 父子同时在里面时只留最外层。 */
function outermost(addresses: ReadonlyArray<string>): string[] {
    return addresses.filter((address) => !addresses.some((other) => other !== address && isWithin(address, other)));
}

export function createExplorerController(options: ExplorerControllerOptions): ExplorerController {
    const {files} = options;
    let disposed = false;
    const selection = shallowRef<Selection>(EMPTY_SELECTION);
    const selectionView = shallowRef<ViewScope>("all");
    const showManifests = shallowRef(options.showManifests ?? false);
    const notice = shallowRef<Notice | null>(null);
    const editing = shallowRef<Editing | null>(null);
    const dialog = shallowRef<Dialog | null>(null);
    const report = shallowRef<OperationReport | null>(null);
    const running = shallowRef<Running | null>(null);
    const clipboard = shallowRef<Clipboard | null>(null);
    const unknown = shallowRef<Unknown | null>(null);
    const drag = shallowRef<DragState | null>(null);
    const motion = shallowRef<MotionNote | null>(null);
    let motionSeq = 0;
    /** 提交之前发出预告：结果到达后的刷新才认得出来。 */
    const noteMotion = (part: Partial<Omit<MotionNote, "id">>): void => {
        motion.value = {id: ++motionSeq, moves: [], arrivals: [], departures: [], ...part};
    };
    /** 粘贴或拖动移入在预判同名（列出目标、问用户）：这期间不能再起一个批量。 */
    const preparing = shallowRef(false);
    let clipSeq = 0;
    /**
     * 交互意图的代次：开始改名、删除、新建、展示名、复制剪切、粘贴、拖动都推进它。改名、删除与复制剪切要先等身份
     * 令牌，回来时代次变了说明用户已经开始了别的意图，旧的不再发布（不顶掉新的输入框、确认框或剪贴板）。
     */
    let intentSeq = 0;
    const beginIntent = (): number => ++intentSeq;
    /** 碰撞对话框等着的回答。 */
    let answer: ((choice: CollisionChoice) => void) | null = null;
    const focusRequest = shallowRef(0);
    const focusCounts = shallowRef<Readonly<Partial<Record<ViewScope, number>>>>({});
    /** 新建或改名成功后的新地址：它的行出现时选中并聚焦它。 */
    let pendingFocus: string | null = null;
    /** 方案表到之前要揭示的地址。 */
    let pendingReveal: string | null = null;
    /** 最近一次揭示到哪个会话里（会话视图）。 */
    const revealing = shallowRef<string | null>(null);

    const model = createTreeModel({
        files,
        bound: options.bound,
        ...(options.expanded === undefined ? {} : {expanded: options.expanded}),
        ...(options.onExpandedChange === undefined ? {} : {onExpandedChange: options.onExpandedChange}),
        onPathsChanged: (changes) => {
            selection.value = followPaths(selection.value, changes);
        },
        report: options.report,
        ...(options.recordFailure === undefined ? {} : {recordFailure: options.recordFailure}),
    });
    /**
     * 祖先都展开、但有祖先还没有列出结果，或者手里的列表里没有通往它的那一项、正在重列：这个地址还看不到，不等于不在了。
     * 后一种在目录改名后出现：旧父目录与新目录同时重列，新目录先回来时父目录手里还是改名前的列表。
     */
    const pending = (id: string): boolean => {
        let unlisted = false;
        let child = id;
        for (let ancestor = parentAddress(id); ancestor !== null; ancestor = parentAddress(ancestor)) {
            if (!model.expanded.value.has(ancestor)) return false;
            const directory = ancestor;
            const wanted = child;
            const slot = model.slots.value.get(directory);
            if (slot?.listing == null || (slot.loading && !slot.listing.entries.some((entry) => childAddress(directory, entry.name) === wanted))) unlisted = true;
            // 直接看得见的挂载点上面没有要等的目录。
            if (model.isPinned(ancestor)) break;
            child = ancestor;
        }
        return unlisted;
    };
    const creating = computed(() => (editing.value?.mode === "create" ? editing.value.creating : null));
    /** 正在输入名字的那个会话从列表里没了（对话关了、换了范围或搜索词）：行画不出来，留着输入会让四个视图都不能改动。 */
    const dropOrphanedEdit = (): void => {
        const edit = editing.value;
        if (edit === null || conversations === undefined) return;
        const address = edit.mode === "create" ? edit.creating.parent : edit.address;
        if (viewOf(address) !== "sessions") return;
        const mount = pathOf(address).split("/", 1)[0];
        const listed = (sessions: readonly SessionItem[]): boolean => sessions.some((session) => session.id === mount || listed(session.children ?? []));
        if (!listed(conversations.list.items.value)) editing.value = null;
    };
    const cutMarks = computed((): ReadonlySet<string> => new Set(clipboard.value?.mode === "cut" ? clipboard.value.items.map((item) => item.address) : []));
    const current = computed((): CurrentConversation => options.current?.() ?? {session: null, profile: null});
    const project = (roots: ReadonlyArray<RootState>, hideUserEntries: boolean): Row[] => projectRows({roots, slots: model.slots.value, expanded: model.expanded.value, showManifests: showManifests.value, creating: creating.value, cut: cutMarks.value, current: current.value, hideUserEntries});
    const conversations = options.sessions;
    const sessionRoots = computed(() => model.roots.value.filter((root) => viewKindOfRoot(root) === "sessions"));
    const sessionRows = conversations === undefined ? null : computed(() => projectSessionRows({roots: sessionRoots.value, slots: model.slots.value, expanded: model.expanded.value, showManifests: showManifests.value, creating: creating.value, cut: cutMarks.value, current: current.value, sessions: conversations.scope() === "all" ? conversations.list.items.value : conversations.list.items.value.map((session) => ({...session, open: false})), showLog: conversations.showLog(), query: conversations.scope() === "all" ? conversations.list.query.value.trim() : ""}));
    const rows = computed(() => (sessionRows === null
        ? project(model.roots.value, false)
        : [...project(model.roots.value.filter((root) => viewKindOfRoot(root) !== "sessions"), false), ...sessionRows.value]));
    const viewRows = new Map(EXPLORER_VIEW_KINDS.map((kind) => [kind, kind === "sessions" && sessionRows !== null ? sessionRows : computed(() => project(model.roots.value.filter((root) => viewKindOfRoot(root) === kind), kind === "reference"))]));
    /** 会话视图里列着的会话：它们的目录不经虚拟根就看得见。临时目录只在会话行展开着时算：收起后不再订阅它。 */
    const pinned = computed(() => {
        if (conversations === undefined) return "";
        const sessions = sessionRoots.value.find((root) => root.focus !== null);
        if (sessions === undefined) return "";
        const mountsOf = (session: SessionItem): string[] => {
            const mount = childAddress(sessions.address, session.id);
            if (!model.expanded.value.has(mount)) return [mount];
            const nested = model.expanded.value.has(sessionGroupId(mount)) ? (session.children ?? []).flatMap(mountsOf) : [];
            return [...sessionRoots.value.map((root) => childAddress(root.address, session.id)), ...nested];
        };
        return conversations.list.items.value.flatMap(mountsOf).join("\n");
    });
    const stopPin = watch(pinned, (mounts) => {
        model.pin(mounts === "" ? [] : mounts.split("\n"));
        dropOrphanedEdit();
    }, {immediate: true});
    const mountOf = (session: string): string | null => {
        const sessions = sessionRoots.value.find((root) => root.focus !== null);
        return sessions === undefined ? null : childAddress(sessions.address, session);
    };
    /** 展开着的顶层会话要有子会话：各级后代随它一起取到。 */
    const stopChildren = conversations === undefined ? null : watch(() => conversations.list.items.value.map((session) => session.id).filter((id) => {
        const mount = mountOf(id);
        return mount !== null && model.expanded.value.has(mount);
    }).join("\n"), (ids) => conversations.list.expand(ids === "" ? [] : ids.split("\n")), {immediate: true});
    /** 展开一个子会话上面的各级会话与“子会话”分组，它的行才画得出来；顶层会话没有要展开的。 */
    const expandAncestors = (session: string): void => {
        for (const ancestor of conversations?.list.ancestors(session) ?? []) {
            const mount = mountOf(ancestor);
            if (mount === null) return;
            model.expand(mount);
            model.expand(sessionGroupId(mount));
        }
    };
    /**
     * 会话视图不画 `sessions://`、`temps://` 的根，展开着也收不起来：旧版本留下的展开记录里有它们时收掉，否则根一直订阅着，
     * 记录里展开过的会话即使不在列表里也跟着订阅。
     */
    const stopRootsClosed = conversations === undefined ? null : watch(() => sessionRoots.value.filter((root) => model.expanded.value.has(root.address)).map((root) => root.address).join("\n"), (open) => {
        if (open !== "") for (const address of open.split("\n")) model.collapse(address);
    }, {immediate: true});
    const rowsOf = (view: ViewScope): ReadonlyArray<Row> => (view === "all" ? rows.value : viewRows.get(view)!.value);
    const viewOf = (address: string): ExplorerViewKind => {
        const root = model.roots.value.find((candidate) => candidate.scheme === schemeOf(address));
        return root === undefined ? "files" : viewKindOfRoot(root);
    };
    const selectionIn = (view: ViewScope): Selection => (view === "all" || view === selectionView.value ? selection.value : EMPTY_SELECTION);
    /** 在这个视图里操作：别的视图的选择清掉。整棵树里什么都看得到，换过去时留着。 */
    const enter = (view: ViewScope): void => {
        if (view === selectionView.value) return;
        if (view !== "all") selection.value = EMPTY_SELECTION;
        selectionView.value = view;
    };
    // 可见行变了：选择与焦点里不可见的去掉，焦点回到最近的可见祖先或邻近的行。一批事件会依次作废缓存、改写展开集合与
    // 选择，中间的行不完整；放到微任务里，按这一轮同步改动之后的状态核对一次。
    /** 已经不在的行的上级：按它最后一次画出来时算（子会话在“子会话”分组下，地址看不出来），没画过的按地址。 */
    const parentIn = (previous: ReadonlyArray<Row>) => (id: string): string | null => previous.find((row) => row.id === id)?.parent ?? parentAddress(id);
    let pruned: {readonly view: ViewScope; readonly rows: ReadonlyArray<Row>} = {view: "all", rows: []};
    let scheduled = false;
    const stopPrune = watch([rows, () => rowsOf(selectionView.value)], () => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            if (disposed) return;
            const view = selectionView.value;
            const next = rowsOf(view);
            if (pendingFocus !== null && next.some((row) => row.id === pendingFocus)) {
                selection.value = {selected: [pendingFocus], focus: pendingFocus, anchor: pendingFocus};
                pendingFocus = null;
            }
            // 换过视图时没有可比的“之前的行”：邻近的行不能从别的视图里找。
            selection.value = prune(selection.value, next, pruned.view === view ? pruned.rows : next, parentIn(pruned.rows), pending);
            pruned = {view, rows: next};
            // 拖动的源或落点行不在了：取消，不写。
            const current = drag.value;
            if (current !== null && !current.sources.concat(current.over?.kind === "row" ? [current.over.id] : []).every((id) => rows.value.some((row) => row.id === id))) drag.value = null;
        });
    });

    let openSeq = 0;
    const open = async (address: string, mode: OpenMode, group?: string): Promise<void> => {
        const seq = ++openSeq;
        const result = await options.commands.execute(OPEN_COMMAND, {address, mode, ...(group === undefined ? {} : {group})});
        // 迟到的结果不覆盖之后的打开意图。
        if (seq !== openSeq || result.ok) return;
        notice.value = result.code === "unknown-command" ? {kind: "editor-missing", address} : {kind: "open-failed", address, reason: result.reason};
    };
    const find = (id: string): Row | undefined => rows.value.find((row) => row.id === id);
    /** 能往这个目录里新建、移入、粘贴（只读方案、挂载方案的虚拟根与有重点子目录的挂载点那一层不能）；目录不在行里时不能。 */
    const accepts = (directory: string): boolean => {
        // 带 `target` 的行（会话行）只代表那个目录，不代表它自己的地址：会话目录本身只放宿主的文件。
        const row = rows.value.find((candidate) => (candidate.kind === "entry" && candidate.target !== undefined ? candidate.target : candidate.id) === directory);
        return (row?.kind === "root" || row?.kind === "entry") && row.accepts;
    };
    const toggle = (row: Row): void => {
        if (!row.expandable) return;
        if (row.expanded) model.collapse(row.id);
        else model.expand(row.id);
    };

    // ---- 动作的对象 ----

    const live = (address: string): boolean => model.roots.value.find((root) => root.scheme === schemeOf(address))?.status.kind === "live";
    /** 选中的资源行（不含根），按可见顺序。 */
    const selectedEntries = computed((): EntryRow[] => {
        const chosen = new Set(selection.value.selected);
        return rows.value.filter((row): row is EntryRow => row.kind === "entry" && chosen.has(row.id));
    });
    const single = computed((): EntryRow | null => (selectedEntries.value.length === 1 && selection.value.selected.length === 1 ? selectedEntries.value[0] as EntryRow : null));
    /** 在一个视图里新建与粘贴的目标：选中的目录（含根）；选中文件的父目录；没有选择时焦点所在的根或视图的第一个可用根。多个选中项时不猜。 */
    const targetIn = (view: ViewScope): Creating | null => {
        const state = selectionIn(view);
        if (state.selected.length > 1) return null;
        const id = state.selected[0] ?? null;
        const row = id === null ? null : find(id);
        let parent: string | null;
        let before: string | null = null;
        if (row === null) parent = state.focus !== null ? rootAddress(schemeOf(state.focus)) : (model.roots.value.find((root) => root.status.kind === "live" && (view === "all" || viewKindOfRoot(root) === view))?.address ?? null);
        // 选中的行暂时不在（改名后等待重列）：不是“没有选择”，不能改投到当前根。
        else if (row === undefined) parent = null;
        else if (row.kind === "root") parent = row.status.kind === "live" ? row.address : null;
        else if (row.kind === "entry" && row.expandable) parent = row.target ?? row.address;
        else if (row.kind === "entry") {
            parent = parentAddress(row.address);
            // 内容文件夹里新项插到选中项之前。
            if (row.content) before = row.name;
        } else parent = null;
        if (parent === null || !live(parent) || !accepts(parent)) return null;
        return {parent, entry: "file", before};
    };
    const createTarget = computed((): Creating | null => targetIn(selectionView.value));
    const canCreateInFiles = computed(() => editing.value === null && dialog.value === null && targetIn("files") !== null);
    const createView = (requested?: ViewScope): ViewScope => requested ?? (selectionView.value === "all" || createTarget.value !== null ? selectionView.value : "files");
    /** 内容文件夹一层清单里的全部条目（含缺失的），按清单顺序；还没列出时为 `null`。 */
    const manifestOrder = (parent: string): ReadonlyArray<string> | null => {
        const listing = model.slots.value.get(parent)?.listing;
        return listing == null ? null : listing.entries.filter((entry) => entry.listed === true).map((entry) => entry.name);
    };
    /** 排序的对象：都在同一个内容文件夹的同一层、都列在清单里。 */
    const reorderOf = (direction: "up" | "down"): {readonly parent: string; readonly names: string[]} | null => {
        const chosen = selectedEntries.value;
        if (chosen.length === 0 || chosen.length !== selection.value.selected.length) return null;
        const parent = parentAddress(chosen[0]!.address) as string;
        if (!chosen.every((row) => row.content && row.listed === true && parentAddress(row.address) === parent)) return null;
        const order = manifestOrder(parent);
        if (order === null) return null;
        const names = shiftNames(order, new Set(chosen.map((row) => row.name)), direction);
        return names === null ? null : {parent, names};
    };

    /**
     * 复制、剪切与拖动的源：选中的都是资源行、都不是缺失条目、都在同一个搬运单位里（挂载方案是同一个挂载点）。复制只读，
     * 挂载点本身之外都能复制；剪切与拖动要能搬走（`movable`）。
     */
    const transferable = (entries: ReadonlyArray<EntryRow>, mode: "copy" | "cut"): boolean => {
        const unit = entries[0] === undefined ? null : transferUnitOf(entries[0].address);
        return entries.length > 0 && entries.every((row) => row.type !== "missing" && !row.mount && (mode === "copy" || row.movable) && live(row.address) && transferUnitOf(row.address) === unit);
    };
    /** 能不能起一个批量：没有在途或在准备的批量，也没有结果未知的批量。 */
    const idle = computed(() => running.value === null && !preparing.value && unknown.value === null);
    const pasteTarget = computed((): string | null => {
        const clip = clipboard.value;
        const target = createTarget.value?.parent ?? null;
        return clip === null || target === null || transferUnitOf(target) !== clip.unit ? null : target;
    });

    const available = computed((): Availability => {
        if (editing.value !== null || dialog.value !== null) return NOT_AVAILABLE;
        const one = single.value;
        const entries = selectedEntries.value;
        const writable = entries.length > 0 && entries.every((row) => live(row.address));
        const whole = entries.length === selection.value.selected.length;
        return {
            create: createTarget.value !== null,
            rename: one !== null && one.movable && live(one.address),
            delete: writable && idle.value && whole && entries.every((row) => row.movable),
            createContent: one !== null && one.node && !one.body && live(one.address),
            convert: one !== null && one.root === "local" && one.type === "directory" && !one.content && !one.binder && live(one.address),
            display: one !== null && one.content && one.listed === true && one.type !== "missing" && live(one.address),
            include: one !== null && one.content && one.listed === false && live(one.address),
            drop: one !== null && one.type === "missing" && live(one.address),
            moveUp: writable && reorderOf("up") !== null,
            moveDown: writable && reorderOf("down") !== null,
            copy: whole && unknown.value === null && transferable(entries, "copy"),
            cut: whole && unknown.value === null && transferable(entries, "cut"),
            paste: idle.value && pasteTarget.value !== null,
        };
    });
    /** 动作做不了的原因：结果未知优先，其次在途的批量。 */
    const blocked = (fallback: UnavailableReason): UnavailableReason => (unknown.value !== null ? "unknown-outcome" : running.value !== null || preparing.value ? "busy" : fallback);

    // ---- 结果 ----

    const failed = (action: ActionName, address: string, result: Extract<FilesResult<unknown>, {readonly ok: false}>): void => {
        notice.value = {kind: "failed", action, address, code: result.code, detail: result.detail};
    };
    const settle = (action: ActionName, address: string, result: FilesResult<OperationDone>): boolean => {
        if (!result.ok) {
            failed(action, address, result);
            return false;
        }
        if ((result.value.manifests ?? []).length > 0) notice.value = {kind: "manifest", action, address, issues: result.value.manifests ?? []};
        return true;
    };
    /** 冻结一组地址的身份；有一项拿不到令牌（不在了、读不出）时整组不做并给出原因。 */
    const freeze = async (action: ActionName, addresses: ReadonlyArray<string>): Promise<Frozen[] | null> => {
        const identified = await files.identify(addresses);
        if (!identified.ok) {
            failed(action, addresses[0] as string, identified);
            return null;
        }
        const frozen: Frozen[] = [];
        for (const [index, item] of identified.value.items.entries()) {
            const address = addresses[index] as string;
            if ("code" in item) {
                notice.value = {kind: "failed", action, address, code: item.code, detail: item.detail};
                return null;
            }
            frozen.push({address, token: item.token});
        }
        return frozen;
    };
    const refocus = (): void => {
        focusRequest.value += 1;
        const view = selectionView.value;
        focusCounts.value = {...focusCounts.value, [view]: (focusCounts.value[view] ?? 0) + 1};
    };
    const unavailable = (reason: UnavailableReason): ActionResult => ({ok: false, reason});
    const OK: ActionResult = {ok: true};

    /** 删除后焦点的去向：下一个不被删的同层项，没有则上一个，再没有则父目录。 */
    const focusAfterDelete = (deleted: ReadonlyArray<string>): string | null => {
        const visible = rows.value.filter((row) => row.kind === "root" || row.kind === "entry");
        const gone = (id: string): boolean => deleted.some((address) => isWithin(id, address));
        const focus = selection.value.focus ?? deleted[0] ?? null;
        if (focus === null) return null;
        const parent = parentAddress(focus);
        const siblings = visible.filter((row) => parentAddress(row.id) === parent);
        const at = siblings.findIndex((row) => row.id === focus);
        const next = siblings.slice(at + 1).find((row) => !gone(row.id)) ?? siblings.slice(0, Math.max(at, 0)).reverse().find((row) => !gone(row.id));
        if (next !== undefined) return next.id;
        // 父目录不成行（会话的 `home/`）时落到树上的上级行。
        return visible.some((row) => row.id === parent) ? parent : (visible.find((row) => row.id === focus)?.parent ?? parent);
    };

    const validName = (name: string): NameError | null => {
        if (name.trim() === "") return {code: "empty"};
        if (name.includes("/") || name.includes("\\") || name === "." || name === "..") return {code: "invalid"};
        return null;
    };
    const nameError = (result: Extract<FilesResult<unknown>, {readonly ok: false}>): NameError => {
        if (result.code === "conflict") return {code: "conflict"};
        // 输入框下面放不下“详情”：原文记诊断。
        options.recordFailure?.(`name rejected: ${result.code}: ${result.detail}`);
        return {code: "failed", failure: result.code};
    };

    /** 冻结一组资源行，带上排名字要用的名字与是否目录。 */
    const freezeItems = async (action: ActionName, chosen: ReadonlyArray<EntryRow>): Promise<ClipItem[] | null> => {
        const directories = new Set(chosen.flatMap((row) => (row.type === "directory" ? [row.address] : [])));
        const frozen = await freeze(action, outermost(chosen.map((row) => row.address)));
        return frozen?.map((item) => ({...item, name: nameOf(item.address), directory: directories.has(item.address)})) ?? null;
    };

    /**
     * 提交一次批量并结算。结果未知时进入门禁并保留这份意图；请求没有派发出去时给出提示；其余按下标与发起时的对象对齐
     * 成逐项结果，全部干净完成时不打扰。返回服务端的逐项结果，未知或失败时为 `null`。
     */
    type Planned = {readonly address: string; readonly target: string | null};
    type Declined = Planned & {readonly result: ReportResult};
    const runBatch = async (action: BatchAction, items: ReadonlyArray<Planned>, handle: BatchHandle, declined: ReadonlyArray<Declined>, clip: number | null): Promise<BatchResult | null> => {
        running.value = {action, count: items.length, address: (items[0] ?? declined[0])?.address ?? "", cancel: () => void handle.cancel()};
        const result = await handle.result;
        running.value = null;
        if (!result.ok) {
            if (result.code === "unknown-outcome") unknown.value = {action, items, clipboard: clip};
            else failed(action, (items[0] as Planned).address, result);
            return null;
        }
        const value = result.value;
        const all: Declined[] = [...items.map((item, index) => ({...item, result: value.items[index] as ItemResult})), ...declined];
        const clean = all.every((item) => item.result.status === "done" && (item.result.manifests ?? []).length === 0) && value.manifests.length === 0 && value.truncated !== true;
        report.value = clean ? null : {action, items: all, manifests: value.manifests, truncated: value.truncated === true};
        return value;
    };

    /** “复制有未保存修改的文档”在等的回答。 */
    let dirtyCopy: ((choice: "save" | "disk" | "cancel") => void) | null = null;
    /** 结果未知的移动还占着的文档租约：资源管理器放弃或核对之后才结束。 */
    let pendingLease: DocumentLease | null = null;
    /** 冻结的源经编辑器的身份链换成本窗口保存后的令牌（保存会换掉目录项）；外部替换不在链上，仍是源已换。 */
    const translated = (address: string, token: string): string => options.documents?.translate(address, token) ?? token;

    /**
     * 复制的源里有未保存修改的打开文档时，在提交之前问：先保存再复制、复制磁盘版本或取消（默认取消）。先保存失败时不
     * 复制。返回 false 表示不复制。
     */
    const settleCopy = async (sources: ReadonlyArray<string>): Promise<boolean> => {
        const documents = options.documents;
        if (documents === undefined) return true;
        const affected = documents.affected(sources);
        const unsaved = affected.map((document) => document.address);
        if (unsaved.length === 0) return true;
        const saveable = !affected.some((document) => document.state === "unrepresentable");
        const choice = await new Promise<"save" | "disk" | "cancel">((resolve) => {
            dirtyCopy?.("cancel");
            dialog.value = {kind: "dirty-copy", documents: unsaved, saveable};
            dirtyCopy = resolve;
        });
        refocus();
        if (choice === "cancel" || disposed) return false;
        if (choice === "disk") return true;
        const saved = await documents.save(sources);
        const bad = saved.find((result) => !result.ok);
        if (bad !== undefined) {
            notice.value = {kind: "failed", action: "copy", address: bad.address, code: bad.code ?? "", ...(bad.reason === undefined ? {} : {reason: bad.reason}), detail: bad.detail ?? ""};
            return false;
        }
        return true;
    };

    /** 碰撞对话框在等的回答，以及改名不能用的名字。 */
    let collision: {readonly taken: ReadonlySet<string>; readonly resolve: (choice: CollisionChoice, all: boolean) => void} | null = null;

    /**
     * 把冻结的源复制或移动到目标目录（粘贴与拖动移入同一流程）：同目标的移动无操作；用目标此刻的列出结果预判同名，逐个
     * 问改名、跳过或取消剩余；提交仍由服务端排他重验。剪切粘贴按项从剪贴板移除成功的源，剪贴板在此期间换了时不动新的。
     *
     * `before`（只给移动）：放到内容树里这一层的指定位置（`null` 为末尾）。这时已在目标里的源也进这一批（目标是它自己，
     * 服务端只挪清单），整批按源的先后插到同一个位置，连成一串（docs/specs/workspace/files.md 的“移动到指定位置”）。
     */
    const transfer = async (action: "copy" | "move", sources: ReadonlyArray<ClipItem>, target: string, clip: Clipboard | null, before?: string | null): Promise<void> => {
        const placing = action === "move" && before !== undefined;
        const moving = action === "move" ? sources.filter((item) => parentAddress(item.address) !== target) : sources;
        const staying = placing ? sources.filter((item) => parentAddress(item.address) === target) : [];
        if (moving.length === 0 && staying.length === 0) return;
        preparing.value = true;
        let asked = false;
        let lease: DocumentLease | null = null;
        try {
            if (action === "copy" && !(await settleCopy(moving.map((item) => item.address)))) return;
            if (disposed || !live(target)) return;
            const listed = await files.list(target);
            if (disposed) return;
            if (!listed.ok) {
                failed(action, target, listed);
                return;
            }
            const existing = new Set(listed.value.entries.filter((entry) => entry.kind !== "missing").map((entry) => entry.name));
            let remembered: "rename" | "skip" | null = null;
            const plan = await planNames(moving, existing, (source, taken) => {
                const candidate = candidateName(source.name, source.directory, taken);
                if (remembered === "skip") return Promise.resolve({kind: "skip"});
                if (remembered === "rename") return Promise.resolve({kind: "rename", name: candidate});
                asked = true;
                return new Promise<CollisionChoice>((resolve) => {
                    dialog.value = {kind: "collision", action, source: source.address, target: childAddress(target, source.name), candidate, error: null, busy: false};
                    collision = {
                        taken,
                        resolve: (choice, all) => {
                            if (all && choice.kind !== "cancel") remembered = choice.kind;
                            resolve(choice);
                        },
                    };
                });
            });
            if (asked) refocus();
            // 等回答期间项目可能结束、控制器可能停止：旧意图不再写。
            if (disposed || !live(target)) return;
            const declined: Declined[] = [
                ...plan.skipped.map((source) => ({address: source.address, target: childAddress(target, source.name), result: {status: "declined", reason: "skip"} as const})),
                ...plan.cancelled.map((source) => ({address: source.address, target: childAddress(target, source.name), result: {status: "declined", reason: "cancel"} as const})),
            ];
            if (plan.items.length === 0 && staying.length === 0) {
                report.value = declined.length === 0 ? null : {action, items: declined, manifests: [], truncated: false};
                return;
            }
            // 按源的先后排：放到指定位置时，这一串在目标里的顺序就是这个顺序。
            const named = new Map(plan.items.map((item) => [item.source.address, item.name]));
            const ordered = sources.flatMap((source) => {
                if (staying.includes(source)) return [{source, name: nameOf(source.address)}];
                const name = named.get(source.address);
                return name === undefined ? [] : [{source, name}];
            });
            const items = ordered.map((item) => ({address: item.source.address, target: childAddress(target, item.name)}));
            // 移动之前取租约：编辑器结算视图输入、等在途保存，再挡住这些文档的新保存，直到移动有结果（输出 24）。
            if (action === "move" && options.documents !== undefined) {
                const begun = await options.documents.begin(items.map((item) => item.address));
                if (!begun.ok) {
                    unsettled(action, begun.documents.map((document) => document.address));
                    return;
                }
                lease = begun.lease;
                if (disposed || !live(target)) return;
            }
            const batch = ordered.map((item) => ({source: item.source.address, target: childAddress(target, item.name), expected: translated(item.source.address, item.source.token), ...(placing ? {before: before ?? null} : {})}));
            noteMotion(action === "move" ? {moves: items.map((item) => ({from: item.address, to: item.target}))} : {arrivals: items.map((item) => item.target)});
            const value = await runBatch(action, items, action === "copy" ? files.copy(batch) : files.move(batch), declined, clip?.id ?? null);
            if (lease !== null) {
                if (value === null && unknown.value !== null) {
                    // 结果未知：租约保持到放弃或核对，期间这些文档不保存，免得写到可能已经移走的旧路径。
                    pendingLease?.end({kind: "done"});
                    pendingLease = lease;
                } else {
                    lease.end({kind: "done", moved: value === null ? [] : items.filter((_, index) => value.items[index]?.status === "done").map((item) => ({from: item.address, to: item.target}))});
                }
                lease = null;
            }
            if (value === null || clip?.mode !== "cut") return;
            const moved = new Set(ordered.filter((_, index) => value.items[index]?.status === "done").map((item) => item.source));
            const now = clipboard.value;
            if (now?.id !== clip.id) return;
            const rest = now.items.filter((item) => !moved.has(item));
            clipboard.value = rest.length === 0 ? null : {...now, items: rest};
        } finally {
            // 提交之前就退出（取消、根结束、停止）时还给编辑器。
            lease?.end({kind: "done"});
            preparing.value = false;
        }
    };

    /** 有未裁决输入或磁盘冲突的文档挡住了文件操作：说明，先在编辑器里处理。 */
    const unsettled = (action: ActionName, documents: ReadonlyArray<string>): void => {
        notice.value = {kind: "failed", action, address: documents[0] as string, code: "document-unsettled", detail: documents.join("、")};
    };

    const collect = async (mode: "copy" | "cut"): Promise<ActionResult> => {
        if (!available.value[mode]) return unavailable(unknown.value !== null ? "unknown-outcome" : "no-selection");
        const intent = beginIntent();
        const items = await freezeItems(mode, selectedEntries.value);
        // 取令牌期间根结束了、或用户已经开始了新的意图：旧的引用不装进剪贴板。
        if (items === null || disposed || intent !== intentSeq || !live((items[0] as ClipItem).address)) return OK;
        clipboard.value = {id: ++clipSeq, mode, unit: transferUnitOf((items[0] as ClipItem).address), items};
        return OK;
    };

    /** 拖动的源冻结出的令牌：拿起时开始取，放下时等它。 */
    let dragItems: Promise<ClipItem[] | null> | null = null;
    /**
     * 这次拖动能不能移动：源都能剪切（不是挂载点、能移动、在同一个传输单位）时才取令牌、才有树里的落点；不能移动的源照样拖得起来，
     * 只能落到编辑区打开或落到对话的输入框作为引用（docs/specs/workbench/files-explorer.md 的“拖动”）。
     */
    let dragMoves = false;
    /** 不能移动的拖动没有令牌可等：放下时也不会去等它。 */
    const NOT_FROZEN: Promise<ClipItem[] | null> = Promise.resolve(null);
    /**
     * 放下了、正在等令牌的那次放下：取消入口（`cancelDrag`、切换显示、根结束、停止）把它清掉，令牌到齐时不是它就不写。
     * 拖动状态在放下时已经清空，没有这个标记，等待中的放下就脱离了全部取消入口。
     */
    let dropping: {readonly sources: ReadonlyArray<string>} | null = null;
    const cancelDrag = (): void => {
        drag.value = null;
        dragItems = null;
        dropping = null;
    };
    const NO_DROP: DropAction = {kind: "none"};
    const dropAction = (sources: ReadonlyArray<string>, over: DropOver | null): DropAction => {
        if (over === null) return NO_DROP;
        if (!dragMoves && (over.kind === "blank" || over.kind === "row")) return NO_DROP;
        if (over.kind === "blank") return resolveBlankDrop(sources, find);
        if (over.kind === "editor") return resolveEditorDrop(sources, over, find);
        if (over.kind === "reference") return {kind: "reference", label: over.label, addresses: sources};
        return resolveDrop(sources, rows.value, over, manifestOrder);
    };

    /**
     * 根结束（项目代次结束、订阅终止）：属于它的未提交意图全部作废——剪贴板、内联输入、确认框与碰撞对话框、拖动与
     * 等待令牌的放下。之后到达的回调另有提交前的 `live` 核对兜底。
     */
    const stopRoots = watch((): ReadonlyArray<RootState> => model.roots.value, (roots: ReadonlyArray<RootState>) => {
        // 撤回的挂载方案连根一起不在了，同样算结束。
        const alive = new Set(roots.filter((root) => root.status.kind === "live").map((root) => root.scheme));
        const gone = (address: string): boolean => !alive.has(schemeOf(address));
        if (clipboard.value !== null && gone(clipboard.value.unit)) clipboard.value = null;
        const edit = editing.value;
        if (edit !== null && gone(edit.mode === "create" ? edit.creating.parent : edit.address)) editing.value = null;
        const open = dialog.value;
        if (open !== null && gone(open.kind === "delete" ? (open.items[0] as Frozen).address : open.kind === "display" ? open.address : open.kind === "dirty-copy" ? (open.documents[0] as string) : open.source)) {
            const waiting = collision;
            const asking = dirtyCopy;
            collision = null;
            dirtyCopy = null;
            dialog.value = null;
            waiting?.resolve({kind: "cancel"}, false);
            asking?.("cancel");
        }
        if ((drag.value?.sources ?? dropping?.sources ?? []).some(gone)) cancelDrag();
    });

    // ---- 跟随当前对话 ----

    /**
     * 当前对话换了会话、设置开着时（docs/specs/workbench/files-explorer.md 的当前会话）：展开按会话起名、带重点子目录的根（会话），
     * 根列出来、里面有这个会话时再展开这个会话（连带 `home/`），行出现后只把它滚进视野（滚到 `home/`，会话行在它上面）。不收起
     * 别的目录、不改选择与焦点；拖动、内联输入与对话框开着时不动，等它们结束再做最近的那一次，做之前再核对设置与当前会话。
     * 会话不在根的列出里（归档、后台的会话）时只展开根，不留挂着的目标。
     */
    const scrollRequest = shallowRef<{readonly id: string; readonly seq: number} | null>(null);
    let scrollSeq = 0;
    /** 要跟随的会话：等空闲、等方案表。 */
    let followPending: string | null = null;
    /** 已展开根、等根列出的目标。 */
    let mountPending: {readonly root: string; readonly session: string; readonly focus: string} | null = null;
    let scrollPending: string | null = null;
    const busy = computed(() => drag.value !== null || editing.value !== null || dialog.value !== null);
    const following = (session: string): boolean => options.follow?.() === true && current.value.session === session;
    const follow = (): void => {
        const session = followPending;
        if (session === null || busy.value || disposed) return;
        if (!following(session)) {
            followPending = null;
            return;
        }
        if (conversations !== undefined) {
            followRow(session);
            return;
        }
        const root = model.roots.value.find((candidate) => candidate.kind === "mounted" && candidate.mounts === "session" && candidate.focus !== null && candidate.status.kind === "live");
        // 方案表还没到：留着，根出现时再做。
        if (root === undefined || root.focus === null) return;
        followPending = null;
        scrollPending = null;
        mountPending = {root: root.address, session, focus: root.focus};
        model.expand(root.address);
        advance();
    };
    /**
     * 会话视图里跟随：“开着的”里当前对话在清单里就排在最前，行出现后展开它并滚过去；“全部”里只在它已经加载到时滚过去，不多取、不展开。
     * 找不到行就放下，不留挂着的目标：“开着的”的行与当前对话同一刻来自同一个来源，当前对话不在清单里就是被来源去掉了（有归属的会话树，
     * agent/conversation.md 输出 72），不会稍后才出现；“全部”按页加载，同样不等行出现。两个例外：会话方案的根还没到时行画不出来，
     * 留着等根出现再做（`watch(rows)` 会再来）；来源说当前对话归属还没判出来（`pending`）时，行是它判完才会出现的，同样留着，
     * 判完那一刻（`pending` 变回假）再做一次：有行就跟随，判出有归属就没有行，当场放下，不等行表变化。
     *
     * 子会话先展开它上面的各级；它的会话树还没取到时按自己列着（“全部”里没有行），取到后位置变了再做一次（`stopFollowWatches`）。
     */
    const followRow = (session: string): void => {
        const top = conversations!.list.ancestors(session)[0];
        if (top !== undefined && conversations!.list.items.value.some((candidate) => candidate.id === top)) expandAncestors(session);
        const row = sessionRows!.value.find((candidate) => candidate.kind === "entry" && candidate.session !== undefined && candidate.name === session);
        if (row === undefined) {
            if (conversations!.list.pending(session)) return;
            if (conversations!.scope() === "all" || sessionRoots.value.some((root) => root.focus !== null)) followPending = null;
            return;
        }
        followPending = null;
        if (conversations!.scope() === "open") model.expand(row.id);
        scrollRequest.value = {id: row.id, seq: ++scrollSeq};
    };
    /** 根列出来了：会话在里面就展开它，不在就放下。 */
    const advance = (): void => {
        const target = mountPending;
        if (target === null || busy.value) return;
        if (!following(target.session)) {
            mountPending = null;
            return;
        }
        const listing = model.slots.value.get(target.root)?.listing;
        if (listing == null) return;
        mountPending = null;
        if (!listing.entries.some((entry) => entry.name === target.session)) return;
        const mount = childAddress(target.root, target.session);
        model.expand(mount);
        scrollPending = childAddress(mount, target.focus);
        scroll();
    };
    const scroll = (): void => {
        const target = scrollPending;
        if (target === null || busy.value) return;
        const mount = parentAddress(target) as string;
        let id: string | null = null;
        if (find(target) !== undefined) id = target;
        // 会话的目录列出来了却没有 `home/`（还没写过文件）：滚到会话行。
        else if (model.slots.value.get(mount)?.listing != null && find(mount) !== undefined) id = mount;
        if (id === null) return;
        scrollPending = null;
        scrollRequest.value = {id, seq: ++scrollSeq};
    };
    const stopFollowWatches = [
        watch(() => current.value.session, (session) => {
            if (session === null || options.follow?.() !== true) return;
            followPending = session;
            follow();
        }, {immediate: true}),
        // 方案表晚到：根出现后再做一次挂着的跟随与揭示。
        watch(() => model.roots.value, () => {
            follow();
            const address = pendingReveal;
            if (address !== null && model.roots.value.some((root) => root.scheme === schemeOf(address))) {
                pendingReveal = null;
                controller.reveal(address);
            }
        }),
        // 当前对话排在“开着的”最前：换了时行换位置，放移动动画。
        watch(() => current.value.session, (session) => {
            if (session === null || conversations?.scope() !== "open") return;
            const mount = mountOf(conversations.list.ancestors(session)[0] ?? session);
            if (mount !== null) noteMotion({moves: [{from: mount, to: mount}]});
        }),
        // 当前对话的会话树取到了、或它换了位置：跟到新位置。
        watch(() => {
            const session = current.value.session;
            const path = session === null ? [] : conversations?.list.ancestors(session) ?? [];
            return path.length === 0 ? "" : [...path, session].join("\n");
        }, (path) => {
            if (path === "" || options.follow?.() !== true) return;
            followPending = current.value.session;
            follow();
        }),
        // 揭示的子会话的树晚到：还等着选中那一行时展开它上面的各级。
        watch(() => (revealing.value === null ? "" : [...conversations!.list.ancestors(revealing.value), revealing.value].join("\n")), () => {
            if (revealing.value !== null && pendingFocus !== null) expandAncestors(revealing.value);
        }),
        watch(busy, (now) => {
            if (now) return;
            follow();
            advance();
            scroll();
        }),
        // 当前对话的归属判完：判成有归属时行不会出现、行表也不变，`watch(rows)` 不会再来，要在这一刻放下，免得挂着的目标之后被别的行表变化带去跟随。
        watch(() => {
            const session = current.value.session;
            return session !== null && conversations?.list.pending(session) === true;
        }, () => follow()),
        watch(rows, () => {
            if (conversations !== undefined) follow();
            advance();
            scroll();
        }),
    ];
    const stopFollow = (): void => {
        for (const stop of stopFollowWatches) stop();
    };

    const controller: ExplorerController = {
        model,
        sessions: conversations,
        rows,
        rowsOf,
        selection,
        selectionView,
        selectionIn,
        viewOf,
        canCreateInFiles,
        createView,
        focusRequestOf: (view) => (view === "all" ? focusRequest.value : (focusCounts.value[view] ?? 0)),
        showManifests,
        notice,
        editing,
        dialog,
        report,
        running,
        clipboard,
        unknown,
        drag,
        motion,
        available,
        focusRequest,
        reveal: (requested) => {
            if (disposed) return;
            // 方案表还没到时不知道它在哪个视图：等到了再做。
            if (!model.roots.value.some((root) => root.scheme === schemeOf(requested))) {
                pendingReveal = requested;
                return;
            }
            const address = userCounterpart(requested, schemeOf(requested), viewOf(requested));
            const view = viewOf(address);
            enter(view);
            if (view === "sessions" && conversations !== undefined) {
                // 会话视图里揭示：这个会话不在列表里也临时列出它；临时文件挂在会话行下面，会话行也要展开。
                const session = pathOf(address).split("/", 1)[0] ?? "";
                const sessions = sessionRoots.value.find((root) => root.focus !== null);
                if (session !== "" && sessions !== undefined) {
                    conversations.list.reveal(session);
                    revealing.value = session;
                    expandAncestors(session);
                    model.expand(childAddress(sessions.address, session));
                }
            }
            for (let ancestor = parentAddress(address); ancestor !== null && !(view === "sessions" && conversations !== undefined && depthOf(ancestor) === 0); ancestor = parentAddress(ancestor)) model.expand(ancestor);
            if (rows.value.some((row) => row.id === address)) {
                selection.value = {selected: [address], focus: address, anchor: address};
                pendingFocus = null;
            } else {
                pendingFocus = address;
            }
        },
        click: (id, modifiers, part, view = "all") => {
            const row = rowsOf(view).find((candidate) => candidate.id === id);
            if (row === undefined || row.kind === "edit" || row.kind === "empty") return;
            if (part === "twisty") {
                toggle(row);
                return;
            }
            // 用户自己选了：之前新建、改名留下的“出现时选中它”不再生效。
            pendingFocus = null;
            enter(view);
            if (row.kind === "session-group") {
                // 分组不能选中：带修饰键点它不动已有的选择，单独点它只收展。
                if (modifiers.toggle || modifiers.range) return;
                selection.value = {selected: [], focus: id, anchor: null};
                toggle(row);
                return;
            }
            selection.value = click(selection.value, rowsOf(view), id, modifiers);
            // 修饰选择不打开、不展开。
            if (modifiers.toggle || modifiers.range) return;
            if (row.kind === "root") toggle(row);
            else if (row.opens !== null) void open(row.opens, "preview");
            else if (!row.node) toggle(row);
        },
        activate: (id) => {
            const row = find(id);
            if (row?.kind !== "entry") return;
            if (row.session !== undefined) conversations?.focus(row.name);
            else if (row.opens !== null) void open(row.opens, "permanent");
        },
        openConversation: () => {
            const chosen = selectedEntries.value;
            const row = chosen.length === 1 && selection.value.selected.length === 1 ? chosen[0] : undefined;
            if (row?.session === undefined) return {ok: false, reason: chosen.length === 0 ? "no-selection" : "not-applicable"};
            conversations?.focus(row.name);
            return {ok: true};
        },
        openSelection: (side) => {
            const chosen = new Set(selection.value.selected);
            const targets = rows.value.flatMap((row) => (row.kind === "entry" && chosen.has(row.id) && row.opens !== null ? [row.opens] : []));
            if (targets.length === 0) return {ok: false, reason: chosen.size === 0 ? "no-selection" : "not-applicable"};
            // 依次发出：编辑器按命令到达的顺序处理，第一项建出侧边的组并成为活动组，后面的不带 group 就落在它里面。
            targets.forEach((address, index) => {
                void open(address, "permanent", side && index === 0 ? "side" : undefined);
            });
            return {ok: true};
        },
        copyPaths: async (relative) => {
            const chosen = new Set(selection.value.selected);
            // 缺失条目（清单里有、磁盘上没有）没有路径，跳过。
            const addresses = rows.value.flatMap((row) => (row.kind === "entry" && chosen.has(row.id) && row.type !== "missing" ? [row.address] : []));
            if (addresses.length === 0) return {ok: false, reason: chosen.size === 0 ? "no-selection" : "not-applicable"};
            if (options.clipboard === undefined) return {ok: false, reason: "copy-failed"};
            const lines: string[] = [];
            for (const address of addresses) {
                if (relative) {
                    lines.push(pathOf(address));
                    continue;
                }
                const real = await options.files.realPath(address);
                if (!real.ok) {
                    options.report(new Error(`复制路径：${address} 取不到绝对路径（${real.code}：${real.detail}）`));
                    return {ok: false, reason: "copy-failed"};
                }
                lines.push(real.value);
            }
            try {
                await options.clipboard.writeText(lines.join("\n"));
            } catch (error) {
                options.report(error);
                return {ok: false, reason: "copy-failed"};
            }
            return {ok: true};
        },
        contextSelect: (id, view = "all") => {
            pendingFocus = null;
            enter(view);
            selection.value = contextSelect(selection.value, id);
        },
        collapseAll: (view = "all") => {
            model.collapseAll(view === "all" ? undefined : (address) => viewOf(address) === view);
        },
        key: (key, page, view = "all") => {
            const effect = treeKey(rowsOf(view), selectionIn(view), key, page);
            switch (effect.kind) {
                case "none":
                    return "none";
                case "select":
                    pendingFocus = null;
                    enter(view);
                    selection.value = effect.selection;
                    return "handled";
                case "expand":
                    model.expand(effect.id);
                    return "handled";
                case "collapse":
                    model.collapse(effect.id);
                    return "handled";
                case "open":
                    void open(effect.address, "permanent");
                    return "handled";
                case "menu":
                    // “子会话”分组没有菜单。
                    return find(effect.id)?.kind === "session-group" ? "handled" : {menu: effect.id};
                case "command":
                    // 命令作用于选择：别的视图里的选择不能被这个视图里的按键删掉。
                    enter(view);
                    void options.commands.execute(effect.id);
                    return "handled";
            }
        },
        setShowManifests: (show) => {
            showManifests.value = show;
            // 投影变了，拖动看到的落点不再成立。
            cancelDrag();
        },
        dismissNotice: () => {
            notice.value = null;
        },
        dismissReport: () => {
            report.value = null;
        },

        create: (entry, requested) => {
            const view = createView(requested);
            const target = targetIn(view);
            if (editing.value !== null || dialog.value !== null || target === null) return unavailable("no-target");
            beginIntent();
            // 分视图时还没在哪个视图里选过：进目标所在的那个，焦点与新项的选中才落得到它上面。
            enter(view === "all" && conversations !== undefined ? viewOf(target.parent) : view);
            // 目标上面的各级也展开：会话行代表它的 `home/`，收着时输入行出不来。
            for (let ancestor = parentAddress(target.parent); ancestor !== null && depthOf(ancestor) > 0; ancestor = parentAddress(ancestor)) model.expand(ancestor);
            model.expand(target.parent);
            editing.value = {mode: "create", creating: {...target, entry}, name: "", error: null, busy: false};
            return OK;
        },
        rename: async () => {
            const row = single.value;
            if (!available.value.rename || row === null) return unavailable("no-selection");
            const intent = beginIntent();
            const frozen = await freeze("rename", [row.address]);
            if (frozen === null || intent !== intentSeq || !live(row.address)) return OK;
            editing.value = {mode: "rename", address: row.address, token: (frozen[0] as Frozen).token, name: row.name, error: null, busy: false};
            return OK;
        },
        delete: async () => {
            if (!available.value.delete) return unavailable(blocked("no-selection"));
            const intent = beginIntent();
            const frozen = await freeze("delete", outermost(selectedEntries.value.map((row) => row.address)));
            if (frozen === null || intent !== intentSeq || !frozen.every((item) => live(item.address))) return OK;
            dialog.value = {kind: "delete", items: frozen, busy: false, unsaved: options.documents?.affected(frozen.map((item) => item.address)).map((document) => document.address) ?? []};
            return OK;
        },
        createContent: async () => {
            const row = single.value;
            if (!available.value.createContent || row === null) return unavailable("not-applicable");
            settle("create-content", row.address, await files.createContent(row.address));
            return OK;
        },
        convert: async () => {
            const row = single.value;
            if (!available.value.convert || row === null) return unavailable("not-applicable");
            const frozen = await freeze("convert", [row.address]);
            if (frozen === null || !live(row.address)) return OK;
            const to = row.folder === "content" ? "plain" : "content";
            const result = await files.convert(row.address, to, {expected: (frozen[0] as Frozen).token});
            if (settle("convert", row.address, result)) {
                const name = to === "content" ? `${row.name}.content` : row.name.replace(/\.content$/u, "");
                pendingFocus = childAddress(parentAddress(row.address) as string, name);
            }
            return OK;
        },
        editDisplay: () => {
            const row = single.value;
            if (!available.value.display || row === null) return unavailable("not-applicable");
            beginIntent();
            dialog.value = {kind: "display", address: row.address, name: row.name, title: row.subtitle === null ? "" : row.label, icon: row.icon ?? "", busy: false};
            return OK;
        },
        include: async () => {
            const row = single.value;
            if (!available.value.include || row === null) return unavailable("not-applicable");
            settle("include", row.address, await files.include(row.address));
            return OK;
        },
        drop: async () => {
            const row = single.value;
            if (!available.value.drop || row === null) return unavailable("not-applicable");
            settle("drop", row.address, await files.drop(row.address));
            return OK;
        },
        move: async (direction) => {
            const plan = available.value[direction === "up" ? "moveUp" : "moveDown"] ? reorderOf(direction) : null;
            if (plan === null) return unavailable("not-applicable");
            noteMotion({moves: selectedEntries.value.map((row) => ({from: row.address, to: row.address}))});
            settle("reorder", plan.parent, await files.reorder(plan.parent, plan.names));
            return OK;
        },
        copy: () => collect("copy"),
        cut: () => collect("cut"),
        paste: async () => {
            const current = clipboard.value;
            const target = pasteTarget.value;
            if (!available.value.paste || current === null || target === null) {
                if (current === null) return unavailable(unknown.value !== null ? "unknown-outcome" : "empty-clipboard");
                const directory = createTarget.value?.parent ?? null;
                return unavailable(blocked(directory !== null && transferUnitOf(directory) !== current.unit ? "cross-root" : "no-target"));
            }
            beginIntent();
            await transfer(current.mode === "copy" ? "copy" : "move", current.items, target, current);
            return OK;
        },
        clearCut: () => {
            if (clipboard.value?.mode !== "cut") return unavailable("not-applicable");
            clipboard.value = null;
            return OK;
        },
        retry: (id) => {
            model.retry(id);
            const row = find(id);
            if (row?.kind === "entry" && row.target !== undefined) model.retry(row.target);
        },
        recheck: () => {
            model.refresh();
        },
        abandon: () => {
            const current = unknown.value;
            if (current === null) return;
            pendingLease?.end({kind: "done"});
            pendingLease = null;
            if (current.clipboard !== null && clipboard.value?.id === current.clipboard) clipboard.value = null;
            unknown.value = null;
        },
        startDrag: (id, view = "all") => {
            const row = rowsOf(view).find((candidate) => candidate.id === id);
            if (drag.value !== null || editing.value !== null || dialog.value !== null || !idle.value || row?.kind !== "entry") return false;
            // 拖已选的行拖整个选择；拖未选的行只拖它。
            const chosen = selectionIn(view).selected.includes(id) ? selectedEntries.value : [row];
            if (chosen === selectedEntries.value && chosen.length !== selection.value.selected.length) return false;
            // 缺失条目磁盘上没有，打开、引用都没有意义。
            if (chosen.some((entry) => entry.type === "missing" || !live(entry.address))) return false;
            beginIntent();
            const sources = outermost(chosen.map((entry) => entry.address));
            dragMoves = transferable(chosen, "cut");
            const items = dragMoves ? freezeItems("move", chosen) : NOT_FROZEN;
            dragItems = items;
            drag.value = {sources, over: null, action: NO_DROP};
            // 令牌取不齐：取消这场拖动（提示由 `freeze` 给出）。
            if (dragMoves) {
                void items.then((frozen) => {
                    if (frozen === null && dragItems === items) {
                        drag.value = null;
                        dragItems = null;
                    }
                });
            }
            return true;
        },
        previewDrop: (over) => {
            const current = drag.value;
            return current === null ? NO_DROP : dropAction(current.sources, over);
        },
        hoverDrag: (over) => {
            const current = drag.value;
            if (current === null) return;
            drag.value = {...current, over, action: dropAction(current.sources, over)};
        },
        dropDrag: async (over) => {
            const current = drag.value;
            const items = dragItems;
            cancelDrag();
            if (current === null || items === null) return;
            const action = dropAction(current.sources, over);
            if (action.kind === "none" || !sameDrop(action, current.action)) return;
            // 打开与引用都不是文件操作：不等拿起时冻结的令牌（docs/specs/workbench/files-explorer.md 的“拖动”）。
            if (action.kind === "open") {
                if (over?.kind === "editor") over.host.commit(action.drop, action.addresses);
                return;
            }
            if (action.kind === "reference") {
                if (over?.kind === "reference") over.host.commit(action.addresses);
                return;
            }
            const token = {sources: current.sources};
            dropping = token;
            const frozen = await items;
            // 等令牌期间被取消，或树变得让同一个落点不再是同一个动作：不写。
            if (dropping !== token || frozen === null || disposed || !idle.value || !sameDrop(dropAction(current.sources, over), action)) return;
            dropping = null;
            if (action.kind === "move") await transfer("move", frozen, action.target, null);
            else if (action.kind === "place") await transfer("move", frozen, action.target, null, action.before);
            else if (action.kind === "reorder") {
                noteMotion({moves: current.sources.map((source) => ({from: source, to: source}))});
                settle("reorder", action.parent, await files.reorder(action.parent, action.names));
            }
        },
        cancelDrag,

        editName: (name) => {
            const current = editing.value;
            if (current === null || current.busy) return;
            editing.value = {...current, name, error: null};
        },
        commitEdit: async () => {
            const current = editing.value;
            if (current === null || current.busy) return;
            const error = validName(current.name);
            if (error !== null) {
                editing.value = {...current, error};
                return;
            }
            const name = current.name.trim();
            if (!live(current.mode === "create" ? current.creating.parent : current.address)) {
                editing.value = null;
                return;
            }
            if (current.mode === "rename" && name === nameOf(current.address)) {
                editing.value = null;
                refocus();
                return;
            }
            const committing = {...current, busy: true};
            editing.value = committing;
            // 改名像移动一样取租约（输出 24）：编辑器结算输入、等在途保存、挡住新保存，改名成功后文档跟到新名字。
            let lease: DocumentLease | null = null;
            if (current.mode === "rename" && options.documents !== undefined) {
                const begun = await options.documents.begin([current.address]);
                if (!begun.ok) {
                    if (editing.value === committing) editing.value = {...current, busy: false, error: {code: "unsettled", detail: begun.documents.map((document) => document.address).join("、")}};
                    return;
                }
                lease = begun.lease;
                // 等保存期间取消了这次改名、视图停了或根不在了：意图已失效，不提交。
                if (editing.value !== committing || disposed || !live(current.address)) {
                    lease.end({kind: "done"});
                    return;
                }
            }
            const renamedTo = current.mode === "rename" ? childAddress(parentAddress(current.address) as string, name) : null;
            if (current.mode === "create") noteMotion({arrivals: [childAddress(current.creating.parent, name)]});
            let result: FilesResult<OperationDone>;
            try {
                result = current.mode === "create"
                    ? await files.create(childAddress(current.creating.parent, name), current.creating.entry, current.creating.before === null ? {} : {before: current.creating.before})
                    : await files.rename(current.address, name, {expected: translated(current.address, current.token)});
            } catch (error) {
                lease?.end({kind: "done"});
                throw error;
            }
            // 改名成功：文档与标签跟到新名字（`renamed` 事件先到时幂等）。
            lease?.end(result.ok && renamedTo !== null && current.mode === "rename" ? {kind: "done", moved: [{from: current.address, to: renamedTo}]} : {kind: "done"});
            if (editing.value?.busy !== true) return;
            if (!result.ok) {
                // 同名、源已换、失败：留在输入框里原位提示，不关闭输入。
                editing.value = {...current, busy: false, error: nameError(result)};
                return;
            }
            const parent = current.mode === "create" ? current.creating.parent : (parentAddress(current.address) as string);
            pendingFocus = childAddress(parent, name);
            editing.value = null;
            if ((result.value.manifests ?? []).length > 0) notice.value = {kind: "manifest", action: current.mode, address: pendingFocus, issues: result.value.manifests ?? []};
            refocus();
        },
        cancelEdit: () => {
            if (editing.value === null) return;
            editing.value = null;
            refocus();
        },
        confirmDelete: async () => {
            const current = dialog.value;
            if (current?.kind !== "delete" || current.busy) return;
            if (!current.items.every((item) => live(item.address))) {
                dialog.value = null;
                return;
            }
            const focusAfter = focusAfterDelete(current.items.map((item) => item.address));
            dialog.value = null;
            refocus();
            if (focusAfter !== null) selection.value = {selected: [focusAfter], focus: focusAfter, anchor: focusAfter};
            noteMotion({departures: current.items.map((item) => item.address)});
            const handle = files.delete(current.items.map((item) => ({address: item.address, expected: item.token})));
            const value = await runBatch("delete", current.items.map((item) => ({address: item.address, target: null})), handle, [], null);
            // 用户在确认框里看到了“未保存的修改会丢失”：删除成功的项连同打开的文档一起关闭（输出 25）。
            const deleted = value === null ? [] : current.items.filter((_, index) => value.items[index]?.status === "done").map((item) => item.address);
            if (deleted.length > 0) options.documents?.close(deleted);
        },
        commitDisplay: async (title, icon) => {
            const current = dialog.value;
            if (current?.kind !== "display" || current.busy) return;
            if (!live(current.address)) {
                dialog.value = null;
                return;
            }
            dialog.value = {...current, busy: true};
            const result = await files.display(current.address, {title: title.trim() === "" ? null : title.trim(), icon: icon.trim() === "" ? null : icon.trim()});
            dialog.value = null;
            refocus();
            settle("display", current.address, result);
        },
        answerDirtyCopy: (choice) => {
            const asking = dirtyCopy;
            if (asking === null || dialog.value?.kind !== "dirty-copy") return;
            dirtyCopy = null;
            dialog.value = null;
            asking(choice);
        },
        resolveCollision: (choice, all) => {
            const waiting = collision;
            const current = dialog.value;
            if (waiting === null || current?.kind !== "collision") return;
            let decided = choice;
            if (choice.kind === "rename") {
                const name = choice.name.trim();
                const error = validName(name) ?? (waiting.taken.has(name) ? {code: "conflict" as const} : null);
                if (error !== null) {
                    dialog.value = {...current, error};
                    return;
                }
                decided = {kind: "rename", name};
            }
            collision = null;
            dialog.value = null;
            waiting.resolve(decided, all);
        },
        closeDialog: () => {
            if (dialog.value === null || ("busy" in dialog.value && dialog.value.busy)) return;
            if (dialog.value.kind === "collision") {
                // 关掉碰撞对话框就是取消剩余；焦点由粘贴收尾时放回。
                const waiting = collision;
                collision = null;
                dialog.value = null;
                waiting?.resolve({kind: "cancel"}, false);
                return;
            }
            dialog.value = null;
            refocus();
        },
        scrollRequest,
        dispose: () => {
            disposed = true;
            collision?.resolve({kind: "cancel"}, false);
            collision = null;
            dirtyCopy?.("cancel");
            dirtyCopy = null;
            pendingLease?.end({kind: "done"});
            pendingLease = null;
            cancelDrag();
            stopPrune();
            stopPin();
            stopChildren?.();
            stopRootsClosed?.();
            stopRoots();
            stopFollow();
            model.dispose();
        },
    };
    return controller;
}
