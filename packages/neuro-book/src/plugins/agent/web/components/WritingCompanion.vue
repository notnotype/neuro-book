<script setup lang="ts">
/**
 * 场景模式写作景的 AI 搭子（同名 .md；docs/specs/agent/conversation.md，docs/specs/bots/view.md）：角落里的轻浮层，外壳是 nb-ui 的
 * `FloatingShell`（三态、拖动与让位归它），这里画头里的 bot 切换条、正文里的对话与收起时的呼吸胶囊。
 *
 * 它是 `view` 位置对话的第三种画法（另两种：停靠的消息视图 `MessagesHost.vue`、编辑区页面），宿主、联系人打开流程与消息视图是同一份
 * （`plugin.ts` 的 `hostAt("view")`、`messagesOpener()`）：`focus-session`、引用到对话、状态栏的“打开消息视图”都经 `OPEN_VIEW_COMMAND`
 * 选 `view` 位置的会话，搭子若另用一个宿主，这些流程会把会话开在一个看不见的对话里。写作景里右栏是隐藏的，所以与停靠的消息视图不会同时可见。
 * 选择、未读与“看到”由 `messages-model.ts` 持有，chip 只是 bot 联系人的另一种画法；不画会话列表与最近会话、不画“新对话”。
 *
 * 搭子里的“揭示”就是确保展开：`reveal` 走 `OPEN_VIEW_COMMAND`，工作台在写作景里把它处理成展开搭子。对话组件不随收起卸载（保留输入框与
 * 滚动位置，引用到对话也要有地方插），收起时 `FloatingShell` 把它置为 `inert`。
 */
import {noModelDoorOf, type ModelConnect} from "../model-gate";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, useTemplateRef, watch} from "vue";
import type {Component} from "vue";

import {Button, FloatingShell, IconButton} from "@notnotype/nb-ui/components";
import type {GridRect, LayoutFloatResize} from "@notnotype/nb-layout";
import {FloatWindowHandles} from "@notnotype/nb-layout/vue";

import {subscribeAvoidZones} from "nbook/shared/floating-avoid";
import type {AvoidRect} from "nbook/shared/floating-avoid";
import {entryCountText} from "nbook/plugins/workbench/shared/contracts";
import type {ViewHead, ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";
import {COMPANION_DEFAULT_WIDTH, COMPANION_MIN_SIZE} from "nbook/plugins/workbench/shared/companions";
import type {CompanionAnchor, CompanionMode, CompanionPosition, CompanionSize} from "nbook/plugins/workbench/shared/companions";

import type {ContactOpener} from "../contact-opener";
import ConversationHost from "../ConversationHost.vue";
import {createMessagesModel} from "../messages-model";
import {pinFailedText} from "../pin-failure";
import type {OwnerProvider} from "../owner-providers";
import type {SessionHost} from "../session-host";
import {useAgentPageText} from "../text";
import {useWindowFocus} from "../window-focus";
import {
    clampOrbPoint,
    computeOrbBounds,
    loadOrbPlacement,
    ORB_DRAG_THRESHOLD,
    ORB_EDGE,
    ORB_FALLBACK_SIZE,
    resolveOrbPosition,
    saveOrbPlacement,
    snapOrbPlacement,
} from "./companion-orb";
import type {OrbPlacement, OrbStorage} from "./companion-orb";
import ContactCover from "./ContactCover.vue";
import type {ContactCoverState} from "./ContactCover.vue";

defineOptions({name: "WritingCompanion"});

const props = withDefaults(defineProps<{
    /** 交给 `ConversationHost` 的全部属性（不含 `head` 与 `titleAction`，这里给）。 */
    conversation: Omit<InstanceType<typeof ConversationHost>["$props"], "head" | "titleAction">;
    /** 正文里画对话的组件，缺省是真的 `ConversationHost`；Lab 与组件测试换成占位（真对话要整套宿主与服务才能挂，在 e2e 里看）。收 `close`，暴露 `focusComposer()` 与 `insertIntoComposer()`。 */
    conversationView?: Component;
    /** `view` 位置的宿主与它的联系人打开流程，同消息视图。 */
    host: SessionHost;
    opener: ContactOpener;
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    /** 主对话接着的外部对话有没有没看过的回复，同消息视图；不给就只数归属插件的。 */
    externalUnread?: (sessionId: string) => boolean;
    /** 有没有可用的模型：没有为 false，还没读到为 null。 */
    hasModel: boolean | null;
    /** 窗口的“接上模型”（`model-gate.ts`）：第一屏的按钮打开面板，面板画在盖层里。 */
    modelConnect: ModelConnect;
    /** 揭示通道：确保搭子展开（`plugin.ts` 的 `revealMessages`），交回成功没有。 */
    reveal: () => Promise<boolean>;
    report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 发警告通知（置顶失败）。 */
    notify: (message: string) => void;
    /** 来自工作台（`CompanionHostProps`）。 */
    mode: CompanionMode;
    position: CompanionPosition | null;
    size: CompanionSize | null;
    anchor?: CompanionAnchor | null;
    dockable?: boolean;
    topInset: number;
    bottomInset?: number;
    /** 宿主左侧栏占宽（px）：悬浮球拖动与贴边不进入左侧栏、不脱离编辑区/舞台。 */
    orbLeftInset?: number;
    /** 宿主右岛占宽（px）：悬浮球拖动与贴边不压住右岛。 */
    orbRightInset?: number;
    /** 悬浮球顶部安全内距（px，避开顶栏与标签栏）；缺省同 `topInset`。 */
    orbTopInset?: number;
    /** 悬浮球落位持久化存储（缺省取 `localStorage`，测试可注入替身或 `null`）。 */
    orbStorage?: OrbStorage | null;
}>(), {anchor: null, dockable: true, bottomInset: 0, orbLeftInset: 0, orbRightInset: 0, orbTopInset: undefined, orbStorage: undefined});

const emit = defineEmits<{
    /** 点了胶囊：展开成哪种形态由宿主定（收起前的那种）。 */
    (e: "expand"): void;
    (e: "update:mode", mode: CompanionMode): void;
    (e: "update:position", position: CompanionPosition): void;
    (e: "update:size", size: CompanionSize): void;
    (e: "update:dockedWidth", width: number): void;
}>();

const t = useAgentPageText();

/** 展开着（`float`、`dock`）：“看到”与焦点只在展开时算。 */
const expanded = computed(() => props.mode !== "collapsed");

// ─── 联系人、选择与“看到”（`messages-model.ts`，与消息视图同一份状态） ───────────────────────

const model = createMessagesModel({
    host: props.host,
    opener: props.opener,
    providers: () => props.providers,
    externalUnread: (sessionId) => props.externalUnread?.(sessionId) === true,
    selectSession: (id) => props.host.act({type: "session.select", sessionId: id}),
    texts: {contactsFailed: (code) => t("conversation.messages.contactsFailed", {code}), pinFailed: (pinned, code) => pinFailedText(pinned, code, t)},
    notify: (message) => props.notify(message),
});
const {sections, selected, pending, pickBot} = model;

const contacts = computed(() => sections.value.flatMap((section) => section.contacts));
type Contact = (typeof contacts.value)[number];
/** 宿主此刻开着的联系人（别处 `focus-session` 换会话时跟着变）；开着的不是联系人的主对话时没有。 */
const currentKey = computed(() => (selected.value?.kind === "contact" ? selected.value.key : null));
const current = computed(() => contacts.value.find((contact) => contact.key === currentKey.value) ?? null);
/** roving tabindex 落在哪个 chip：选中的，没有选中的取第一个。 */
const tabbableKey = computed(() => current.value?.key ?? contacts.value[0]?.key ?? null);
/** 胶囊与浮窗读屏名代表谁：选中的联系人，没有时第一个。 */
const represented = computed(() => current.value ?? contacts.value[0] ?? null);

const waitingContact = (contact: Contact): boolean => contact.activity === "waiting";
function badgeOf(contact: Contact): {tone: "accent" | "warning"; text: string} | null {
    if (waitingContact(contact)) return {tone: "warning", text: "!"};
    return contact.unread !== null && contact.unread > 0 ? {tone: "accent", text: entryCountText(contact.unread)} : null;
}
/** 胶囊上的徽标：任何 bot 在等你处理就是“!”，否则是各 bot 未读之和（收起时别的 bot 的消息也要看得到）。 */
const capsuleBadge = computed((): {tone: "accent" | "warning"; text: string} | null => {
    if (contacts.value.some(waitingContact)) return {tone: "warning", text: "!"};
    const total = contacts.value.reduce((sum, contact) => sum + (contact.unread ?? 0), 0);
    return total > 0 ? {tone: "accent", text: entryCountText(total)} : null;
});
function labelOf(contact: Contact): string {
    if (waitingContact(contact)) return t("conversation.desk.labelWaiting", {name: contact.name});
    return contact.unread !== null && contact.unread > 0 ? t("conversation.desk.labelUnread", {name: contact.name, count: contact.unread}) : contact.name;
}
const capsuleLabel = computed(() => {
    const contact = represented.value;
    return contact === null ? "" : t("conversation.companion.expand", {name: contact.name});
});

/** 头像读不出来（404、坏图）的地址：退回首字，不留破图。 */
const brokenAvatars = ref<ReadonlySet<string>>(new Set());
const avatarOf = (contact: Contact): string | null => (contact.avatar === undefined || brokenAvatars.value.has(contact.avatar) ? null : contact.avatar);
function onAvatarError(event: Event): void {
    const src = (event.target as HTMLImageElement).getAttribute("src");
    if (src !== null) brokenAvatars.value = new Set([...brokenAvatars.value, src]);
}
const initialOf = (contact: Contact): string => [...contact.name.trim()][0]?.toUpperCase() ?? "?";

const focused = useWindowFocus();
model.watchSeen(() => expanded.value && focused.value);

// ─── 盖层、空态与焦点 ───────────────────────────────────────────────────────

const cover = computed((): ContactCoverState | null => {
    if (pending.value?.step === "no-model") {
        const key = pending.value.key;
        return noModelDoorOf(contacts.value.find((contact) => contact.key === key) ?? {key, name: pending.value.name});
    }
    if (props.modelConnect.panelAt("view") !== null && pending.value === null) return noModelDoorOf(represented.value);
    // 还没有模型、没有打开的会话、也没有在途的联系人：第一屏（conversation.md 输出 79），与消息视图同一画法。
    if (props.hasModel === false && props.host.sessionId.value === null && pending.value === null) return noModelDoorOf(represented.value);
    if (pickBot.value) return {kind: "pick-bot"};
    return pending.value === null ? null : {kind: "pending", pending: pending.value};
});
/** 联系人读不到的那一段（原因写在空态里）。 */
const failure = computed(() => {
    const failed = sections.value.find((section) => section.state.kind === "failed");
    return failed?.state.kind === "failed" ? {plugin: failed.key, message: failed.state.message} : null;
});
/** 没有联系人、没有会话、又没有能做的事（没有模型，或联系人读不到）：正文是能操作的空态。其余情况对话照常画（可以直接新开会话）。 */
const empty = computed(() => contacts.value.length === 0 && props.host.sessionId.value === null && failure.value !== null);

const conversationRef = ref<{focusComposer(): void; insertIntoComposer(text: string): boolean} | null>(null);
const chatView = computed(() => props.conversationView ?? ConversationHost);
const tabsRef = ref<HTMLElement | null>(null);

// 把对话的头（子会话返回、“聊天 | 委托单”、更多菜单）并进搭子这一层头里：当前 bot 的头像与名字已在 chip 上显示，不再叠出第二层头。
const headStartEl = shallowRef<HTMLElement | null>(null);
const headTitleEl = shallowRef<HTMLElement | null>(null);
const headAfterEl = shallowRef<HTMLElement | null>(null);
const headEndEl = shallowRef<HTMLElement | null>(null);
const headHandleEl = shallowRef<HTMLElement | null>(null);
const headSlots = shallowRef<ViewHeadSlots | null>(null);
watch(
    [headStartEl, headTitleEl, headAfterEl, headEndEl, headHandleEl],
    ([start, title, afterTitle, end, handle]) => {
        headSlots.value = start !== null && title !== null && afterTitle !== null && end !== null && handle !== null
            ? {start, title, afterTitle, end, handle}
            : null;
    },
    {immediate: true, flush: "post"},
);
const companionHead: ViewHead = {
    slots: headSlots,
    onTitlePress: () => () => undefined,
    titlePopup: ref<{readonly expanded: boolean} | null>(null),
    claim: ref(true),
    ownHead: ref(false),
};

const focusComposer = (): void => {
    void nextTick(() => conversationRef.value?.focusComposer());
};

/**
 * 点了 chip、或从收起展开之后，焦点交给聊天输入框；只有最后一次揭示给。这时对话上还盖着（点了 bot、主对话还在取，对话 `inert`）就等盖层撤掉再
 * 给；打开失败、没有模型时盖层留着、不再等，之后撤掉也不抢焦点。页面一加载就是展开的浮窗不算展开，不抢焦点。
 */
let reveals = 0;
/** 胶囊出现时的缩放入场：首次挂载（页面一加载就是收起的）不播，之后收起出现的才播。 */
const popIn = ref(false);
const focusWanted = ref(false);
/** `settled`：还要等它落定再给焦点，同消息视图（`MessagesHost.vue`）。 */
async function revealAndFocus(settled: Promise<unknown> = Promise.resolve()): Promise<void> {
    const seq = ++reveals;
    focusWanted.value = false;
    const [shown] = await Promise.all([props.reveal(), settled]);
    if (shown && seq === reveals) focusWanted.value = true;
}
watch([focusWanted, cover], ([wanted, covering]) => {
    if (!wanted) return;
    if (covering === null) {
        focusWanted.value = false;
        focusComposer();
    } else if (covering.kind === "pending" && covering.pending.step !== "opening") {
        focusWanted.value = false;
    }
});
watch(expanded, (now, before) => {
    if (now && !before) focusWanted.value = true;
    if (!now) {
        focusWanted.value = false;
        popIn.value = true;
    }
});

function openContact(key: string): void {
    void model.openContact(key);
    void revealAndFocus();
}
/** “选一个 bot”盖层上的按钮：搭子里没有 bot 列表页，把焦点交给头里的 bot 切换条。 */
function focusTabs(): void {
    tabsRef.value?.querySelector<HTMLElement>("[role=tab][tabindex='0']")?.focus();
}

// ─── bot 切换条：tablist 的方向键 roving，切换（Enter、空格）仍是 chip 的点击 ──────────────

function onTabsKey(event: KeyboardEvent): void {
    const tabs = [...(tabsRef.value?.querySelectorAll<HTMLElement>("[role=tab]") ?? [])];
    const index = tabs.findIndex((tab) => tab === document.activeElement);
    if (index < 0) return;
    const target = event.key === "ArrowRight" ? index + 1
        : event.key === "ArrowLeft" ? index - 1
            : event.key === "Home" ? 0
                : event.key === "End" ? tabs.length - 1
                    : null;
    if (target === null) return;
    event.preventDefault();
    tabs[(target + tabs.length) % tabs.length]?.focus();
}
/** 当前 chip 换人、名字展开时滚进可见范围（放不下的 bot 横向滚动）；展开的过渡走完再对一次。 */
function scrollCurrentIntoView(): void {
    const tabs = tabsRef.value;
    const chip = tabs?.querySelector("[aria-selected=true]");
    if (!tabs || !chip) return;
    // 只动这一排自己的横向滚动，不像 `scrollIntoView` 那样连页面一起滚。
    const row = tabs.getBoundingClientRect();
    const box = chip.getBoundingClientRect();
    if (box.left < row.left) tabs.scrollLeft -= row.left - box.left;
    else if (box.right > row.right) tabs.scrollLeft += box.right - row.right;
}
watch(currentKey, () => void nextTick(scrollCurrentIntoView));

// ─── 缩放（轻浮窗的四边四角） ───────────────────────────────────────────

/** 同 `FloatingShell` 的 `viewportMargin`。 */
const EDGE = 12;
const height = computed(() => (props.size === null
    ? `max(min(${String(COMPANION_MIN_SIZE.height)}px, calc(100vh - 76px)), min(640px, calc(100vh - ${String(96 + props.bottomInset)}px)))`
    : `min(${String(props.size.height)}px, calc(100vh - ${String(props.topInset + props.bottomInset + EDGE * 2)}px))`));
const resizer = useTemplateRef<HTMLElement>("resizer");
const shellElement = (): HTMLElement | null => resizer.value?.closest<HTMLElement>("[data-floating-shell]") ?? null;
/** 手势进行中直接写的元素与它原来的样式；为 null 时没有手势。 */
let gesture: {readonly shell: HTMLElement; readonly style: string; readonly rect: GridRect} | null = null;
// 窗此刻的矩形与可缩放的范围（视口坐标）。手柄在手势开始时才来取，所以触屏直按、拖过标题栏或改过窗口大小之后量到的都是当下的。
function measureRect(): GridRect {
    const box = shellElement()?.getBoundingClientRect();
    return box === undefined ? {x: 0, y: 0, width: 0, height: 0} : {x: box.left, y: box.top, width: box.width, height: box.height};
}
const measureArea = (): GridRect => ({x: EDGE, y: props.topInset + EDGE, width: window.innerWidth - EDGE * 2, height: window.innerHeight - props.topInset - props.bottomInset - EDGE * 2});
/**
 * 拖动中只写外壳元素的样式，不改任何响应式状态：整份对话不会跟着每一帧重画。`data-dragging` 同时关掉外壳的尺寸过渡。
 * 取消（`null`）还原样式；松手时手柄在同一个同步段里接着发 `commit`，所以还原推迟一个微任务。
 */
function preview(rect: GridRect | null): void {
    const shell = shellElement();
    if (shell === null) return;
    if (rect === null) {
        const ending = gesture;
        queueMicrotask(() => {
            if (ending === null || gesture !== ending) return;
            ending.shell.style.cssText = ending.style;
            settle(ending.shell);
        });
        return;
    }
    gesture ??= {shell, style: shell.style.cssText, rect: measureRect()};
    shell.dataset.dragging = "true";
    Object.assign(shell.style, {left: `${String(rect.x)}px`, top: `${String(rect.y)}px`, right: "auto", bottom: "auto", width: `${String(rect.width)}px`, height: `${String(rect.height)}px`});
}
function settle(shell: HTMLElement): void {
    gesture = null;
    shell.dataset.dragging = "false";
}
/** 新的大小、位置画上去以后才放开过渡，键盘连按时量到的也是终值。 */
function applied(shell: HTMLElement): void {
    shell.dataset.dragging = "true";
    void nextTick(() => settle(shell));
}
function commitResize(rect: GridRect, direction: LayoutFloatResize): void {
    const shell = shellElement();
    if (shell === null) return;
    const start = gesture?.rect ?? measureRect();
    // 先撤掉拖动中直接写的样式，新的大小与位置交给外壳画：值没变时外壳不重画，留着它们窗就脱离右下角了。
    if (gesture !== null) shell.style.cssText = gesture.style;
    gesture = null;
    // 没动的那一轴是夹过的呈现值，保住记下的那个。
    emit("update:size", {
        width: Math.round(direction.width !== 0 ? rect.width : (props.size?.width ?? start.width)),
        height: Math.round(direction.height !== 0 ? rect.height : (props.size?.height ?? start.height)),
    });
    // 还停在右下角、右边与下边没动时不记位置：正文照常给它让位。
    const anchored = props.position === null && Math.round(rect.x + rect.width) === Math.round(start.x + start.width) && Math.round(rect.y + rect.height) === Math.round(start.y + start.height);
    if (!anchored) emit("update:position", {x: Math.round(rect.x), y: Math.round(rect.y)});
    applied(shell);
}
function moveTo(position: CompanionPosition): void {
    const shell = shellElement();
    if (shell === null) return;
    const rect = measureRect();
    const area = measureArea();
    emit("update:position", {
        x: Math.round(Math.min(Math.max(position.x, area.x), Math.max(area.x, area.x + area.width - rect.width))),
        y: Math.round(Math.min(Math.max(position.y, area.y), Math.max(area.y, area.y + area.height - rect.height))),
    });
    applied(shell);
}

// ─── 悬浮球（Floating Orb）：自由拖拽、左右贴边吸附、本地持久化与避让区自动让位 ───────────

function defaultOrbStorage(): OrbStorage | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}
const resolveOrbStorage = (): OrbStorage | null => (props.orbStorage === undefined ? defaultOrbStorage() : props.orbStorage);

const viewportWidth = ref(typeof window === "undefined" ? 1440 : window.innerWidth);
const viewportHeight = ref(typeof window === "undefined" ? 900 : window.innerHeight);
const onOrbViewportResize = (): void => {
    viewportWidth.value = window.innerWidth;
    viewportHeight.value = window.innerHeight;
};

const orbButtonRef = useTemplateRef<HTMLButtonElement>("orbButtonRef");
const orbSize = shallowRef({width: ORB_FALLBACK_SIZE, height: ORB_FALLBACK_SIZE});
function measureOrbSize(): void {
    const el = orbButtonRef.value;
    if (el === null) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (width > 0 && height > 0 && (width !== orbSize.value.width || height !== orbSize.value.height)) {
        orbSize.value = {width, height};
    }
}
const orbSizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => measureOrbSize()) : null;
watch(orbButtonRef, (el) => {
    orbSizeObserver?.disconnect();
    if (el === null) return;
    measureOrbSize();
    orbSizeObserver?.observe(el);
}, {immediate: true, flush: "post"});

const orbPlacement = ref<OrbPlacement>(loadOrbPlacement(resolveOrbStorage()));
const avoidZones = shallowRef<ReadonlyArray<AvoidRect>>([]);
const stopAvoidZones = subscribeAvoidZones((next) => {
    avoidZones.value = next;
});

const orbBounds = computed(() => computeOrbBounds(
    {width: viewportWidth.value, height: viewportHeight.value},
    orbSize.value,
    {
        left: props.orbLeftInset,
        right: props.orbRightInset,
        top: props.orbTopInset ?? props.topInset,
        bottom: props.bottomInset,
    },
    ORB_EDGE,
));

const orbResolved = computed(() => resolveOrbPosition(orbPlacement.value, orbSize.value, orbBounds.value, avoidZones.value));
const orbDragging = ref(false);
const orbDragPoint = shallowRef<{readonly x: number; readonly y: number} | null>(null);
/** 首次挂出直接落位不播飞入动画，挂载稳定后才放开过渡（拖放吸附、自动让位与回弹均平滑滑移）。 */
const orbAnimate = ref(false);
let orbAnimateFrame = 0;

const orbVisual = computed(() => orbDragPoint.value ?? {x: orbResolved.value.x, y: orbResolved.value.y});
/** 与 `FloatingShell` 默认右下角收起锚点（`right: ORB_EDGE`, `bottom: bottomInset + ORB_EDGE`）的相对 GPU 位移。 */
const orbTransformStyle = computed(() => {
    const anchorX = viewportWidth.value - ORB_EDGE - orbSize.value.width;
    const anchorY = viewportHeight.value - Math.max(0, props.bottomInset) - ORB_EDGE - orbSize.value.height;
    const dx = Math.round(orbVisual.value.x - anchorX);
    const dy = Math.round(orbVisual.value.y - anchorY);
    return {transform: `translate3d(${String(dx)}px, ${String(dy)}px, 0)`};
});

let orbDragCleanup: (() => void) | null = null;
let suppressOrbClick = false;
let suppressOrbClickFrame = 0;
let suppressOrbClickTimer: ReturnType<typeof setTimeout> | null = null;

function clearOrbClickSuppression(): void {
    suppressOrbClick = false;
    if (suppressOrbClickFrame !== 0) {
        cancelAnimationFrame(suppressOrbClickFrame);
        suppressOrbClickFrame = 0;
    }
    if (suppressOrbClickTimer !== null) {
        clearTimeout(suppressOrbClickTimer);
        suppressOrbClickTimer = null;
    }
}

function cancelOrbDrag(): void {
    orbDragCleanup?.();
    orbDragCleanup = null;
}

function onOrbPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary || props.mode !== "collapsed") return;
    cancelOrbDrag();
    clearOrbClickSuppression();

    const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    const pointerId = event.pointerId;
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startX = orbVisual.value.x;
    const startY = orbVisual.value.y;
    let moved = false;

    const onSelectStart = (selectEvent: Event): void => {
        if (moved) selectEvent.preventDefault();
    };

    const onMove = (moveEvent: PointerEvent): void => {
        if (moveEvent.pointerId !== pointerId) return;
        const dx = moveEvent.clientX - startClientX;
        const dy = moveEvent.clientY - startClientY;
        if (!moved) {
            if (Math.hypot(dx, dy) < ORB_DRAG_THRESHOLD) return;
            moved = true;
            orbDragging.value = true;
            orbAnimate.value = true;
            try {
                target?.setPointerCapture?.(pointerId);
            } catch {
                // 测试环境或不支持指针捕获的设备忽略。
            }
        }
        moveEvent.preventDefault();
        orbDragPoint.value = clampOrbPoint(startX + dx, startY + dy, orbBounds.value);
    };

    const onLostCapture = (lostEvent: PointerEvent): void => {
        if (lostEvent.pointerId !== pointerId) return;
        cleanup();
    };

    const cleanup = (): void => {
        // 先摘 lostpointercapture 再放捕获，避免主动 releasePointerCapture 重入 cleanup。
        target?.removeEventListener("lostpointercapture", onLostCapture);
        window.removeEventListener("blur", cleanup);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        document.removeEventListener("selectstart", onSelectStart);
        try {
            if (target?.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
        } catch {
            // 已释放。
        }
        orbDragging.value = false;
        orbDragPoint.value = null;
        orbDragCleanup = null;
    };

    const onUp = (upEvent: PointerEvent): void => {
        if (upEvent.pointerId !== pointerId) return;
        const finalPoint = orbDragPoint.value;
        const didDrag = moved;
        cleanup();
        if (didDrag && finalPoint !== null) {
            const next = snapOrbPlacement(finalPoint.x, finalPoint.y, orbSize.value, orbBounds.value);
            orbPlacement.value = next;
            saveOrbPlacement(next, resolveOrbStorage());
            suppressOrbClick = true;
            if (typeof requestAnimationFrame === "function") {
                suppressOrbClickFrame = requestAnimationFrame(() => {
                    suppressOrbClickFrame = 0;
                    suppressOrbClick = false;
                });
            } else {
                suppressOrbClickTimer = setTimeout(() => {
                    suppressOrbClickTimer = null;
                    suppressOrbClick = false;
                }, 0);
            }
        }
    };

    const onCancel = (cancelEvent: PointerEvent): void => {
        if (cancelEvent.pointerId !== pointerId) return;
        cleanup();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", cleanup);
    target?.addEventListener("lostpointercapture", onLostCapture);
    document.addEventListener("selectstart", onSelectStart);
    orbDragCleanup = cleanup;
}

function onOrbClick(): void {
    if (suppressOrbClick) {
        clearOrbClickSuppression();
        return;
    }
    emit("expand");
}

watch(() => props.mode, (next) => {
    if (next !== "collapsed") cancelOrbDrag();
});

onMounted(() => {
    window.addEventListener("resize", onOrbViewportResize);
    if (typeof requestAnimationFrame === "function") {
        orbAnimateFrame = requestAnimationFrame(() => {
            orbAnimateFrame = requestAnimationFrame(() => {
                orbAnimateFrame = 0;
                orbAnimate.value = true;
            });
        });
    } else {
        orbAnimate.value = true;
    }
});

// ─── 外壳 ─────────────────────────────────────────────────────────────

const setMode = (mode: CompanionMode): void => emit("update:mode", mode);
const tabsId = useId();
const tabId = (key: string): string => `${tabsId}-${key}`;
/** 对话自己的头里的“关闭”在这里就是“收起”（它的 Esc 也一样）。 */
const collapse = (): void => {
    // 焦点在搭子里时，收起后它所在的面板置为 `inert`：交给胶囊，不落到 body。
    const focused = document.activeElement?.closest("[data-floating-shell]") != null;
    setMode("collapsed");
    if (focused) void nextTick(() => document.querySelector<HTMLElement>("[data-companion-capsule]")?.focus());
};
/** 按标题不开列表：搭子里没有会话列表。 */
const noTitleAction = (): void => undefined;
onBeforeUnmount(() => {
    focusWanted.value = false;
    cancelOrbDrag();
    clearOrbClickSuppression();
    stopAvoidZones();
    orbSizeObserver?.disconnect();
    if (orbAnimateFrame !== 0) cancelAnimationFrame(orbAnimateFrame);
    if (typeof window !== "undefined") window.removeEventListener("resize", onOrbViewportResize);
});

/**
 * 把引用插进对话的输入框；对话被盖住（选 bot、主对话还在取）、没有对话时交回 false。`composerReady` 是此刻插不插得进，响应式。
 * `revealAndFocus` 给插件的命令用：搭子本来就展开着时没有“从收起展开”可跟，焦点要经它给。
 */
defineExpose({revealAndFocus: (settled?: Promise<unknown>): void => void revealAndFocus(settled), composerReady: (): boolean => !empty.value && cover.value === null && conversationRef.value !== null, insertIntoComposer: (text: string): boolean => !empty.value && cover.value === null && (conversationRef.value?.insertIntoComposer(text) ?? false)});
</script>

<template>
    <FloatingShell
        class="wc-shell"
        collapsed-class="pointer-events-none"
        :mode="props.mode"
        :position="props.position"
        :top-inset="props.topInset"
        :bottom-inset="props.bottomInset"
        :collapsed-offset="ORB_EDGE"
        :width="props.size?.width ?? COMPANION_DEFAULT_WIDTH"
        :float-right="props.anchor?.right"
        :float-bottom="props.anchor?.bottom"
        :height="height"
        :dock-width="380"
        :label="represented?.name ?? ''"
        data-writing-companion
        @update:mode="setMode"
        @update:position="(position: CompanionPosition) => emit('update:position', position)"
        @update:docked-width="(width: number) => emit('update:dockedWidth', width)"
    >
        <template #header>
            <div class="wc-head" data-companion-head>
                <div
                    ref="headStartEl"
                    v-show="cover === null && !empty"
                    class="wc-head__start"
                    data-no-drag
                    data-companion-head-start
                />
                <div
                    v-show="contacts.length > 0"
                    ref="tabsRef"
                    class="wc-tabs"
                    role="tablist"
                    :aria-label="t('conversation.companion.bots')"
                    @keydown="onTabsKey"
                    @transitionend="scrollCurrentIntoView"
                >
                    <button
                        v-for="contact in contacts"
                        :id="tabId(contact.key)"
                        :key="contact.key"
                        type="button"
                        role="tab"
                        class="wc-chip nb-ui-focus-ring"
                        :class="{'wc-chip--active': contact.key === currentKey}"
                        :aria-selected="contact.key === currentKey"
                        :tabindex="contact.key === tabbableKey ? 0 : -1"
                        :aria-label="labelOf(contact)"
                        :title="contact.name"
                        :data-companion-contact="contact.key"
                        @click="openContact(contact.key)"
                    >
                        <span class="wc-avatar" aria-hidden="true">
                            <img v-if="avatarOf(contact) !== null" :src="avatarOf(contact)!" alt="" class="wc-avatar__img" draggable="false" @error="onAvatarError">
                            <template v-else>{{ initialOf(contact) }}</template>
                            <Transition name="wc-dot">
                                <span v-if="badgeOf(contact) !== null" class="wc-dot" :class="`wc-dot--${badgeOf(contact)!.tone}`" data-companion-badge>{{ badgeOf(contact)!.text }}</span>
                            </Transition>
                        </span>
                        <span class="wc-chip__name" aria-hidden="true"><span class="wc-chip__clip"><span class="wc-chip__text">{{ contact.name }}</span></span></span>
                    </button>
                </div>
                <div
                    ref="headTitleEl"
                    v-show="current === null && cover === null && !empty"
                    class="wc-head__title"
                    data-companion-head-title
                />
                <div
                    ref="headAfterEl"
                    v-show="cover === null && !empty"
                    class="wc-head__after"
                    data-no-drag
                    data-companion-head-after
                />
                <div class="wc-actions" data-no-drag>
                    <div
                        ref="headEndEl"
                        v-show="cover === null && !empty"
                        class="wc-head__end"
                        data-companion-head-end
                    />
                    <IconButton
                        size="xs"
                        :icon-class="props.mode === 'dock' ? 'i-lucide-picture-in-picture-2' : 'i-lucide-panel-right'"
                        :title="props.mode === 'dock' ? t('conversation.companion.undock') : t(props.dockable ? 'conversation.companion.dock' : 'conversation.companion.dockBlocked')"
                        :disabled="props.mode !== 'dock' && !props.dockable"
                        :aria-label="props.mode === 'dock' ? t('conversation.companion.undock') : t('conversation.companion.dock')"
                        data-companion-dock
                        @click="setMode(props.mode === 'dock' ? 'float' : 'dock')"
                    />
                    <IconButton size="xs" icon-class="i-lucide-minus" :title="t('conversation.companion.collapse')" :aria-label="t('conversation.companion.collapse')" data-companion-collapse @click="collapse" />
                </div>
                <span ref="headHandleEl" hidden />
            </div>
        </template>

        <div class="wc-body" :role="current === null ? undefined : 'tabpanel'" :aria-labelledby="current === null ? undefined : tabId(current.key)" data-companion-body>
            <div v-if="empty" class="wc-empty" data-companion-empty>
                <template v-if="failure !== null">
                    <p class="wc-empty__text" role="alert" data-companion-failed>{{ failure.message }}</p>
                    <Button size="sm" data-companion-retry @click="model.retryContacts(failure.plugin)">{{ t("conversation.messages.retry") }}</Button>
                </template>
            </div>
            <template v-else>
                <!-- 盖着时下面的对话不可用并淡出：焦点与读屏只到盖层，外壳毛玻璃原样透出（ConversationHost 有两个根，`inert` 透传不下去，包一层）。 -->
                <div class="wc-conversation" :class="{'wc-conversation--covered': cover !== null}" :inert="cover !== null">
                    <component :is="chatView" ref="conversationRef" v-bind="props.conversation" :head="companionHead" :title-action="noTitleAction" no-new-session no-session-list :escape="collapse" />
                </div>
                <Transition name="contact-cover-fade">
                    <ContactCover v-if="cover !== null" :cover="cover" :connect-panel="props.modelConnect.panelAt('view')" @connect="props.modelConnect.open('view')" @leave-connect="props.modelConnect.leave()" @retry="(key: string) => void model.retry(key)" @show-bots="focusTabs" />
                </Transition>
            </template>
        </div>

        <div v-if="props.mode === 'float'" ref="resizer" class="wc-resize">
            <FloatWindowHandles
                :rect="measureRect"
                :area="measureArea"
                :min="COMPANION_MIN_SIZE"
                keyboard-corner="top-left"
                move-icon-class="i-lucide-grip-horizontal"
                @preview="preview"
                @commit="commitResize"
                @move="moveTo"
            />
        </div>

        <template #collapsed>
            <!-- 没有联系人时不画悬浮球；外面这层保证插槽内容不为空（空内容会退回外壳的默认胶囊）。nb-pet 接管这个角落时替换这一层。 -->
            <div class="wc-capsule-slot">
                <div
                    v-if="represented !== null"
                    class="wc-orb-wrap"
                    :style="orbTransformStyle"
                    data-companion-orb
                    :data-orb-side="orbResolved.side"
                    :data-orb-yielded="orbResolved.yielded ? 'true' : 'false'"
                    :data-orb-bottom-corner="orbResolved.bottomCorner ? 'true' : 'false'"
                    :data-orb-dragging="orbDragging ? 'true' : 'false'"
                    :data-orb-animate="orbAnimate ? 'true' : 'false'"
                >
                    <button
                        ref="orbButtonRef"
                        type="button"
                        class="wc-capsule nb-surface-glass-elevated nb-focus-ring"
                        :class="{'wc-capsule--pop': popIn}"
                        :aria-label="capsuleLabel"
                        data-companion-capsule
                        @pointerdown="onOrbPointerDown"
                        @click="onOrbClick"
                    >
                        <span class="wc-avatar wc-avatar--lg" aria-hidden="true">
                            <img v-if="avatarOf(represented) !== null" :src="avatarOf(represented)!" alt="" class="wc-avatar__img" draggable="false" @error="onAvatarError">
                            <template v-else>{{ initialOf(represented) }}</template>
                            <Transition name="wc-dot">
                                <span v-if="capsuleBadge !== null" class="wc-dot" :class="`wc-dot--${capsuleBadge.tone}`" data-companion-badge>{{ capsuleBadge.text }}</span>
                            </Transition>
                        </span>
                    </button>
                </div>
            </div>
        </template>
    </FloatingShell>
</template>

<style scoped>
/* 仅在写作浮窗作用域内统一稿子圆角层级，不改单层合并头排布，也不改 nb-ui 全局圆角。 */
.wc-shell {
    --radius-window: 16px;
    --radius-panel: 16px;
    --radius-menu: 14px;
    --radius-control: 12px;
    --radius-button-md: 10px;
    --radius-button-sm: 8px;
}

/* 单层合并头：bot 头像 chip、“聊天 | 委托单”、更多菜单与停靠/收起排在一行，整条空白处仍是 FloatingShell 的拖动把手。 */
.wc-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--divider);
}

.wc-head__start,
.wc-head__after,
.wc-head__end {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
}

.wc-head__start:empty,
.wc-head__after:empty,
.wc-head__end:empty {
    display: none;
}

.wc-head__after :deep(.acv-head__sep) {
    display: none;
}

.wc-head__title {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
}

/* bot 多到放不下时横向滚动、不撑宽浮窗；上下右留出余地给徽标与焦点光晕，免得被滚动容器裁掉。 */
.wc-tabs {
    display: flex;
    min-width: 0;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-2);
    overflow-x: auto;
    padding: var(--space-2) var(--space-3);
    scrollbar-width: none;
}

.wc-tabs::-webkit-scrollbar {
    display: none;
}

.wc-chip {
    display: inline-flex;
    flex: none;
    align-items: center;
    padding: var(--space-1);
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text-main);
    cursor: pointer;
    transition: background-color var(--motion-base) var(--ease-layout);
}

.wc-chip:hover {
    background: var(--bg-hover);
}

.wc-chip--active,
.wc-chip--active:hover {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
}

/* 当前 chip 的名字向右展开：宽度从 0fr 到 1fr（网格轨道可过渡），单层合并头里收窄上限给右侧切换与操作留位。 */
.wc-chip__name {
    display: grid;
    max-width: 6.5rem;
    grid-template-columns: 0fr;
    opacity: 0;
    transition:
        grid-template-columns var(--motion-base) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.wc-chip--active .wc-chip__name {
    grid-template-columns: 1fr;
    opacity: 1;
}

.wc-chip__clip {
    min-width: 0;
    overflow: hidden;
}

.wc-chip__text {
    display: block;
    overflow: hidden;
    padding-inline: var(--space-3) var(--space-4);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.wc-avatar {
    position: relative;
    display: inline-grid;
    width: 26px;
    height: 26px;
    flex: none;
    place-items: center;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 20%, transparent);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    user-select: none;
}

.wc-avatar--lg {
    width: 34px;
    height: 34px;
    font-size: var(--text-sm);
}

.wc-avatar__img {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: cover;
}

/* 未读计数与“等你处理”的“!”：头像右上角的小圆点，自己画（计数用等宽数字，免得数字变化时宽度跳动）。 */
.wc-dot {
    position: absolute;
    top: -4px;
    right: -5px;
    min-width: 14px;
    height: 14px;
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    box-shadow: 0 0 0 2px var(--bg-panel);
    color: var(--text-inverse);
    font-size: calc(var(--text-xs) - 2px);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    line-height: 14px;
    text-align: center;
}

.wc-dot--warning {
    background: color-mix(in srgb, var(--status-warning) 78%, var(--text-main));
}

/* 徽标出现与消失：淡入加由小变大，离开更快；首次挂载不播（没有 appear）。 */
.wc-dot-enter-active {
    transition:
        opacity var(--motion-base) var(--ease-layout),
        scale var(--motion-base) var(--ease-spring);
}

.wc-dot-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-dialog-leave),
        scale var(--motion-fast) var(--ease-dialog-leave);
}

.wc-dot-enter-from,
.wc-dot-leave-to {
    opacity: 0;
    scale: 0.5;
}

.wc-actions {
    --radius-button-sm: 7px;
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    margin-inline-start: auto;
}

/* 正文：背景透明，透出外壳的毛玻璃；盖层与对话是兄弟元素。 */
.wc-body {
    /* 窄窗里的对话比右栏小一档（见 `.wc-conversation`）。在这一层先算好：对话里改写 `--text-sm` 时引用不到它自己。 */
    --wc-text-sm: calc(var(--text-sm) - 1px);
    --wc-text-md: calc(var(--text-md) - 1px);
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

/* 消息与输入框降一档，行高是倍数、跟着缩；`--text-xs` 以下的小字不动，单层合并头与 IDE 右栏不受影响。 */
.wc-conversation {
    --text-sm: var(--wc-text-sm);
    --text-md: var(--wc-text-md);
    font-size: var(--text-sm);
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.wc-conversation--covered {
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

/* 缩放手柄盖在整个浮窗上，只有贴边的命中带接指针。 */
.wc-resize {
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
}

.wc-empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-6);
    text-align: center;
}

.wc-empty__text {
    max-width: 32ch;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

/* 收起态悬浮球外壳：GPU translate3d 实时跟手，松手吸附与避让滑移走 --motion-move + --ease-layout。 */
.wc-orb-wrap {
    display: inline-flex;
    pointer-events: auto;
    touch-action: none;
    will-change: transform;
}

.wc-orb-wrap[data-orb-animate="true"]:not([data-orb-dragging="true"]) {
    transition: transform var(--motion-move) var(--ease-layout);
}

.wc-orb-wrap[data-orb-dragging="true"] {
    transition: none;
    cursor: grabbing;
    user-select: none;
}

/* 收起态：毛玻璃悬浮球。外圈的呼吸光晕只动阴影，不占布局；拖动时抬升为 --shadow-float-dragging。 */
.wc-capsule {
    position: relative;
    display: inline-flex;
    align-items: center;
    padding: var(--space-4);
    border-radius: var(--radius-pill);
    color: var(--text-main);
    cursor: grab;
    user-select: none;
    transition:
        scale var(--motion-base) var(--ease-spring),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.wc-capsule:hover {
    scale: 1.05;
}

.wc-capsule:active {
    scale: 0.96;
}

.wc-orb-wrap[data-orb-dragging="true"] .wc-capsule {
    cursor: grabbing;
    scale: 1.06;
    box-shadow: var(--glass-rim), var(--shadow-float-dragging);
}

.wc-orb-wrap[data-orb-dragging="true"] .wc-capsule::before {
    animation-play-state: paused;
    opacity: 0;
}

.wc-capsule::before {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    animation: wc-breathe 4s var(--ease-loop) infinite;
    content: "";
    pointer-events: none;
}

@keyframes wc-breathe {
    0%,
    100% {
        box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent-main) 0%, transparent);
    }

    50% {
        box-shadow: 0 0 14px 5px color-mix(in srgb, var(--accent-main) 32%, transparent);
    }
}

/* 收起后胶囊出现：由小变大淡入，位置与外壳缩进去的角一致。 */
.wc-capsule--pop {
    animation: wc-pop var(--motion-move) var(--ease-spring);
}

@keyframes wc-pop {
    from {
        opacity: 0;
        scale: 0.7;
    }
}

@media (prefers-reduced-motion: reduce) {
    .wc-capsule::before,
    .wc-capsule--pop {
        animation: none;
    }

    .wc-orb-wrap,
    .wc-orb-wrap[data-orb-animate="true"]:not([data-orb-dragging="true"]),
    .wc-capsule {
        transition: none;
    }

    .wc-orb-wrap[data-orb-dragging="true"] .wc-capsule {
        scale: 1;
    }

    .wc-dot-enter-from,
    .wc-dot-leave-to {
        scale: 1;
    }

    .wc-chip__name {
        transition: opacity var(--motion-base) var(--ease-layout);
    }
}
</style>
