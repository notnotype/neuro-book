<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from "vue";
import {AnchoredPopover, IconButton, Input, ViewSwitch} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {effortViewOf} from "../../composer-effort";
import {THINKING_LEVEL_KEYS} from "../../composer-actions";
import type {ComposerEffortView, ComposerGroupView, ComposerHandoffChoice, ComposerHandoffView, ComposerIcon, ComposerModelView, ComposerRoleView, ComposerThinkingStyle} from "../../types";
import {useAgentText} from "../host";
import AgentIcon from "./AgentIcon.vue";
import AgentModelHandoff from "./AgentModelHandoff.vue";
import AgentModelRow from "./AgentModelRow.vue";
import AgentThinkingSky from "./AgentThinkingSky.vue";

const props = withDefaults(defineProps<{
    roles: readonly ComposerRoleView[];
    models: readonly ComposerModelView[];
    modelKey: string | null;
    /** 现在实际用的模型；解析不到时为 null。 */
    effectiveModel?: string | null;
    thinkingLevels: readonly string[];
    thinking: string | null;
    /** 思考档的完整状态；不给时按 `thinkingLevels` 与 `thinking` 推出。 */
    effort?: ComposerEffortView | null;
    /** 模型库的分组；不给时按每个模型的 `group` 名分组。 */
    groups?: readonly ComposerGroupView[];
    /** 标过星的与最近用过的（模型 key，新的在前）；给了才能标星。 */
    handy?: {starred: readonly string[]; recent: readonly string[]} | null;
    thinkingStyle?: ComposerThinkingStyle;
    /** 高、极高与最高档的星辉漫过整张浮层；缺省关着，列表文字更清楚。 */
    thinkingLush?: boolean;
    /** 面板的锚点：输入框，右缘对齐；比面板窄时面板跟着收窄。没有时贴着触发器。 */
    anchor?: Element | null;
    disabled?: boolean;
    showImageSupport?: boolean;
    canManage?: boolean;
    /** 另有管理外部 Agent 的地方：“管理”点开是两项。 */
    canManageExternal?: boolean;
    /** 当前会话存在模型故障时透传语调，在触发器左侧点亮克制语义小圆点与淡描边，引导就地切换可用模型。 */
    faultTone?: "warning" | "danger" | null;
    /** 正在换到另一条来路的模型：浮层自己打开，翻到换模型的那一页；选单留在下面，返回时原样。 */
    handoff?: ComposerHandoffView | null;
}>(), {
    effectiveModel: null,
    effort: null,
    groups: () => [],
    handy: null,
    thinkingStyle: "armillary",
    thinkingLush: false,
    anchor: null,
    disabled: false,
    showImageSupport: true,
    canManage: false,
    canManageExternal: false,
    faultTone: null,
    handoff: null,
});

const emit = defineEmits<{
    (e: "select-model", modelKey: string): void;
    (e: "select-thinking", level: string): void;
    /** 回到“跟随”：不再明确选档。 */
    (e: "reset-thinking"): void;
    (e: "star-model", modelKey: string, starred: boolean): void;
    (e: "manage"): void;
    (e: "manage-external"): void;
    (e: "group-act", groupId: string, action: string): void;
    (e: "handoff", choice: ComposerHandoffChoice): void;
}>();

defineOptions({inheritAttrs: false});

const {t} = useAgentText();

const FOLLOW_KEY = "";
const PANEL_WIDTH = 380;
/** 输入框再窄，面板也不窄于它：六档思考还排得下。 */
const MIN_WIDTH = 300;
/** 一组多于 8 个时先出 6 个，搜索时不收。 */
const BIG_GROUP = 8;
const FIRST_ROWS = 6;
/** 最前面那一段最多几个。 */
const HANDY_ROWS = 4;

const open = ref(false);
const page = ref<"roles" | "models">("roles");
/** 顶栏换成了搜索框。 */
const finding = ref(false);
const query = ref("");
const triggerRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const pagesWrapRef = ref<HTMLElement | null>(null);
const bodyRef = ref<HTMLElement | null>(null);
const pageBodyRef = ref<HTMLElement | null>(null);
const popoverRef = ref<{contains(node: Node): boolean} | null>(null);
/** 垫在整张浮层下面的画布，交给思考控件画。 */
const auraRef = ref<HTMLCanvasElement | null>(null);
const skyRef = ref<InstanceType<typeof AgentThinkingSky> | null>(null);
const width = ref(PANEL_WIDTH);
const noteId = useId();
const plateLeft = ref(0);
const plateWidth = ref(0);
const plateAnimated = ref(false);
let switchingReady = false;
let pagesObserver: ResizeObserver | null = null;

const models = computed(() => props.models.filter((model) => model.key !== FOLLOW_KEY));
const pages = computed(() => [
    {label: t("composer.model.roles"), value: "roles", iconClass: "i-lucide-users-round"},
    {label: t("composer.model.models"), value: "models", iconClass: "i-lucide-layout-grid", count: models.value.length},
]);
const roleSections = computed(() => [
    {id: "gradient", name: t("composer.model.byUse"), roles: props.roles.filter((role) => role.axis === "gradient")},
    {id: "specialist", name: t("composer.model.specialist"), roles: props.roles.filter((role) => role.axis === "specialist")},
].filter((section) => section.roles.length > 0));
const follow = computed(() => props.models.find((model) => model.key === FOLLOW_KEY) ?? null);
const defaultRole = computed(() => props.roles.find((role) => role.isDefault === true) ?? null);
/** 跟随默认时，算选中的就是默认那个角色。 */
const currentRole = computed(() => (props.modelKey === FOLLOW_KEY ? defaultRole.value : props.roles.find((role) => role.key === props.modelKey) ?? null));
/** 已经换走了：给一步回默认的按钮。 */
const awayFromDefault = computed(() => follow.value !== null && follow.value.locked === undefined && props.modelKey !== FOLLOW_KEY && (currentRole.value === null || currentRole.value !== defaultRole.value));
const currentModel = computed(() => props.models.find((model) => model.key === props.modelKey) ?? null);

function levelLabel(level: string): string {
    const key = THINKING_LEVEL_KEYS[level];
    return key === undefined ? level : t(key);
}
const selectedName = computed(() => currentRole.value?.name ?? currentModel.value?.label ?? props.modelKey ?? t("composer.model.none"));
/** 选的是角色或跟随默认时，实际用的模型另写一段；选的就是模型时不重复。 */
const usedModel = computed(() => (currentRole.value !== null || props.modelKey === FOLLOW_KEY ? props.effectiveModel : null));

// ─── 头部：当前选择 ──────────────────────────────────────────────────────

const ROLE_FALLBACK_ICON: ComposerIcon = {kind: "class", name: "i-lucide-sparkles"};
function groupOf(model: ComposerModelView | null): ComposerGroupView | null {
    if (model === null || model.groupId === undefined) return null;
    return props.groups.find((group) => group.id === model.groupId) ?? null;
}
/** 头部与触发器画的服务商图标：选了角色画它绑定的模型的；选了模型画它所在组的。 */
const currentModelIcon = computed<ComposerIcon | null>(() => currentRole.value?.modelIcon ?? groupOf(currentModel.value)?.icon ?? null);
const currentRoleIcon = computed<ComposerIcon | null>(() => (currentRole.value === null ? null : currentRole.value.icon ?? ROLE_FALLBACK_ICON));

// ─── 思考档 ──────────────────────────────────────────────────────────────

const effortView = computed(() => effortViewOf({effort: props.effort ?? undefined, thinkingLevels: [...props.thinkingLevels], thinking: props.thinking}));
/** 用户刚选、还没写出去的档：控件立刻跟手；写出去、宿主的值跟上之后撤掉。 */
const pending = ref<string | null>(null);
const shown = computed(() => pending.value ?? effortView.value.value);
/** 跟随来的当前档只画细框；用户刚选的不算。 */
const inherited = computed(() => pending.value === null && (effortView.value.source === "role" || effortView.value.source === "model"));
const effortKeys = computed(() => [...(effortView.value.canOff ? ["off"] : []), ...effortView.value.levels]);
/** 浮层外框与选中行跟着染多少星辉；低档、不能思考时没有。 */
const mood = computed(() => (effortView.value.kind === "levels" && (shown.value === "high" || shown.value === "xhigh" || shown.value === "max") ? shown.value : undefined));
const effortText = computed(() => (shown.value === null ? null : levelLabel(shown.value)));
/** 右侧小格里的短话，与它的全文（悬停、读屏）。 */
const effortNote = computed<{short: string; full: string} | null>(() => {
    const view = effortView.value;
    if (view.kind !== "levels") return null;
    if (inherited.value) {
        const name = view.follow?.name ?? currentRole.value?.name ?? "";
        return view.source === "role"
            ? {short: t("composer.model.followShort", {name}), full: t("composer.model.followRole", {name})}
            : {short: t("composer.model.followModelShort"), full: t("composer.model.followModel")};
    }
    return view.value === null && view.source === null ? {short: t("composer.model.followModelShort"), full: t("composer.model.effortProviderDefault")} : null;
});
/** 默认是哪一档：跟随着时就是现在这一档。 */
const homeLevel = computed(() => (inherited.value ? effortView.value.value : effortView.value.follow?.value ?? null));
const resetLabel = computed(() => {
    const view = effortView.value;
    if (view.kind !== "levels" || view.source !== "session" || view.follow === null || view.follow === undefined) return null;
    return view.follow.source === "role" ? t("composer.model.useRole", {name: view.follow.name ?? ""}) : t("composer.model.useModel");
});

/**
 * 选档立刻显示、停 200 毫秒才写：方向键连按时每一档都写一次设置，多次写入的先后没有保证，停下时可能落在中间那一档。
 * 跟随来的当前档被再次选中也要写（钉成明确选择），所以不按“值没变就不发”过滤。
 */
const THINKING_SETTLE_MS = 200;
/** 写出去之后等宿主回写的上限：写失败时放手，别让控件停在没生效的档上。 */
const THINKING_RELEASE_MS = 1500;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
function clearTimers(): void {
    if (settleTimer !== null) clearTimeout(settleTimer);
    if (releaseTimer !== null) clearTimeout(releaseTimer);
    settleTimer = null;
    releaseTimer = null;
}
/** 窗口内的选择立刻写出去（卸载、换角色或模型之前调：后到的动作不能排在它前面）。 */
function flushPending(): void {
    if (settleTimer === null || pending.value === null) return;
    clearTimeout(settleTimer);
    settleTimer = null;
    writePending(pending.value);
}
/** 取消还没写出去的选择（用户随后点了“用默认”：最后一个动作赢）。 */
function cancelPending(): void {
    clearTimers();
    pending.value = null;
}
function writePending(value: string): void {
    emit("select-thinking", value);
    // 上一次写出去留下的放手计时器要换掉：它到点会把新的 pending 清掉，控件在宿主回写之前跳回旧档。
    if (releaseTimer !== null) clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
        releaseTimer = null;
        pending.value = null;
    }, THINKING_RELEASE_MS);
}
function onEffort(value: string): void {
    pending.value = value;
    // 新的选择开始：上一次的放手计时器作废，宿主回写或新一轮的放手由这一次接管。
    if (releaseTimer !== null) clearTimeout(releaseTimer);
    releaseTimer = null;
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
        settleTimer = null;
        writePending(value);
    }, THINKING_SETTLE_MS);
}
function onReset(): void {
    cancelPending();
    skyRef.value?.celebrate();
    emit("reset-thinking");
    // “还原”随后就没了，焦点留在滑杆上，不掉到页面上。
    panelRef.value?.querySelector<HTMLElement>("[data-model-picker-thinking]")?.focus();
}
watch(() => [effortView.value.value, effortView.value.source], () => {
    if (pending.value !== null && effortView.value.source === "session" && effortView.value.value === pending.value && settleTimer === null) {
        pending.value = null;
        if (releaseTimer !== null) clearTimeout(releaseTimer);
        releaseTimer = null;
    }
});

const triggerText = computed(() => [selectedName.value, usedModel.value, effortText.value].filter((part) => part !== null).join(" · "));

// ─── 全部模型：常用的几个、按服务商分组 ──────────────────────────────────

/** 打开时定下来：开着的时候标星只变星，行不增不减、不挪位。 */
const handyKeys = ref<readonly string[]>([]);
function collectHandy(): void {
    const known = new Set(models.value.map((model) => model.key));
    handyKeys.value = [...new Set([...(props.handy?.starred ?? []), ...(props.handy?.recent ?? [])])].filter((key) => known.has(key)).slice(0, HANDY_ROWS);
}
const handyModels = computed(() => handyKeys.value.flatMap((key) => models.value.find((model) => model.key === key) ?? []));
const isStarred = (key: string): boolean => props.handy?.starred.includes(key) ?? false;
const star = (key: string): void => emit("star-model", key, !isStarred(key));

const ungrouped = "";
type Section = {id: string; name: string; icon: ComposerIcon | null; unavailable: string | null; notice: NonNullable<ComposerGroupView["notice"]> | null; external: boolean; models: ComposerModelView[]};
/** 同组的排在一起；搜索按显示名、组名与 key。 */
const sections = computed<Section[]>(() => {
    const needle = query.value.trim().toLowerCase();
    const byId = new Map<string, Section>();
    for (const model of models.value) {
        const declared = groupOf(model);
        const id = model.groupId ?? model.group ?? ungrouped;
        const name = declared?.name ?? model.group ?? "";
        if (needle !== "" && ![model.label, name, model.key].some((text) => text.toLowerCase().includes(needle))) continue;
        const section = byId.get(id) ?? {id, name, icon: declared?.icon ?? null, unavailable: declared?.unavailable ?? null, notice: declared?.notice ?? null, external: declared?.origin === "external", models: []};
        section.models.push(model);
        byId.set(id, section);
    }
    // 一个模型都没有、但有话要说的组也留在原位。
    for (const group of props.groups) {
        if (group.notice === undefined || byId.has(group.id)) continue;
        if (needle !== "" && !group.name.toLowerCase().includes(needle)) continue;
        byId.set(group.id, {id: group.id, name: group.name, icon: group.icon ?? null, unavailable: group.unavailable ?? null, notice: group.notice, external: group.origin === "external", models: []});
    }
    return [...byId.values()];
});
/** 有外部 Agent 时按来路分两块，各有一个小标题；没有时只有一块、不写标题。 */
const realms = computed(() => {
    const rank = (section: Section): number => props.groups.findIndex((group) => group.id === section.id);
    const external = sections.value.filter((section) => section.external).sort((left, right) => rank(left) - rank(right));
    const own = sections.value.filter((section) => !section.external);
    if (!props.groups.some((group) => group.origin === "external")) return [{id: "all", name: null, note: null, sections: own}];
    return [
        {id: "provider", name: t("composer.model.realmProvider"), note: t("composer.model.realmProviderNote"), sections: own},
        {id: "external", name: t("composer.model.realmExternal"), note: t("composer.model.realmExternalNote"), sections: external},
    ].filter((realm) => realm.sections.length > 0);
});
/** 组开着没有：有话要说的组没有模型行，也算开着。 */
const isOpen = (section: Section): boolean => (section.notice === null ? rowsOf(section).rows.length > 0 : searching.value || !folded.value.has(section.id));
const searching = computed(() => query.value.trim() !== "");

/** 用户收起过的大段：常用与最近、两种来路。和组一样，下次打开又是全开着。 */
const HANDY_REALM = "handy";
const foldedRealms = ref<ReadonlySet<string>>(new Set());
/** 搜索时命中的一律画出来，清空后回到原来的收起状态。 */
const isRealmOpen = (id: string): boolean => searching.value || !foldedRealms.value.has(id);
function toggleRealm(id: string): void {
    // 搜索时点了看不出变化，也就不改，免得清空后莫名收起。
    if (searching.value) return;
    const next = new Set(foldedRealms.value);
    if (!next.delete(id)) next.add(id);
    foldedRealms.value = next;
}
const countOf = (list: readonly Section[]): number => list.reduce((sum, section) => sum + section.models.length, 0);
const showRoles = computed(() => page.value === "roles" && !searching.value);

/** 用户收起过的组，与点过“展开全部”的组。 */
const folded = ref<ReadonlySet<string>>(new Set());
const unfolded = ref<ReadonlySet<string>>(new Set());
function rowsOf(section: Section): {rows: ComposerModelView[]; partial: boolean} {
    if (section.notice !== null) return {rows: [], partial: false};
    if (searching.value) return {rows: section.models, partial: false};
    if (folded.value.has(section.id)) return {rows: [], partial: false};
    if (unfolded.value.has(section.id) || section.models.length <= BIG_GROUP) return {rows: section.models, partial: false};
    // 几百个的组不一次渲染完；当前模型不在前几个里时，出它附近的那几个。
    const at = section.models.findIndex((model) => model.key === props.modelKey);
    const from = at < FIRST_ROWS ? 0 : Math.min(section.models.length - FIRST_ROWS, at - FIRST_ROWS / 2);
    return {rows: section.models.slice(from, from + FIRST_ROWS), partial: true};
}
function toggleSection(section: Section): void {
    if (searching.value) return;
    const next = new Set(folded.value);
    if (!next.delete(section.id)) next.add(section.id);
    folded.value = next;
}
function showAll(section: Section): void {
    unfolded.value = new Set(unfolded.value).add(section.id);
}

/** 窗口大小按习惯写：1M、200K。 */
const windowText = (tokens: number): string => (tokens >= 1_000_000 ? `${String(Math.round(tokens / 100_000) / 10)}M` : `${String(Math.round(tokens / 1000))}K`);
/** 行尾的窗口与单价；都不知道时没有。 */
function factsOf(model: ComposerModelView): string {
    const window = model.contextWindow === undefined || model.contextWindow === null ? null : windowText(model.contextWindow);
    const price = model.priceText !== undefined ? model.priceText : model.price === undefined || model.price === null ? null : `$${String(model.price.input)} / $${String(model.price.output)}`;
    return [window, price].filter((part) => part !== null).join(" · ");
}

function selectRole(role: ComposerRoleView): void {
    if (role.locked !== undefined) return;
    // 选了角色通常还要看绑定的是谁、调思考档，面板不关。
    flushPending();
    emit("select-model", role.isDefault === true && follow.value !== null ? FOLLOW_KEY : role.key);
}
function backToDefault(): void {
    flushPending();
    emit("select-model", FOLLOW_KEY);
    // 按钮随后就没了，焦点落到面板上。
    panelRef.value?.focus();
}

/** 用不了的原因：自己的，或整组的。 */
const reasonOf = (model: ComposerModelView): string | null => model.unavailable ?? groupOf(model)?.unavailable ?? model.locked ?? null;
const isLocked = (model: ComposerModelView): boolean => model.locked !== undefined && reasonOf(model) === model.locked;

function selectModel(model: ComposerModelView): void {
    if (reasonOf(model) !== null) return;
    flushPending();
    emit("select-model", model.key);
    // 宿主可能把这次选择变成“换模型接着聊”：等它的数据到了再决定关不关，免得浮层先收起又弹出来。
    void nextTick(() => {
        if (props.handoff === null) close();
    });
}

function close(): void {
    if (!open.value) return;
    open.value = false;
    triggerRef.value?.focus();
}

function toggle(): void {
    if (open.value) {
        if (props.handoff !== null) dismissHandoff();
        else close();
        return;
    }
    if (props.disabled) return;
    show();
}
function measure(): void {
    width.value = Math.max(MIN_WIDTH, Math.min(PANEL_WIDTH, props.anchor?.getBoundingClientRect().width ?? PANEL_WIDTH));
}
function show(): void {
    measure();
    query.value = "";
    finding.value = false;
    // 角色一个都换不过去时，开在有得选的那一页。
    page.value = props.roles.length > 0 && props.roles.every((role) => role.locked !== undefined) ? "models" : "roles";
    managing.value = false;
    folded.value = new Set();
    unfolded.value = new Set();
    foldedRealms.value = new Set();
    collectHandy();
    open.value = true;
    // 面板传送到 body，焦点进去之后 Tab 才在面板里走。
    void nextTick(() => {
        // 有等批准的事时输入框原本让位，和这张浮层同一拍才露出来：上面那次量到的是 0。
        measure();
        panelRef.value?.focus();
    });
}

/** Tab 走出面板就关：面板传送在 body 上，焦点走出去之后再也回不来。 */
function onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next === null || panelRef.value?.contains(next) || triggerRef.value?.contains(next)) return;
    if (props.handoff !== null) dismissHandoff(false);
    else open.value = false;
}

/** `/model 参数`：参数填进搜索；没有参数时打开角色页，或指定的那一页。 */
function openPicker(search = "", at: "roles" | "models" | null = search === "" ? null : "models"): void {
    if (props.disabled) return;
    if (!open.value) toggle();
    if (at !== null) page.value = at;
    if (search === "") closeSearch();
    else startSearch(search);
}

// ─── 搜索：顶栏原地换成输入框 ──────────────────────────────────────────

const searchInput = (): HTMLInputElement | null => panelRef.value?.querySelector<HTMLInputElement>("input[data-model-picker-search], [data-model-picker-search] input") ?? null;
function startSearch(text = ""): void {
    finding.value = true;
    query.value = text;
    void nextTick(() => {
        const input = searchInput();
        input?.focus();
        input?.setSelectionRange(text.length, text.length);
    });
}
function closeSearch(): void {
    finding.value = false;
    query.value = "";
}
/** 收起搜索后焦点回到面板；清空搜索则留在输入框里接着打。 */
function leaveSearch(): void {
    closeSearch();
    panelRef.value?.focus();
}
function clearSearch(): void {
    query.value = "";
    searchInput()?.focus();
}
function onEscape(): void {
    if (props.handoff !== null) dismissHandoff();
    else if (managing.value) closeManage();
    else if (finding.value) leaveSearch();
    else close();
}

// ─── 管理：只有一处时直接去；另有外部 Agent 时先问去哪一处 ────────────────

const managing = ref(false);
const manageRef = ref<HTMLElement | null>(null);
const manageButton = (): HTMLElement | null => panelRef.value?.querySelector<HTMLElement>("[data-model-picker-manage]") ?? null;
function onManage(): void {
    if (!props.canManageExternal) {
        goManage("manage");
        return;
    }
    managing.value = !managing.value;
    if (managing.value) void nextTick(() => manageRef.value?.querySelector<HTMLElement>("button")?.focus());
}
function closeManage(): void {
    managing.value = false;
    manageButton()?.focus();
}
function goManage(to: "manage" | "manage-external"): void {
    if (to === "manage") emit("manage");
    else emit("manage-external");
    managing.value = false;
    close();
}
/** 小菜单里只认上下键；别的键不漏给列表，免得打字变成搜索。 */
function onManageKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" || event.key === "Tab" || event.key === "Enter" || event.key === " ") return;
    event.stopPropagation();
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(manageRef.value?.querySelectorAll<HTMLElement>("button") ?? [])];
    const at = items.indexOf(event.target as HTMLElement);
    items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
}
function onManageFocusout(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next !== null && !manageRef.value?.contains(next) && next !== manageButton()) managing.value = false;
}

defineExpose({openPicker});

// ─── 换模型接着聊：同一张浮层翻一页 ───────────────────────────────────────

const handoffRef = ref<InstanceType<typeof AgentModelHandoff> | null>(null);
const handoffBusy = computed(() => props.handoff?.step.kind === "moving" || props.handoff?.step.kind === "settling");
/** 点了“返回选单”：这一页收走之后浮层留着。别的收法（换好了、排上队、去处理）浮层一起关。 */
let returning = false;
function onHandoffChoice(choice: ComposerHandoffChoice): void {
    returning = choice === "back";
    emit("handoff", choice);
}
/** Esc、点外面、再点触发器：等于不换。交接途中不理，免得以为关掉就取消了；要停只有“取消”那一个按钮。 */
function dismissHandoff(refocus = true): void {
    if (handoffBusy.value) return;
    returning = false;
    if (refocus) close();
    else open.value = false;
    emit("handoff", "back");
}
watch(() => props.handoff, (now, before) => {
    if (now === null) {
        if (before === undefined || before === null) return;
        if (returning) void nextTick(() => panelRef.value?.focus());
        else close();
        returning = false;
        return;
    }
    if (!open.value) show();
    // 换了一步，原来的按钮随之卸载：焦点放到新一步最稳妥的那个上，不掉到页面上。
    if (now.step.kind !== before?.step.kind) void nextTick(() => handoffRef.value?.focusMain());
}, {immediate: true});

// ─── 键盘：行与组头、搜索框在同一条方向键序列里 ────────────────────────────

/** 能用方向键走到的元素，按页面顺序：搜索框、组头、行；没画出来的行不在 DOM 里，自然不在序列中。 */
function navigables(): HTMLElement[] {
    const input = searchInput();
    return [...(input === null ? [] : [input]), ...(bodyRef.value?.querySelectorAll<HTMLElement>("[data-roving]:not(:disabled)") ?? [])];
}
function onPanelKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (props.handoff !== null || target === null || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const typing = target.matches("input");
    // 打开面板直接打字就是搜索；空格留给按钮。
    if (!typing && event.key.length === 1 && event.key !== " ") {
        event.preventDefault();
        startSearch(query.value + event.key);
        return;
    }
    // 行与它左边的星：左右键来回。
    const row = target.closest<HTMLElement>("[data-model-row]");
    if (row !== null && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        row.querySelector<HTMLElement>(event.key === "ArrowLeft" ? "[data-model-picker-star]" : "[data-model-picker-model]")?.focus();
        return;
    }
    // 搜索框里只认上下键：Home、End 是移动光标。
    if (typing && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = navigables();
    const from = target === panelRef.value ? -1 : items.indexOf(target.matches("[data-model-picker-star]") ? row?.querySelector<HTMLElement>("[data-model-picker-model]") ?? target : target);
    if (from < 0 && target !== panelRef.value) return;
    let to = from;
    if (event.key === "ArrowDown") to = from < 0 ? Math.max(0, items.findIndex((item) => item.getAttribute("aria-current") === "true")) : Math.min(items.length - 1, from + 1);
    else if (event.key === "ArrowUp") to = from < 0 ? items.length - 1 : Math.max(0, from - 1);
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = items.length - 1;
    else return;
    event.preventDefault();
    items[to]?.focus();
}

/** 焦点在行上、行被收起（搜索清空后回到默认的收起状态）时，焦点落到那一组的组头；整段都收着就落到段头，不掉到页面上。 */
let lastGroup: string | null = null;
let lastRealm: string | null = null;
function onBodyFocusin(event: FocusEvent): void {
    const target = event.target as HTMLElement | null;
    const group = target?.closest<HTMLElement>("[data-group]")?.dataset.group;
    if (group !== undefined) lastGroup = group;
    lastRealm = target?.closest<HTMLElement>("[data-model-picker-realm]")?.dataset.modelPickerRealm ?? lastRealm;
}
watch(query, () => {
    void nextTick(() => {
        const panel = panelRef.value;
        if (!open.value || panel === null || panel.contains(document.activeElement)) return;
        const heads = [...(bodyRef.value?.querySelectorAll<HTMLElement>("[data-group-head], [data-model-picker-realm-head]") ?? [])];
        const head = heads.find((item) => item.dataset.groupHead !== undefined && item.dataset.groupHead === lastGroup) ?? heads.find((item) => item.dataset.modelPickerRealmHead !== undefined && item.dataset.modelPickerRealmHead === lastRealm);
        (head ?? panel).focus();
    });
});

/** 模型库里当前模型滚进可见（没有就不动）。 */
function revealCurrentModel(): void {
    (bodyRef.value?.querySelector("[data-model-picker-model][aria-current='true']") as HTMLElement | null)?.scrollIntoView?.({block: "nearest"});
}

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * 量顶栏选中页签的未缩放布局盒（`offsetLeft` / `offsetWidth`），避免浮层入场 `scale(0.96)` 或按下缩放时 `getBoundingClientRect` 读偏；
 * 无布局引擎的测试环境下宽度为 0，自动回退到 `ViewSwitch` 自身的静态选中片。
 */
function syncPagePlate(animate: boolean): void {
    const wrap = pagesWrapRef.value;
    const active = wrap?.querySelector<HTMLElement>("[role='radio'][aria-checked='true']") ?? null;
    if (wrap === null || active === null || active.offsetWidth <= 0) {
        plateWidth.value = 0;
        plateAnimated.value = false;
        return;
    }
    const parentOffset = active.offsetParent === wrap ? 0 : (active.offsetParent as HTMLElement | null)?.offsetLeft ?? 0;
    plateAnimated.value = animate && !prefersReducedMotion();
    plateLeft.value = parentOffset + active.offsetLeft;
    plateWidth.value = active.offsetWidth;
}

watch(pagesWrapRef, (wrap, prev) => {
    if (prev !== null) pagesObserver?.unobserve(prev);
    if (wrap !== null && typeof ResizeObserver === "function") {
        pagesObserver ??= new ResizeObserver(() => syncPagePlate(false));
        pagesObserver.observe(wrap);
    }
    syncPagePlate(false);
}, {flush: "post"});

watch(finding, (isFinding) => {
    if (!isFinding) syncPagePlate(false);
}, {flush: "post"});

watch(page, (value, previous) => {
    if (!open.value || panelRef.value === null) return;
    syncPagePlate(switchingReady && !finding.value);
    if (!searching.value && bodyRef.value !== null) bodyRef.value.scrollTop = 0;
    if (value === "models") revealCurrentModel();
    if (!switchingReady || searching.value || value === previous || prefersReducedMotion()) return;
    if (pageBodyRef.value !== null) {
        playContentEnter(pageBodyRef.value, {x: value === "models" ? 1 : -1, distance: 6});
    }
}, {flush: "post"});

// 浮层第一次打开时面板晚于打开那一拍才挂上（nb-ui 的 AnchoredPopover.md），挂上时完成初始定位再放开切页动效（首次显示不播入场）。
watch(panelRef, (panel) => {
    if (panel === null || !open.value) {
        switchingReady = false;
        return;
    }
    if (props.handoff !== null) handoffRef.value?.focusMain();
    else (searchInput() ?? panel).focus();
    if (page.value === "models") revealCurrentModel();
    syncPagePlate(false);
    switchingReady = true;
}, {flush: "post"});

function onDocumentPointerDown(event: PointerEvent): void {
    const target = event.target as Node | null;
    if (managing.value && target !== null && !manageRef.value?.contains(target) && !manageButton()?.contains(target)) managing.value = false;
    if (target === null || popoverRef.value?.contains(target) === true || triggerRef.value?.contains(target) === true) return;
    if (props.handoff !== null) dismissHandoff(false);
    else open.value = false;
}

watch(open, (value) => {
    if (value) document.addEventListener("pointerdown", onDocumentPointerDown, true);
    else {
        switchingReady = false;
        plateAnimated.value = false;
        document.removeEventListener("pointerdown", onDocumentPointerDown, true);
    }
});
watch(() => props.disabled, (disabled) => {
    // 交接时宿主会停用换模型，这一页还要留着。
    if (disabled && props.handoff === null) open.value = false;
});
onBeforeUnmount(() => {
    pagesObserver?.disconnect();
    pagesObserver = null;
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
    // 窗口内选的档不丢：输入框随会话卸载时也照样写出去。
    flushPending();
    clearTimers();
});
</script>

<template>
    <button
        ref="triggerRef"
        type="button"
        class="acv-role-picker__trigger"
        :data-fault-tone="props.faultTone ?? undefined"
        :disabled="props.disabled"
        :title="triggerText"
        :aria-expanded="open"
        aria-haspopup="dialog"
        v-bind="$attrs"
        data-model-picker
        @click="toggle"
    >
        <span v-if="props.faultTone !== null" class="acv-role-picker__fault-dot" data-model-picker-fault-dot aria-hidden="true" />
        <AgentIcon v-if="currentRoleIcon !== null" :icon="currentRoleIcon" :size="12" class="acv-role-picker__ticon" />
        <span class="acv-role-picker__text">
            <!-- 选了角色：角色名 · 服务商图标 实际用的模型；选了模型或跟随默认：服务商图标 名字 · 实际用的模型。 -->
            <AgentIcon v-if="currentRole === null" :icon="currentModelIcon" :size="12" class="acv-role-picker__ticon" />
            <span class="acv-role-picker__name">{{ selectedName }}</span>
            <template v-if="usedModel !== null"> · </template>
            <AgentIcon v-if="currentRole !== null && usedModel !== null" :icon="currentModelIcon" :size="12" class="acv-role-picker__ticon" />
            <span v-if="usedModel !== null" class="acv-role-picker__used">{{ usedModel }}</span>
        </span>
        <span v-if="effortText !== null" class="acv-role-picker__level" :class="{'is-following': inherited}">· {{ effortText }}</span>
        <span class="i-lucide-chevron-down acv-role-picker__chevron" aria-hidden="true" />
    </button>
    <AnchoredPopover ref="popoverRef" :open="open" :anchor="props.anchor ?? triggerRef" side="top" align="end" :side-offset="6" solid>
        <div
            ref="panelRef"
            class="acv-role-picker"
            :style="{width: `${String(width)}px`}"
            role="dialog"
            :aria-label="props.handoff === null ? t('composer.model.title') : t('composer.handoff.title')"
            tabindex="-1"
            :class="{'is-handoff': props.handoff !== null}"
            :data-sky-mood="props.handoff === null ? mood : undefined"
            :data-sky-lush="props.thinkingLush ? '' : undefined"
            data-model-picker-panel
            @keydown.esc.stop.prevent="onEscape"
            @keydown="onPanelKeydown"
            @focusout="onFocusOut"
        >
            <AgentModelHandoff v-if="props.handoff !== null" ref="handoffRef" :handoff="props.handoff" @choose="onHandoffChoice" />
            <!-- 选单藏起来、不卸载：返回时还在原来那一页、那个滚动位置，没写出去的思考档也不丢。 -->
            <div v-show="props.handoff === null" class="acv-role-picker__menu-page">
            <canvas ref="auraRef" class="acv-role-picker__aura" aria-hidden="true" />
            <div class="acv-role-picker__top">
                <template v-if="finding">
                    <Input v-model="query" size="sm" icon-class="i-lucide-search" :placeholder="t('composer.model.search')" :aria-label="t('composer.model.search')" class="acv-role-picker__search" data-model-picker-search />
                    <IconButton size="sm" icon-class="i-lucide-x" :title="t('composer.model.searchClose')" :aria-label="t('composer.model.searchClose')" data-model-picker-search-close @click="leaveSearch" />
                </template>
                <template v-else>
                    <div ref="pagesWrapRef" class="acv-role-picker__pages" :class="{'has-plate': plateWidth > 0}">
                        <span
                            v-show="plateWidth > 0"
                            class="acv-role-picker__page-plate nb-ui-plate"
                            :class="{'is-animated': plateAnimated}"
                            :style="{width: `${String(plateWidth)}px`, transform: `translate3d(${String(plateLeft)}px, 0, 0)`}"
                            data-model-picker-page-plate
                            aria-hidden="true"
                        />
                        <ViewSwitch
                            v-model="page"
                            :options="pages"
                            size="sm"
                            :aria-label="t('composer.model.title')"
                            active-item-class="acv-role-picker__page-active"
                            data-model-picker-pages
                        />
                    </div>
                    <button type="button" class="acv-role-picker__find" :title="t('composer.model.search')" :aria-label="t('composer.model.search')" data-model-picker-search-open @click="startSearch()">
                        <span class="i-lucide-search acv-role-picker__icon" aria-hidden="true" /><span class="acv-role-picker__word">{{ t("composer.model.searchOpen") }}</span>
                    </button>
                    <button v-if="props.canManage" type="button" class="acv-role-picker__find" :title="t('composer.model.manage')" :aria-label="t('composer.model.manage')" :aria-haspopup="props.canManageExternal ? 'menu' : undefined" :aria-expanded="props.canManageExternal ? managing : undefined" data-model-picker-manage @click="onManage">
                        <span class="i-lucide-settings-2 acv-role-picker__icon" aria-hidden="true" /><span class="acv-role-picker__word">{{ t("composer.model.manageShort") }}</span>
                    </button>
                    <Transition name="acv-role-picker-menu">
                        <div v-if="managing" ref="manageRef" class="acv-role-picker__menu nb-ui-popover-surface nb-ui-popover-surface--solid nb-ui-menu-surface" role="menu" :aria-label="t('composer.model.manage')" data-model-picker-manage-menu @keydown="onManageKeydown" @focusout="onManageFocusout">
                            <button type="button" role="menuitem" class="acv-role-picker__menu-item nb-ui-menu-item" data-model-picker-manage-models @click="goManage('manage')">
                                <span class="i-lucide-sliders-horizontal acv-role-picker__icon" aria-hidden="true" />{{ t("composer.model.manage") }}
                            </button>
                            <button type="button" role="menuitem" class="acv-role-picker__menu-item nb-ui-menu-item" data-model-picker-manage-external @click="goManage('manage-external')">
                                <span class="i-lucide-plug acv-role-picker__icon" aria-hidden="true" />{{ t("composer.model.manageExternal") }}
                            </button>
                        </div>
                    </Transition>
                </template>
            </div>
            <div ref="bodyRef" class="acv-role-picker__body" @focusin="onBodyFocusin">
                <div ref="pageBodyRef" class="acv-role-picker__page" :data-model-picker-view="searching ? 'search' : page">
                <template v-if="showRoles">
                    <section v-for="(section, at) in roleSections" :key="section.id" class="acv-role-picker__section">
                        <div class="acv-role-picker__caption">
                            <span>{{ section.name }}</span>
                            <button v-if="at === 0 && awayFromDefault" type="button" class="acv-role-picker__link" data-model-picker-default @click="backToDefault">
                                <span class="i-lucide-rotate-ccw acv-role-picker__icon" aria-hidden="true" />{{ t("composer.model.backToDefault") }}
                            </button>
                        </div>
                        <button
                            v-for="role in section.roles"
                            :key="role.key"
                            type="button"
                            class="acv-role-picker__row acv-role-picker__role"
                            :class="{'is-active': role === currentRole, 'is-locked': role.locked !== undefined}"
                            :disabled="role.locked !== undefined"
                            :aria-current="role === currentRole ? 'true' : undefined"
                            :data-model-picker-role="role.key"
                            data-roving
                            @click="selectRole(role)"
                        >
                            <span class="acv-role-picker__badge"><AgentIcon :icon="role.icon ?? ROLE_FALLBACK_ICON" :size="15" /></span>
                            <span class="acv-role-picker__main">
                                <span class="acv-role-picker__line">
                                    <span class="acv-role-picker__role-name">{{ role.name }}</span>
                                    <span v-if="role.isDefault" class="acv-role-picker__tag">{{ t("composer.model.default") }}</span>
                                    <span class="acv-role-picker__bound">
                                        <template v-if="role.modelLabel !== null">
                                            <AgentIcon :icon="role.modelIcon ?? null" :size="13" />
                                            <span class="acv-role-picker__bound-model" :title="role.modelLabel">{{ role.modelLabel }}</span>
                                            <span v-if="role.effort !== undefined && role.effort !== null" class="acv-role-picker__fixed">· {{ levelLabel(role.effort) }}</span>
                                        </template>
                                        <span v-else class="is-problem">{{ t("composer.model.unbound") }}</span>
                                    </span>
                                </span>
                                <span v-if="role.locked !== undefined" class="acv-role-picker__sub">{{ role.locked }}</span>
                                <span v-else-if="role.unavailable !== undefined && role.modelLabel !== null" class="acv-role-picker__sub is-problem" :title="role.unavailable">{{ role.unavailable }}</span>
                                <span v-else-if="role.description !== undefined" class="acv-role-picker__sub" :title="role.description">{{ role.description }}</span>
                            </span>
                            <span class="acv-role-picker__check" :class="{'i-lucide-check': role === currentRole}" aria-hidden="true" />
                        </button>
                    </section>
                </template>
                <template v-else>
                    <div v-if="searching && sections.length === 0" class="acv-role-picker__empty">
                        <span>{{ t("composer.model.noMatch") }}</span>
                        <button type="button" class="acv-role-picker__link" data-model-picker-search-clear @click="clearSearch">{{ t("composer.model.searchClear") }}</button>
                    </div>
                    <section v-if="!searching && (handyModels.length > 0 || awayFromDefault)" class="acv-role-picker__section" data-model-picker-handy>
                        <div class="acv-role-picker__caption" :class="{'has-head': handyModels.length > 0}">
                            <button
                                v-if="handyModels.length > 0"
                                type="button"
                                class="acv-role-picker__realm-head"
                                :aria-expanded="isRealmOpen(HANDY_REALM)"
                                :aria-label="t('composer.model.groupLabel', {name: t('composer.model.handy'), count: handyModels.length})"
                                :data-model-picker-realm-head="HANDY_REALM"
                                data-roving
                                @click="toggleRealm(HANDY_REALM)"
                            >
                                <span class="i-lucide-chevron-right acv-role-picker__chev" :class="{'is-open': isRealmOpen(HANDY_REALM)}" aria-hidden="true" />
                                <span class="acv-role-picker__realm-name">{{ t("composer.model.handy") }}</span>
                                <span class="acv-role-picker__count">{{ handyModels.length }}</span>
                            </button>
                            <span v-else>{{ t("composer.model.providers") }}</span>
                            <button v-if="awayFromDefault" type="button" class="acv-role-picker__link" data-model-picker-default @click="backToDefault">
                                <span class="i-lucide-rotate-ccw acv-role-picker__icon" aria-hidden="true" />{{ t("composer.model.backToDefault") }}
                            </button>
                        </div>
                        <AgentModelRow
                            v-for="model in isRealmOpen(HANDY_REALM) ? handyModels : []"
                            :key="model.key"
                            :model="model"
                            :facts="factsOf(model)"
                            :reason="reasonOf(model)"
                            :locked="isLocked(model)"
                            :group="groupOf(model)"
                            :active="model.key === props.modelKey"
                            :starred="isStarred(model.key)"
                            :can-star="props.handy !== null"
                            :show-image-support="props.showImageSupport"
                            card
                            @select="selectModel(model)"
                            @star="star(model.key)"
                        />
                    </section>
                    <div v-for="realm in realms" :key="realm.id" class="acv-role-picker__realm" :data-model-picker-realm="realm.id">
                    <button
                        v-if="realm.name !== null"
                        type="button"
                        class="acv-role-picker__realm-head"
                        :aria-expanded="isRealmOpen(realm.id)"
                        :aria-label="countOf(realm.sections) === 0 ? realm.name : t('composer.model.groupLabel', {name: realm.name, count: countOf(realm.sections)})"
                        :data-model-picker-realm-head="realm.id"
                        data-roving
                        @click="toggleRealm(realm.id)"
                    >
                        <span class="i-lucide-chevron-right acv-role-picker__chev" :class="{'is-open': isRealmOpen(realm.id)}" aria-hidden="true" />
                        <span class="acv-role-picker__realm-name">{{ realm.name }}</span>
                        <span v-if="countOf(realm.sections) > 0" class="acv-role-picker__count">{{ countOf(realm.sections) }}</span>
                        <span class="acv-role-picker__realm-note">{{ realm.note }}</span>
                    </button>
                    <section v-for="section in isRealmOpen(realm.id) ? realm.sections : []" :key="section.id" class="acv-role-picker__section" :data-group="section.id">
                        <button
                            type="button"
                            class="acv-role-picker__group-head"
                            :aria-expanded="isOpen(section)"
                            :aria-label="section.models.length === 0 ? section.name : t('composer.model.groupLabel', {name: section.name === '' ? t('composer.model.unusedGroup') : section.name, count: section.models.length})"
                            :data-group-head="section.id"
                            data-roving
                            @click="toggleSection(section)"
                        >
                            <span class="i-lucide-chevron-right acv-role-picker__chev" :class="{'is-open': isOpen(section)}" aria-hidden="true" />
                            <AgentIcon :icon="section.icon ?? (section.name === '' ? null : {kind: 'initial', text: Array.from(section.name)[0] ?? '?'})" :size="14" />
                            <span class="acv-role-picker__group-name">{{ section.name === "" ? t("composer.model.unusedGroup") : section.name }}</span>
                            <span v-if="section.models.length > 0" class="acv-role-picker__count">{{ section.models.length }}</span>
                            <span v-if="section.unavailable !== null" class="acv-role-picker__group-reason is-problem" :title="section.unavailable">{{ section.unavailable }}</span>
                        </button>
                        <div v-if="section.notice !== null && isOpen(section)" class="acv-role-picker__notice" :data-model-picker-notice="section.id">
                            <span class="acv-role-picker__notice-text" :class="{'is-problem': section.notice.tone === 'warning'}">{{ section.notice.text }}</span>
                            <button
                                v-if="section.notice.action !== undefined"
                                type="button"
                                class="acv-role-picker__link"
                                :data-model-picker-group-act="section.notice.action.id"
                                data-roving
                                @click="emit('group-act', section.id, section.notice.action.id)"
                            >{{ section.notice.action.label }}</button>
                        </div>
                        <AgentModelRow
                            v-for="model in rowsOf(section).rows"
                            :key="model.key"
                            :model="model"
                            :facts="factsOf(model)"
                            :reason="reasonOf(model)"
                            :locked="isLocked(model)"
                            :group="groupOf(model)"
                            :active="model.key === props.modelKey"
                            :starred="isStarred(model.key)"
                            :can-star="props.handy !== null"
                            :show-image-support="props.showImageSupport"
                            @select="selectModel(model)"
                            @star="star(model.key)"
                        />
                        <button
                            v-if="rowsOf(section).partial"
                            type="button"
                            class="acv-role-picker__link acv-role-picker__show-all"
                            data-roving
                            data-model-picker-show-all
                            @click="showAll(section)"
                        >{{ t("composer.model.showAll", {count: section.models.length}) }}</button>
                    </section>
                    </div>
                </template>
                </div>
            </div>
            <div v-if="effortView.kind !== 'none'" class="acv-role-picker__foot" :data-model-picker-effort="effortView.kind">
                <AgentThinkingSky
                    v-if="effortView.kind === 'levels'"
                    ref="skyRef"
                    :levels="effortKeys"
                    :value="shown"
                    :home="homeLevel"
                    :inherited="inherited"
                    :sky-style="props.thinkingStyle"
                    :lush="props.thinkingLush"
                    :active="open && props.handoff === null"
                    :aura="auraRef"
                    :describedby="noteId"
                    @select="onEffort"
                >
                    <span :id="noteId" class="acv-role-picker__note" data-model-picker-effort-note>
                        <span v-if="effortNote !== null" class="acv-role-picker__note-text" :title="effortNote.full">{{ effortNote.short }}</span>
                        <button v-else-if="resetLabel !== null" type="button" class="acv-role-picker__link" :title="resetLabel" data-model-picker-reset @click="onReset">
                            <span class="i-lucide-rotate-ccw acv-role-picker__icon" aria-hidden="true" />{{ t("composer.model.reset") }}
                        </button>
                        <span v-if="!effortView.verified" class="i-lucide-circle-help acv-role-picker__help" :title="t('composer.model.effortUnverified')" role="img" :aria-label="t('composer.model.effortUnverified')" />
                    </span>
                </AgentThinkingSky>
                <div v-else-if="effortView.kind === 'fixed'" class="acv-role-picker__plain" data-model-picker-effort-note>
                    <span class="i-lucide-brain acv-role-picker__icon" aria-hidden="true" />{{ t("composer.model.effortFixed") }}
                </div>
            </div>
            </div>
        </div>
    </AnchoredPopover>
</template>

<style scoped>
.acv-role-picker__trigger {
    display: inline-flex;
    min-width: 0;
    height: 26px;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--surface-subtle-on-paper, var(--bg-subtle)) 82%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.acv-role-picker__trigger:hover:not(:disabled),
.acv-role-picker__trigger[aria-expanded="true"] {
    background: color-mix(in srgb, var(--text-main) 9%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.acv-role-picker__trigger[data-fault-tone="warning"] {
    border-color: color-mix(in srgb, var(--status-warning) 22%, var(--border-color));
    background: color-mix(in srgb, var(--status-warning) 5%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.acv-role-picker__trigger[data-fault-tone="warning"]:hover:not(:disabled),
.acv-role-picker__trigger[data-fault-tone="warning"][aria-expanded="true"] {
    border-color: color-mix(in srgb, var(--status-warning) 36%, var(--border-color));
    background: color-mix(in srgb, var(--status-warning) 9%, var(--surface-subtle-on-paper, var(--bg-subtle)));
}

.acv-role-picker__trigger[data-fault-tone="danger"] {
    border-color: color-mix(in srgb, var(--status-danger) 22%, var(--border-color));
    background: color-mix(in srgb, var(--status-danger) 5%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.acv-role-picker__trigger[data-fault-tone="danger"]:hover:not(:disabled),
.acv-role-picker__trigger[data-fault-tone="danger"][aria-expanded="true"] {
    border-color: color-mix(in srgb, var(--status-danger) 36%, var(--border-color));
    background: color-mix(in srgb, var(--status-danger) 9%, var(--surface-subtle-on-paper, var(--bg-subtle)));
}

.acv-role-picker__fault-dot {
    flex: none;
    width: 6px;
    height: 6px;
    margin-right: 1px;
    border-radius: 50%;
    background: var(--status-warning);
}

.acv-role-picker__trigger[data-fault-tone="danger"] .acv-role-picker__fault-dot {
    background: var(--status-danger);
}

.acv-role-picker__trigger:focus-visible,
.acv-role-picker__find:focus-visible,
.acv-role-picker__link:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 1px;
}

.acv-role-picker__trigger:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

/* 一行文字（开发者在评审板 review v5 选的）：靠颜色分主次，不靠边框。 */
.acv-role-picker__trigger .acv-role-picker__text {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--text-muted);
}

.acv-role-picker__trigger .acv-role-picker__name {
    color: var(--text-secondary);
    font-weight: 400;
}

/* text-overflow 只对块级的文字容器有效，对 flex 容器本身无效：省略写在各段文字自己身上，长了各段一起收缩。 */
.acv-role-picker__trigger .acv-role-picker__name,
.acv-role-picker__trigger .acv-role-picker__used {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 角色名短、又是用户选的那个：窄时先省略实际用的模型。 */
.acv-role-picker__trigger .acv-role-picker__name {
    flex-shrink: 0;
    max-width: 8em;
}

.acv-role-picker__trigger .acv-role-picker__level {
    flex: none;
    color: var(--accent-text);
}

/* 跟随来的档不是用户明确选的：次要色，和明确选的强调色分开。 */
.acv-role-picker__trigger .acv-role-picker__level.is-following {
    color: var(--text-muted);
}

.acv-role-picker__trigger .acv-role-picker__chevron {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.acv-role-picker__ticon {
    color: var(--text-muted);
}

.acv-role-picker__icon {
    flex: none;
    width: 13px;
    height: 13px;
}

/* 省略只吃前两段（角色或模型名、实际用的模型）：档位放不下就没有意义了。 */
.acv-role-picker__text {
    min-width: 0;
    max-width: 18em;
    overflow: hidden;
    white-space: nowrap;
}

/* 外框的尺寸只在打开时定一次：切页、搜索、换模型、调思考都不改它，底舱收走的高度让给列表。 */
.acv-role-picker {
    --mood: 0%;

    position: relative;
    isolation: isolate;
    display: flex;
    height: min(504px, var(--reka-popover-content-available-height, 504px));
    flex-direction: column;
    overflow: hidden;
    /* 外框的圆角去掉描边：外框里隔着一层 `display: contents`，`inherit` 取不到它。 */
    border-radius: max(0px, calc(var(--nb-popover-radius, var(--radius-panel)) - var(--border-w)));
    outline: none;
    color: var(--text-main);
    container-type: inline-size;
    font-size: var(--text-xs);
    line-height: var(--leading-tight);
    /* 外框透出的一圈微光，画在浮层外面，不占位置。 */
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--sky-mark) calc(var(--mood) * 0.8), transparent), 0 2px 30px -3px color-mix(in srgb, var(--sky-mark) var(--mood), transparent);
    transition: box-shadow var(--motion-enter) var(--ease-layout);
}

.acv-role-picker__menu-page {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

/* 换模型的一页贴着内容高：底边由浮层的定位贴住输入框，矮下去的是上沿。 */
.acv-role-picker.is-handoff {
    height: auto;
    max-height: min(504px, var(--reka-popover-content-available-height, 504px));
}

.acv-role-picker[data-sky-mood="high"] {
    --mood: 12%;
}

.acv-role-picker[data-sky-mood="xhigh"] {
    --mood: 20%;
}

.acv-role-picker[data-sky-mood="max"] {
    --mood: 28%;
}

.acv-role-picker[data-sky-lush][data-sky-mood="high"] {
    --mood: 16%;
}

.acv-role-picker[data-sky-lush][data-sky-mood="xhigh"] {
    --mood: 32%;
}

.acv-role-picker[data-sky-lush][data-sky-mood="max"] {
    --mood: 46%;
}

/* 从下到上：气场、思考的仪器、列表与顶栏。光都在字下面，也都不接指针。 */
.acv-role-picker__aura {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}

/* 比列表高一层：“管理”的小菜单从这里垂到列表上，同一层时后画的列表会盖住它。 */
.acv-role-picker__top {
    position: relative;
    z-index: 2;
    display: flex;
    height: 44px;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 0 6px 0 8px;
}

/* 顶栏与列表之间只有一根两头化开的细线。 */
.acv-role-picker__top::after {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: 1px;
    background: linear-gradient(to right, transparent, var(--divider, var(--border-color)) 18%, var(--divider, var(--border-color)) 82%, transparent);
    content: "";
}

.acv-role-picker__search {
    min-width: 0;
    flex: 1;
}

.acv-role-picker__pages {
    position: relative;
    display: inline-flex;
    min-width: 0;
    align-items: center;
}

.acv-role-picker__pages > :deep([role="radiogroup"]) {
    position: relative;
    z-index: 1;
}

.acv-role-picker__page-plate {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 0;
    box-sizing: border-box;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    pointer-events: none;
}

.acv-role-picker__page-plate.is-animated {
    transition:
        transform var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.acv-role-picker__pages.has-plate :deep(.acv-role-picker__page-active) {
    border-color: transparent;
    background-color: transparent;
    box-shadow: none;
}

.acv-role-picker__pages.has-plate:has([role="radio"][aria-checked="true"]:hover:not(:disabled)) .acv-role-picker__page-plate {
    border-color: color-mix(in srgb, var(--text-main) 22%, transparent);
}

@media (prefers-reduced-motion: reduce) {
    .acv-role-picker__page-plate.is-animated {
        transition: none;
    }
}

.acv-role-picker__find {
    display: inline-flex;
    height: 28px;
    flex: none;
    align-items: center;
    gap: 5px;
    padding: 0 7px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    white-space: nowrap;
}

/* 搜索与管理挨着，一起靠右。 */
.acv-role-picker__find[data-model-picker-search-open] {
    margin-left: auto;
}

.acv-role-picker__find:hover {
    background: var(--overlay-item-active, var(--bg-hover));
    color: var(--text-main);
}

.acv-role-picker__menu {
    position: absolute;
    top: 38px;
    right: 6px;
    z-index: 2;
    display: flex;
    min-width: 168px;
    flex-direction: column;
    gap: 1px;
}

.acv-role-picker__menu-item > .acv-role-picker__icon {
    color: var(--text-muted);
}

.acv-role-picker__menu-item:is(:hover, :focus-visible) {
    background-color: var(--overlay-item-active);
}

.acv-role-picker-menu-enter-active,
.acv-role-picker-menu-leave-active {
    transform-origin: top right;
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.acv-role-picker-menu-enter-from,
.acv-role-picker-menu-leave-to {
    opacity: 0;
    transform: translateY(-3px);
}

@media (prefers-reduced-motion: reduce) {
    .acv-role-picker-menu-enter-active,
    .acv-role-picker-menu-leave-active {
        transition: none;
    }
}

.acv-role-picker__body {
    position: relative;
    z-index: 1;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    overflow-x: hidden;
    overflow-y: auto;
    /* 右边是滚动条的槽，一直留着：两页有没有滚动条，行都一样宽。 */
    padding: 5px 0 0 8px;
    /* 下沿没有线：行滚到底部时化进星空里。 */
    mask-image: linear-gradient(to bottom, var(--text-main) calc(100% - 10px), transparent);
    scrollbar-gutter: stable;
    scrollbar-width: thin;
}

.acv-role-picker__page {
    display: flex;
    min-width: 0;
    flex: 1 0 auto;
    flex-direction: column;
    gap: 6px;
    padding-bottom: 16px;
}

.acv-role-picker__section {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 1px;
}

.acv-role-picker__caption {
    display: flex;
    height: 26px;
    flex: none;
    align-items: center;
    justify-content: space-between;
    padding: 0 0 0 8px;
    color: var(--text-muted);
}

.acv-role-picker__realm {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 6px;
}

/* 段头整条能点；箭头与下面的组头同一条左边线，名字没有图标、字色更淡，看得出是上一级。 */
.acv-role-picker__realm-head {
    display: flex;
    width: 100%;
    min-width: 0;
    height: 28px;
    flex: 1 1 auto;
    align-items: center;
    gap: 7px;
    padding: 0 8px 0 6px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    text-align: left;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-role-picker__realm-head:hover {
    background: var(--overlay-item-active, var(--bg-hover));
    color: var(--text-main);
}

.acv-role-picker__caption.has-head {
    height: 28px;
    gap: 4px;
    padding-left: 0;
}

.acv-role-picker__realm-name {
    flex: none;
    font-weight: var(--weight-strong);
}

.acv-role-picker__realm-note {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* 与模型行同一条左边线，看得出说的是这一组。 */
.acv-role-picker__notice {
    display: flex;
    min-height: 30px;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 0 4px 0 26px;
    color: var(--text-muted);
}

.acv-role-picker__notice-text {
    min-width: 0;
    flex: 1;
}

.acv-role-picker__link {
    display: inline-flex;
    height: 24px;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 6px;
    border-radius: var(--radius-control);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.acv-role-picker__link:hover {
    background: var(--overlay-item-active, var(--bg-hover));
}

.acv-role-picker__row {
    display: flex;
    width: 100%;
    min-width: 0;
    flex: none;
    align-items: center;
    border-radius: var(--radius-button-md);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.acv-role-picker__row:hover,
.acv-role-picker__group-head:hover {
    background: var(--overlay-item-active, var(--bg-hover));
}

.acv-role-picker__row.is-active {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
}

.acv-role-picker__row.is-locked {
    cursor: not-allowed;
}

.acv-role-picker__row.is-locked:hover {
    background: transparent;
}

.acv-role-picker__row.is-locked :is(.acv-role-picker__role-name, .acv-role-picker__badge, .acv-role-picker__bound) {
    color: var(--text-muted);
}

/* 极高起选中行的一头染上星辉。 */
.acv-role-picker[data-sky-mood="xhigh"] :is(.acv-role-picker__row, .acv-model-row).is-active,
.acv-role-picker[data-sky-mood="max"] :is(.acv-role-picker__row, .acv-model-row).is-active {
    background: linear-gradient(to right, color-mix(in srgb, var(--accent-main) 11%, transparent) 50%, color-mix(in srgb, var(--sky-mark) 14%, transparent));
}

/* 贴着滚动区边缘的行，焦点环画在里面才不被裁掉。 */
.acv-role-picker__row:focus-visible,
.acv-role-picker__realm-head:focus-visible,
.acv-role-picker__group-head:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}

.acv-role-picker__role {
    height: 48px;
    gap: 10px;
    padding: 0 8px;
}

.acv-role-picker__badge {
    display: grid;
    width: 28px;
    height: 28px;
    flex: none;
    place-items: center;
    border-radius: var(--radius-button-md);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

.is-active > .acv-role-picker__badge {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-text);
}

.acv-role-picker__main {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: 2px;
}

.acv-role-picker__line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
}

/* 名字先占够，放不下时先收绑定的模型；名字自己长得离谱时也收，不把模型挤没。 */
.acv-role-picker__role-name {
    max-width: 60%;
    flex: none;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.is-active .acv-role-picker__role-name {
    color: var(--accent-text);
}

.acv-role-picker__tag {
    flex: none;
    padding: 0 5px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.is-active .acv-role-picker__tag {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-text);
}

.acv-role-picker__sub {
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-role-picker__bound {
    display: inline-flex;
    min-width: 0;
    flex: 0 1 auto;
    align-items: center;
    gap: 5px;
    margin-left: auto;
    padding-left: 6px;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.acv-role-picker__bound-model {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.acv-role-picker__fixed {
    flex: none;
    color: var(--text-muted);
}

.is-problem {
    color: var(--status-warning);
}

.acv-role-picker__check {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--accent-text);
}

.acv-role-picker__group-head {
    display: flex;
    width: 100%;
    height: 30px;
    flex: none;
    align-items: center;
    gap: 7px;
    padding: 0 8px 0 6px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-align: left;
}

.acv-role-picker__group-name {
    flex: none;
    font-weight: var(--weight-strong);
}

.acv-role-picker__chev {
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.acv-role-picker__chev.is-open {
    transform: rotate(90deg);
}

.acv-role-picker__count {
    flex: none;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.acv-role-picker__group-reason {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-role-picker__show-all {
    align-self: flex-start;
    margin: 2px 0 0 20px;
}

.acv-role-picker__empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--text-muted);
}

/* 没有分隔线，也没有底色：仪器的画布从这里往上漫进列表底下。 */
.acv-role-picker__foot {
    position: relative;
    z-index: 0;
    flex: none;
    padding: 12px 11px 13px;
}

.acv-role-picker__plain {
    display: flex;
    height: 46px;
    align-items: center;
    justify-content: center;
    gap: 6px;
    color: var(--text-muted);
}

.acv-role-picker__note {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
}

.acv-role-picker__note-text {
    overflow: hidden;
    text-overflow: ellipsis;
}

.acv-role-picker__note .acv-role-picker__link {
    padding: 0 5px;
    color: var(--sky-text);
}

.acv-role-picker__help {
    width: 14px;
    height: 14px;
    flex: none;
}

@container (max-width: 340px) {
    .acv-role-picker__role {
        gap: 8px;
        padding: 0 6px;
    }

    .acv-role-picker__find > .acv-role-picker__word,
    .acv-role-picker__fixed,
    .acv-role-picker__note .acv-role-picker__link > .acv-role-picker__icon {
        display: none;
    }
}
</style>
