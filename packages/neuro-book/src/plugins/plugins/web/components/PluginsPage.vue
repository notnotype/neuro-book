<script setup lang="ts">
/**
 * 设置窗口的插件页（同名 .md）：左右两栏。左栏列出第三方与内置插件并放检查更新、全部更新与安装入口，右栏是所选插件的详情、
 * 待生效提示与“立即重启”。安装来源有文件夹、插件包、GitHub 与 git，先取得、再预览、确认后才安装；所有改动都在下一次启动
 * 生效（docs/specs/runtime/plugin-install.md、plugin-sources.md）。
 *
 * 本组件只编排：请求、忙与失败的处理、选中与焦点在这里，画法在 `PluginsRail`、`PluginDetail`、`PluginInstallDialog` 与
 * `PluginConfirmDialog`。
 */
import {frameBytes, UPLOAD_LIMITS} from "@notnotype/nb-plugin-format/package";
import type {RemoteFailureCode} from "@notnotype/nb-runtime/remote";
import {AlertDialog, Button, Select, Spinner} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import type {DisplayLocale} from "nbook/shared/localized-text";
import {canUpdateWithoutConfirm} from "nbook/plugin-platform/shared/update-reminders";
import {collectFolder, collectInputFiles, dragHasFiles, readDrop} from "nbook/ui/dropped-folder";
import type {CollectProblem, CollectResult, DroppedItem} from "nbook/ui/dropped-folder";
import type {WindowPlugins} from "nbook/shared/host";
import type {RunningWorkReport} from "nbook/shared/running-work";
import {codeText, isRemoteFailureCode, remoteFailureText} from "nbook/web/failure-text";

import {builtinPluginTextKey} from "../../shared/builtin-names";
import {parsePluginLink} from "../../shared/plugin-link";
import type {PluginLink} from "../../shared/plugin-link";
import type {InstallPreview, PluginFailureCode, PluginListEntry, PluginListItem, PluginMarkets, PluginProblem, PluginsRegistry, RestartAvailability} from "../../shared/contracts";
import {COLLECT_OPTIONS, pathCollision, pluginFolderProblem} from "../folder-upload";
import type {FolderUploadClient, UploadFailureCode} from "../folder-upload";
import {MARKET_SELECTION, useMarkets} from "../market-state";
import {needsAttention, pluginIconOf, sourceFailureText, statusViewOf, updatableVersion} from "../plugin-status";
import type {StatusView} from "../plugin-status";
import {pluginsText, usePluginsText} from "../text";
import type {PluginsTextKey} from "../text";
import PluginConfirmDialog from "./PluginConfirmDialog.vue";
import PluginDetail from "./PluginDetail.vue";
import type {ProblemLine} from "./PluginDetail.vue";
import PluginInstallDialog from "./PluginInstallDialog.vue";
import PluginMarketPage from "./PluginMarketPage.vue";
import type {InstallProblem} from "./PluginInstallDialog.vue";
import type {MarketSearchItem} from "nbook/plugin-platform/shared/market-types";
import PluginsRail from "./PluginsRail.vue";

defineOptions({name: "PluginsPage"});

const props = defineProps<{
    registry: PluginsRegistry;
    /** 插件市场的客户端：市场页的市场源、浏览与搜索。 */
    markets: PluginMarkets;
    /** 只用来按语言连接列表与写时间（`Intl`）；文字经注入的翻译端口取，由宿主从同一个语言来源传。 */
    locale: DisplayLocale;
    /** 本窗口的插件问题与变化通知；拿不到时（Lab、测试）只显示服务端给的问题。 */
    windowPlugins?: Pick<WindowPlugins, "problems" | "onChange"> | null;
    /** 上传文件夹的客户端（拖入与“选择文件夹”）；不给时页面没有这两个入口，只能输入服务端上的路径或来源写法。 */
    folderUpload?: FolderUploadClient | null;
    /**
     * 打开设置窗口时要定位到的东西（页面上下文的 `focus`，settings-window.md 输出 15）：外部链接原文（`nbook://…`）。数据到了再经
     * `takeFocus` 取走，取到后用 `parsePluginLink` 严格解析一次，不合格就当没有。
     */
    focus?: string | null;
    /** 取走 `focus` 并清空（页面上下文的 `takeFocus`）。写成函数类型：写成 `SettingsPageContext["takeFocus"]` 时 Vue 编译器按方法的返回值生成运行时校验，开发模式下传函数会报类型不符。 */
    takeFocus?: () => string | null;
    /** 页面忙、没法接这条外部链接时发一条工作台通知；没给（Lab、测试）时写在提示行的结果说明里。 */
    notifyBusy?: () => void;
}>();

type FailureCode = PluginFailureCode | RemoteFailureCode | string;
type Failure = {readonly ok: false; readonly code: FailureCode; readonly detail?: unknown};

/**
 * 业务失败码（plugin-install 的失败码表）都有文字，键是 `errors.<码>`；来源失败码的文字在 `plugin-status.ts`；路由层失败码用宿主的
 * 文案，不认识的码用宿主的未知码文案（docs/specs/ui/i18n.md 输出 13）。路由层的码文字已经说全，服务端详情是诊断原文，不列；
 * 不认识的码列出详情，那是唯一能说明发生了什么的信息。
 */
const FAILURE_KEYS: Readonly<Record<PluginFailureCode, PluginsTextKey>> = {
    "manifest-invalid": "errors.manifest-invalid",
    "catalog-invalid": "errors.catalog-invalid",
    "incompatible-engine": "errors.incompatible-engine",
    "already-installed": "errors.already-installed",
    "uninstall-pending": "errors.uninstall-pending",
    "path-rejected": "errors.path-rejected",
    "entry-missing": "errors.entry-missing",
    "copy-failed": "errors.copy-failed",
    "not-installed": "errors.not-installed",
    "builtin-fixed": "errors.builtin-fixed",
    "registry-failed": "errors.registry-failed",
    "package-invalid": "errors.package-invalid",
    "plugin-banned": "errors.plugin-banned",
};

/** 服务端详情能补充信息的码；其余的码固定文字已经说全，详情只会重复。 */
const DETAIL_CODES: ReadonlySet<string> = new Set<string>(["manifest-invalid", "catalog-invalid", "path-rejected", "copy-failed", "entry-missing", "registry-failed", "incompatible-engine", "package-invalid", "git-failed", "plugin-banned"]);
/** 失败后列表可能已过时的码：写出原因之后重新读列表。 */
const STALE_CODES: ReadonlySet<string> = new Set<string>(["unknown-outcome", "not-installed", "uninstall-pending", "already-installed"]);

type Problem = InstallProblem;

/** 本插件目录里的一段文字，按窗口的当前语言。 */
const text = usePluginsText();
/** 宿主目录里的文字（路由失败码、未知码）。 */
const port = useText();
/** 显示名与说明：第三方插件取清单里的；内置插件清单里没有，取窗口这侧的名称表（builtin-names.ts）。 */
const builtinText = (item: PluginListEntry, field: "name" | "description"): string | null => {
    const key = item.source === "builtin" ? builtinPluginTextKey(item.id, field) : null;
    return key === null ? null : text(key);
};
const displayNameOf = (item: PluginListEntry): string => item.displayName ?? builtinText(item, "name") ?? item.id;
const descriptionOf = (item: PluginListEntry): string | null => item.description ?? builtinText(item, "description");
/**
 * 列表按界面语言连接：英文用 `Intl.ListFormat`（“a, b, and c”）；中文一律用“、”。中文的 `ListFormat` 在最后一项前加“和”且不加空格，
 * 项以数字（“1 个视图”）或英文 id 起头时读成“和1 个视图”，所以不用。
 */
const join = (items: ReadonlyArray<string>): string => (props.locale.startsWith("zh") ? items.join("、") : new Intl.ListFormat(props.locale, {type: "conjunction"}).format(items));
const timeText = (at: number): string => new Intl.DateTimeFormat(props.locale, {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"}).format(at);

const state = ref<"loading" | "failed" | "ready">("loading");
const loadFailure = ref<string>("");
const items = ref<ReadonlyArray<PluginListEntry>>([]);
const safeMode = ref(false);
/** 服务端能不能立即重启（`list` 的 `restart`）；没读到列表之前不给按钮。 */
const restart = ref<RestartAvailability>({available: false});
/** 上次检查更新结束的时刻（毫秒）；一次也没查成过为 null。 */
const checkedAt = ref<number | null>(null);
/** 本页上次读到插件列表的时刻（毫秒）；确认框的问题清单据此写“截至何时”。 */
const listedAt = ref<number | null>(null);
/**
 * 进行中的写操作：`stage`（取得与预览）、`upload`、`install`、`check`、`toggle:<id>`、`pin:<id>`、`update:<id>`、`uninstall:<id>`、
 * `restart`；没有为 null。重启请求成功之后 `restart` 一直留着：服务端马上停止，窗口随后自己整页重新加载（browser-host 输出 13），
 * 这之间别的写操作都不该再发。
 */
const busy = ref<string | null>(null);
/** “全部更新”在跑（含逐个之间的空档）；停在确认框时为假。 */
const updatingAll = ref(false);
/** “全部更新”停在确认框时，框里写的进度。 */
const pauseNote = ref("");
const working = computed(() => busy.value !== null || updatingAll.value);

const problem = ref<Problem | null>(null);
let serial = 0;
/** 页面一侧的失败说明区；安装对话框开着时，安装相关的失败写在对话框里（同一时刻只有一处带 `data-plugin-problem`）。 */
const problemRegion = ref<HTMLElement | null>(null);
/** 提示行里的文字（live region）：按钮停用之后焦点落在这里，不落到 body。 */
const restartStatus = ref<HTMLElement | null>(null);
/** 最近一次操作的结果说明，接在提示行后面。 */
const liveNote = ref("");

const selected = ref("");
const rail = ref<InstanceType<typeof PluginsRail> | null>(null);
const retryButton = ref<{$el?: Element} | null>(null);

// ---- 安装对话框 ----
const installOpen = ref(false);
const installDialog = ref<InstanceType<typeof PluginInstallDialog> | null>(null);
const path = ref("");
/** 输入框里的来源是外部链接预填的（用户改了来源就收回）：对话框写提示、焦点放“取消”。 */
const installFromLink = ref(false);
const staging = ref(false);
/** 上传进度（百分比）；没有在上传为 null。 */
const uploadPercent = ref<number | null>(null);
let stageAbort: AbortController | null = null;

// ---- 确认框（安装、升级、一键更新与全部更新停下时同一个） ----
/** 预览的来源：服务端上的路径，或暂存区、上传的文件夹（取消预览时删它）。 */
type Source = {readonly kind: "path"; readonly path: string} | {readonly kind: "upload"; readonly id: string; readonly note: string};
interface Queued {
    readonly preview: InstallPreview;
    readonly source: Source;
    /** 这个确认来自哪条路：安装、单个更新、全部更新。 */
    readonly flow: "install" | "update" | "update-all";
    /** `stage` 解析来源时交回的一句话（例如本机路径盖住了 `o/r` 的写法）；不论哪种来源，写在确认框的来源一行下面。没有为空串。 */
    readonly hint?: string;
    /** 从市场页发起：装完留在市场页（不跳去选中那个插件），并重查结果里的“已安装”。 */
    readonly fromMarket?: boolean;
}
// 对话框的开合与内容分开：关闭时内容留到下一次打开再换，淡出动画里不会先变成空壳。
const confirmOpen = ref(false);
const confirm = ref<Queued | null>(null);
/** 安装对话框关闭之后再打开确认框（两个模态不叠放）；安装框没开着时直接打开。 */
let queuedConfirm: Queued | null = null;
/** 确认框关闭的原因：装成了，还是取消。`closed` 事件里据此往下走。 */
let confirmOutcome: "installed" | "cancelled" = "cancelled";
/** 页面暂存或上传了、还没交给安装的那个上传的 id；页面离开或取消时删它。已发出安装请求就不再记，由服务端在安装结束时删。 */
let heldUpload: string | null = null;
let uploadAbort: AbortController | null = null;
/** 进行中的“更新”与“全部更新”的取消口：页面离开时中止还在取得或预览的那一步（`updateOne` 在每一步之后查 `disposed`）。 */
const updateAbort = new AbortController();
/** 页面已卸载：收集或上传在途时用户离开了，之后收尾的步骤不再往页面里写，已经上传的删掉。 */
let disposed = false;

/** “全部更新”：还没轮到的插件 id 与已经更新了几个；停在确认框时留着，确认后接着做，取消则停。 */
let allQueue: ReadonlyArray<string> = [];
let allDone = 0;

// ---- 拖入 ----
const dragging = ref(false);
const pageRoot = ref<HTMLElement | null>(null);

// ---- 卸载与重启 ----
const uninstallOpen = ref(false);
const uninstalling = ref<PluginListItem | null>(null);
/** 卸载成功后要选中的插件：确认框关闭、焦点栈释放之后把焦点放到它的左栏条目上。 */
let afterUninstall: string | null = null;
/** 重启请求已被服务端受理；按钮显示“正在重启”。 */
const restarting = ref(false);
/** 有在跑的工作时的确认框：开合与内容分开，内容留到下一次打开。 */
const restartOpen = ref(false);
const restartWork = ref<RunningWorkReport | null>(null);

const MIB = 1024 * 1024;
const mib = (bytes: number): string => `${String(bytes / MIB)} MiB`;
const sizeText = (bytes: number): string => (bytes < MIB ? `${String(Math.max(1, Math.round(bytes / 1024)))} KiB` : `${(bytes / MIB).toFixed(1)} MiB`);

const hasPending = computed(() => items.value.some((item) => item.pending.length > 0));
/** 底部那句的全文：这一行高度固定、文字单行省略，放不下的部分靠悬停看。 */
const footerTitle = computed(() => [text(restarting.value ? "restart.restarting" : hasPending.value ? "page.pendingNote" : "page.restartNote"), liveNote.value].filter((part) => part !== "").join(" · "));

/** 本窗口的问题：变化通知到来时重读（通知不精确，读方重新查询）。 */
const windowProblems = shallowRef<ReadonlyArray<PluginProblem>>(props.windowPlugins?.problems() ?? []);
const stopWindow = props.windowPlugins?.onChange(() => {
    windowProblems.value = props.windowPlugins?.problems() ?? [];
});
onBeforeUnmount(() => stopWindow?.());

const problemKey = (problem: PluginProblem): string => [problem.kind, problem.kind === "catalog-unavailable" ? problem.locale : (problem.entry ?? ""), problem.location, problem.kind === "contribution-rejected" ? `${problem.capability} ${problem.id}` : ""].join("|");

/** 合并问题用的键：顶层声明在每个实例里都登记，被拒时两边各有一条，按贡献合成一条。 */
const problemKeyOf = (problem: PluginProblem): string => (problem.kind === "contribution-rejected" && problem.entry === null ? `top|${problem.capability} ${problem.id}` : problemKey(problem));

/** 一个插件的问题：服务端的加上本窗口的。 */
function problemsOf(item: PluginListEntry): ReadonlyArray<PluginProblem> {
    const merged = new Map<string, PluginProblem>();
    for (const problem of [...item.problems, ...windowProblems.value.filter((candidate) => candidate.plugin === item.id)]) {
        const key = problemKeyOf(problem);
        if (!merged.has(key)) merged.set(key, problem);
    }
    return [...merged.values()];
}

const BLOCKED_REASON_KEYS: Readonly<Record<Extract<PluginProblem, {kind: "entry-blocked"}>["reason"], PluginsTextKey>> = {
    "missing-service": "problems.blockedReasons.missing-service",
    "location-mismatch": "problems.blockedReasons.location-mismatch",
    "provider-blocked": "problems.blockedReasons.provider-blocked",
    "provider-failed": "problems.blockedReasons.provider-failed",
    "dependency-cycle": "problems.blockedReasons.dependency-cycle",
    "version-mismatch": "problems.blockedReasons.version-mismatch",
};

const CATALOG_REASON_KEYS: Readonly<Record<Extract<PluginProblem, {kind: "catalog-unavailable"}>["reason"], PluginsTextKey>> = {
    "not-found": "problems.catalogReasons.not-found",
    "invalid": "problems.catalogReasons.invalid",
    "fetch-failed": "problems.catalogReasons.fetch-failed",
};

const REJECTED_REASON_KEYS: Readonly<Record<Extract<PluginProblem, {kind: "contribution-rejected"}>["reason"], PluginsTextKey>> = {
    "invalid-declaration": "problems.rejectedReasons.invalid-declaration",
    "implementation-required": "problems.rejectedReasons.implementation-required",
    "implementation-not-accepted": "problems.rejectedReasons.implementation-not-accepted",
    "duplicate-contribution": "problems.rejectedReasons.duplicate-contribution",
};

/** 一条问题拆成标签、事、原因：固定的部分按界面语言，激活错误的消息与拒绝的详情原样接上；位置与入口名不同时在事后加“（位置）”。 */
function problemLine(problem: PluginProblem, fromServer: boolean): ProblemLine {
    const at = (entry: string, location: string): string => (entry === location ? "" : text("problems.atLocation", {location}));
    if (problem.kind === "entry-failed") return {group: "entries", tag: problem.entry, what: `${text("problems.what.entryFailed")}${at(problem.entry, problem.location)}`, why: problem.message ?? `${problem.stage}/${problem.reason}`, fromServer};
    if (problem.kind === "entry-blocked") return {group: "entries", tag: problem.entry, what: `${text("problems.what.entryBlocked")}${at(problem.entry, problem.location)}`, why: text(BLOCKED_REASON_KEYS[problem.reason], {key: problem.key}), fromServer};
    if (problem.kind === "catalog-unavailable") {
        const reason = text(CATALOG_REASON_KEYS[problem.reason]);
        return {group: "catalogs", tag: problem.locale, what: text("problems.what.catalogUnavailable"), why: problem.detail === null ? reason : text("problems.withDetail", {reason, detail: problem.detail}), fromServer};
    }
    const reason = text(REJECTED_REASON_KEYS[problem.reason]);
    return {
        group: "contributions",
        tag: problem.entry ?? text("problems.tagManifest"),
        what: text("problems.what.contributionRejected", {capability: problem.capability, id: problem.id}),
        why: problem.detail === null ? reason : text("problems.withDetail", {reason, detail: problem.detail}),
        fromServer,
    };
}

/** 详情要的问题行：来自服务端快照的（`item.problems`，按同一个键认）标出来，快照时刻只给它们写。 */
function problemLinesOf(item: PluginListEntry): ReadonlyArray<ProblemLine> {
    const serverKeys = new Set(item.problems.map(problemKeyOf));
    return problemsOf(item).map((problem) => problemLine(problem, serverKeys.has(problemKeyOf(problem))));
}

// ---- 分组与状态 ----
const thirdParty = computed(() => items.value.filter((item) => item.source === "third-party"));
const builtin = computed(() => items.value.filter((item) => item.source === "builtin"));
const statuses = computed<ReadonlyMap<string, StatusView>>(() => new Map(items.value.map((item) => [item.id, statusViewOf(text, item, problemsOf(item).length, {marketNameOf: market.nameOfKey, join})])));
/**
 * 需处理：被封禁、有问题或有可更新版本的第三方插件，有问题的在前、可更新的其后，同类按名字排；它们不再在“其余第三方”里出现
 * （一个 id 在左栏只出现一次）。
 */
const attentionRank = (item: PluginListEntry): number => (statuses.value.get(item.id)?.kinds.some((kind) => kind === "banned" || kind === "problem") === true ? 0 : 1);
const attention = computed(() => thirdParty.value
    .filter((item) => needsAttention(item, problemsOf(item).length))
    .sort((a, b) => attentionRank(a) - attentionRank(b) || displayNameOf(a).localeCompare(displayNameOf(b))));
const attentionIds = computed(() => new Set(attention.value.map((item) => item.id)));
const restThirdParty = computed(() => thirdParty.value.filter((item) => !attentionIds.value.has(item.id)));
const updatableIds = computed(() => thirdParty.value.filter((item) => updatableVersion(item) !== null).map((item) => item.id));
const checkedAtText = computed(() => (checkedAt.value === null ? text("rail.neverChecked") : text("rail.checkedAt", {time: timeText(checkedAt.value)})));

/**
 * 当前插件就是 `selected`：它由 `keepSelection` 在每次读到列表时保证落在列表里，不是每次从列表推出来的（推出来的会在
 * 列表换序或有新插件时不声不响地换掉用户正在看的插件）。
 */
const currentId = computed(() => selected.value);
const current = computed(() => items.value.find((item) => item.id === currentId.value) ?? null);
const updatingId = computed(() => (busy.value?.startsWith("update:") === true ? busy.value.slice("update:".length) : null));

const PICKER_TONE = {accent: "accent", info: "info", danger: "danger", warning: "warning", neutral: undefined} as const;
const pickerOptions = computed<SelectOption[]>(() => [{value: MARKET_SELECTION, label: text("rail.market"), iconClass: "i-lucide-store"}, ...[...attention.value, ...restThirdParty.value, ...builtin.value].map((item) => {
    const primary = statuses.value.get(item.id)?.primary ?? null;
    const tone = primary === null ? undefined : PICKER_TONE[primary.tone];
    return {
        value: item.id,
        label: displayNameOf(item),
        ...(primary === null ? {} : {description: primary.longText}),
        ...(tone === undefined ? {iconClass: pluginIconOf(item)} : {tone}),
    };
})]);

// ---- 失败的文字 ----
const isMarketOnlyCode = (code: string): code is "market-exists" | "market-official" | "public-key-invalid" => code === "market-exists" || code === "market-official" || code === "public-key-invalid";
/** 失败码的一句原因：路由码取宿主目录，业务码与来源码取本插件目录，都不是时是宿主的未知码文案。 */
function reasonOf(code: string, detail?: unknown): string {
    if (isRemoteFailureCode(code)) return port.t(remoteFailureText(code));
    if (Object.hasOwn(FAILURE_KEYS, code)) return port.t(codeText(pluginsText, FAILURE_KEYS, code));
    // 添加与移除市场自己的失败码（不是来源失败码，取不到来源时也不会走到这里）。
    if (isMarketOnlyCode(code)) return text(`stageErrors.${code}`);
    const retryAt = typeof detail === "object" && detail !== null && "retryAt" in detail && typeof detail.retryAt === "string" ? Date.parse(detail.retryAt) : Number.NaN;
    const sourceText = sourceFailureText(text, code, Number.isNaN(retryAt) ? null : timeText(retryAt));
    return sourceText ?? port.t(codeText(pluginsText, FAILURE_KEYS, code));
}
/** 列不列服务端详情：本插件的码只在能补充时列，路由码不列，不认识的码列。 */
const listsDetail = (code: string): boolean => (DETAIL_CODES.has(code) ? true : !(Object.hasOwn(FAILURE_KEYS, code) || isRemoteFailureCode(code) || isMarketOnlyCode(code) || sourceFailureText(text, code) !== null));

function detailOf(failure: Failure): {readonly detail: string; readonly problems: ReadonlyArray<string>} {
    const detail = failure.detail;
    if (typeof detail === "string") return {detail, problems: []};
    if (typeof detail !== "object" || detail === null) return {detail: "", problems: []};
    return {
        detail: "detail" in detail && typeof detail.detail === "string" ? detail.detail : "",
        problems: "problems" in detail && Array.isArray(detail.problems) ? detail.problems.map(String) : [],
    };
}

/** 失败的一句原因与要列出的详情行；页面的失败说明区与确认框里的失败段落共用。 */
function describeFailure(failure: Failure, source: Source["kind"] = "path"): {readonly reason: string; readonly lines: ReadonlyArray<string>} {
    const {detail, problems} = detailOf(failure);
    // 出错字段（清单无效）本身就是原因；没有时才用服务端的一句话。
    const lines = problems.length > 0 ? problems : [detail].filter((line) => line !== "");
    // 上传的文件夹失效时（已删、已过期）路径没有错，原因换成“拖入的文件夹已经失效”。
    if (source === "upload" && failure.code === "path-rejected") return {reason: text("upload.expired"), lines: []};
    return {reason: reasonOf(failure.code, failure.detail), lines: listsDetail(failure.code) ? lines : []};
}

/** 写出失败说明并让它进入视野（行内操作的失败可能发生在滚下去的位置）；列表可能已过时时等重新读完。 */
async function report(failure: Failure, source: Source["kind"] = "path"): Promise<void> {
    const {reason, lines} = describeFailure(failure, source);
    await showProblem(failure.code, reason, lines);
    if (STALE_CODES.has(failure.code)) await refresh();
}

/**
 * 确认框里提交失败时的一句话：原因加详情行，用“ · ”连接（与列表读取失败的写法一致）。列表可能已过时时先重新读完，
 * 框里留着原因，用户取消后看到的是新列表。
 */
async function failureInDialog(failure: Failure, source: Source["kind"] = "path"): Promise<string> {
    const {reason, lines} = describeFailure(failure, source);
    if (STALE_CODES.has(failure.code)) await refresh();
    return [reason, ...lines].join(" · ");
}

/** 失败说明区写一条原因并让它进入视野。 */
async function showProblem(code: string, reason: string, lines: ReadonlyArray<string>): Promise<void> {
    serial += 1;
    problem.value = {serial, code, reason, lines};
    await nextTick();
    if (!installOpen.value) problemRegion.value?.scrollIntoView({block: "nearest"});
}

// 只采用最新一次读取的结果；读取途中又完成了写操作时重新读，旧结果不会盖掉写操作刚换上的行。
let generation = 0;
let reading = false;

/** 读列表；返回这次读取之后页面的状态（被更新的一次读取取代时为 null）。 */
async function refresh(): Promise<"failed" | "ready" | null> {
    generation += 1;
    const mine = generation;
    reading = true;
    const result = await props.registry.list({});
    if (mine !== generation) return null;
    reading = false;
    if (!result.ok) {
        const {detail} = detailOf(result);
        loadFailure.value = [reasonOf(result.code), listsDetail(result.code) ? detail : ""].filter((line) => line !== "").join(" · ");
        state.value = "failed";
        return "failed";
    }
    const before = items.value;
    items.value = result.value.plugins;
    keepSelection(before);
    safeMode.value = result.value.safeMode;
    restart.value = result.value.restart;
    checkedAt.value = result.value.checkedAt;
    // 服务端的问题是这一次读到列表时的快照：详情写出这个时刻（浏览器收到列表的时刻，比服务端算出晚一次往返）。
    listedAt.value = Date.now();
    state.value = "ready";
    return "ready";
}

async function retry(): Promise<void> {
    state.value = "loading";
    const after = await refresh();
    // “重试”随失败块一起被换掉了：焦点放到新的“重试”或左栏的当前条目，不落到 body。
    await nextTick();
    if (after === "failed") focusComponent(retryButton.value);
    else if (after === "ready") rail.value?.focusCurrent();
}

/**
 * 读到新列表之后让 `selected` 落在列表里：首次读到时选左栏的第一项；选中的插件不在新列表里了（别的会话卸载、重启后被删），
 * 按卸载后的同一规则换成它在旧列表里的邻居（`neighbourOf`）。
 */
function keepSelection(before: ReadonlyArray<PluginListEntry>): void {
    const now = items.value;
    if (selected.value === MARKET_SELECTION || now.some((item) => item.id === selected.value)) return;
    const survivors = new Set(now.map((item) => item.id));
    const gone = selected.value;
    const among = before.filter((item) => item.id === gone || survivors.has(item.id));
    const neighbour = gone === "" ? null : neighbourOf(gone, among);
    selected.value = neighbour ?? neighbourOf("", now) ?? "";
}

/** 写操作的结果换上行的状态；显示名、说明与问题是列表才有的，留着上一次读到的。 */
function replace(item: PluginListItem): void {
    items.value = items.value.map((candidate) => (candidate.id === item.id ? {...candidate, ...item} : candidate));
    if (reading) void refresh();
}

function focusComponent(component: {$el?: Element} | null): void {
    const element = component?.$el;
    const target = element instanceof HTMLInputElement || element instanceof HTMLButtonElement ? element : element?.querySelector("input, button");
    if (target instanceof HTMLElement) target.focus();
}

function select(id: string): void {
    selected.value = id;
    market.setNotice("");
    // 打开市场页时重查一次结果：别处装、卸、更新过插件之后，结果里的“已安装”要跟着变（搜索只读本地缓存，不联网）。
    if (id === MARKET_SELECTION) void market.reloadResults();
}

// ---- 市场 ----
const marketOpen = computed(() => selected.value === MARKET_SELECTION);
/** 正在取得的那个市场结果（`<市场 key>:<插件 id>`）：它的按钮显示进行中。 */
const marketStaging = ref<string | null>(null);
const market = useMarkets({
    client: props.markets,
    text,
    reasonOf,
    onChanged: () => void refresh(),
});
const {sources: marketSources, warning: marketWarning, loadState: marketLoadState, loadFailure: marketLoadFailure, refreshing: marketRefreshing, justUpdated: marketJustUpdated, query: marketQuery, scope: marketScope, items: marketItems, total: marketTotal, searchState: marketSearchState, searchFailure: marketSearchFailure, searchedQuery: marketSearchedQuery} = market;
/** 市场页的写按钮为什么停用（悬停说明）：刷新、市场自己的写操作、页面的写操作各一句；空串表示可用。 */
const marketBlockedReason = computed(() => {
    if (market.refreshing.value.size > 0) return text("market.busy.refreshing");
    if (market.writing.value) return text("market.busy.writing");
    return working.value ? text("market.busy.working") : "";
});
/** 左栏“市场”项的数字：可用市场里的插件总数；市场列表还没读到时不画。 */
const marketCount = computed(() => (marketLoadState.value === "ready" ? market.pluginTotal.value : null));

async function retryMarkets(): Promise<void> {
    marketLoadState.value = "loading";
    await market.load();
}

// ---- 外部链接 ----
/** 要交给市场页预填的添加地址（对象每次新建）；市场页取走后清回 null。 */
const marketLinkAdd = ref<{readonly url: string} | null>(null);
/** 市场页有不该被打断的框开着（添加框里已有输入，或移除确认框）；市场页卸载时它补发 false。 */
const marketHeld = ref(false);

/**
 * 页面正忙时不打断（docs/specs/runtime/plugin-sources.md 输出 24）：有进行中的获取、上传、确认、安装、更新或市场操作，别的确认框开着，
 * 或安装框、添加市场框开着且里面已有输入，或移除市场的确认框开着。两个框开着但里面没有输入时照常预填。
 */
function linkBlocked(): boolean {
    if (working.value || market.working.value || confirmOpen.value || queuedConfirm !== null || uninstallOpen.value || restartOpen.value) return true;
    return marketHeld.value || (installOpen.value && path.value.trim() !== "");
}

function refuseLink(): void {
    if (props.notifyBusy !== undefined) props.notifyBusy();
    else liveNote.value = text("link.busy");
}

function applyLink(link: PluginLink): void {
    if (linkBlocked()) {
        refuseLink();
        return;
    }
    problem.value = null;
    if (link.kind === "install") {
        path.value = link.source;
        installFromLink.value = true;
        installOpen.value = true;
        return;
    }
    // 添加框在市场页里：先切到“市场”，页面挂上（或已经在）后取走 `marketLinkAdd` 打开框；添加框开着的预填由市场页自己定忙不忙。
    installOpen.value = false;
    marketLinkAdd.value = {url: link.url};
    select(MARKET_SELECTION);
}

// 数据（列表）到了才取走：页面读失败时留着，重试成功后再接。取到的不是合格的链接就当没有。
watch([() => props.focus, state], ([focus, current]) => {
    if (focus == null || current !== "ready") return;
    const taken = props.takeFocus?.() ?? null;
    if (taken === null) return;
    const link = parsePluginLink(taken);
    if (link.kind !== "invalid") applyLink(link);
}, {immediate: true});

// ---- 安装 ----
function openInstall(): void {
    if (working.value) return;
    problem.value = null;
    installFromLink.value = false;
    installOpen.value = true;
}

function onInstallOpenChange(open: boolean): void {
    installOpen.value = open;
    if (!open) problem.value = null;
}

function onSourceChange(value: string): void {
    path.value = value;
    problem.value = null;
}

/** 删掉页面暂存、上传的还没交给安装的那个上传；`keepalive` 用于页面离开。 */
function discardHeld(keepalive = false): void {
    const id = heldUpload;
    heldUpload = null;
    if (id !== null) void props.folderUpload?.discard(id, {keepalive});
}

/** 取得并预览成功：先关安装对话框，等它 `closed` 再打开确认框。 */
function queueConfirm(queued: Queued): void {
    if (installOpen.value) {
        queuedConfirm = queued;
        installOpen.value = false;
        return;
    }
    openConfirm(queued);
}

function openConfirm(queued: Queued): void {
    confirm.value = queued;
    if (queued.flow !== "update-all") pauseNote.value = "";
    confirmOutcome = "cancelled";
    confirmOpen.value = true;
}

function onInstallClosed(): void {
    // “来自外部链接”说明的是这一次打开，框关了就收回；用户改了输入它也不收（提示说的是框的来历，不是输入框此刻的内容）。
    installFromLink.value = false;
    if (queuedConfirm === null) {
        // 用户自己关掉框（取消）：来源不留。链接预填的来源被拒绝之后，再手动打开不能是焦点在输入框、回车就联网的状态；
        // 手动输入的也一并清，同市场的添加框。交给确认框的那一次不清：取消确认后再打开安装框还要能直接再提交（`runConfirm` 成功才清）。
        path.value = "";
        return;
    }
    const queued = queuedConfirm;
    queuedConfirm = null;
    openConfirm(queued);
}

/** 提交安装对话框里的来源。 */
async function submitSource(): Promise<void> {
    if (working.value) return;
    const source = path.value.trim();
    if (source === "") {
        installDialog.value?.focusInput();
        return;
    }
    await stageAndPreview(source, null);
}

/**
 * 从市场页点“安装”或“更新到”：来源写成 `<市场 key>:<插件 id>`，与命令行同一个写法，之后与别的来源同一个确认框。
 * 取得与预览的失败写在市场页自己的固定位置（`market.notice`），不走页面顶部的失败说明区：那里出现时会推动整页内容。
 * 取得中可以取消（`cancelStage`，同安装对话框的“取消获取”）。
 */
async function installFromMarket(item: MarketSearchItem): Promise<void> {
    if (working.value || market.working.value) return;
    await stageAndPreview(`${item.market.key}:${item.id}`, `${item.market.key}:${item.id}`);
}

/**
 * 先 `stage`（本地路径原样，远程来源取到暂存区），再对暂存的上传或路径 `inspect`，成功就打开确认框。获取可以取消
 * （`stageAbort`）：取消后已暂存的上传删掉，输入框保留文字。`fromMarket` 是市场结果的标识（`<市场 key>:<插件 id>`），
 * 给了就让那个结果的按钮转圈，不动安装对话框。
 */
async function stageAndPreview(source: string, fromMarket: string | null): Promise<void> {
    problem.value = null;
    market.setNotice("");
    busy.value = "stage";
    if (fromMarket === null) staging.value = true;
    else marketStaging.value = fromMarket;
    const abort = new AbortController();
    stageAbort = abort;
    const finish = (): void => {
        if (stageAbort === abort) stageAbort = null;
        staging.value = false;
        marketStaging.value = null;
        busy.value = null;
    };
    const staged = await props.registry.stage({source}, {signal: abort.signal});
    if (disposed) return;
    if (!staged.ok) {
        finish();
        if (abort.signal.aborted) return;
        await reportStage(staged, "path", fromMarket !== null);
        return;
    }
    const upload = staged.value.upload;
    if (upload !== undefined) heldUpload = upload;
    const hint = staged.value.hint ?? "";
    const inspected = await (upload !== undefined ? props.registry.inspect({upload}, {signal: abort.signal}) : props.registry.inspect({path: staged.value.path!}, {signal: abort.signal}));
    finish();
    if (disposed) return;
    if (abort.signal.aborted) {
        discardHeld();
        return;
    }
    if (!inspected.ok) {
        discardHeld();
        await reportStage(inspected, upload === undefined ? "path" : "upload", fromMarket !== null);
        return;
    }
    queueConfirm({preview: inspected.value, flow: "install", hint, ...(fromMarket === null ? {} : {fromMarket: true}), source: upload !== undefined ? {kind: "upload", id: upload, note: ""} : {kind: "path", path: staged.value.path!}});
}

/** 取得与预览的失败：从市场发起的写在市场页的固定位置，其余写进页面的失败说明区。 */
async function reportStage(failure: Failure, source: Source["kind"], fromMarket: boolean): Promise<void> {
    if (fromMarket) market.setNotice(await failureInDialog(failure, source));
    else await report(failure, source);
}

function cancelStage(): void {
    stageAbort?.abort();
}

/**
 * 确认框的 `run`（“安装、升级、更换来源”）：按预览的来源安装，成功交回 `null`（框随后关闭），失败交回原因（框写在正文里、不关）。
 * 成功后重读列表再返回：框在 `run` 结束前一直是进行中（确认与取消都停用），所以重读的几十到几百毫秒里不会发出第二次安装。
 */
async function runConfirm(): Promise<string | null> {
    const queued = confirm.value;
    if (queued === null) return "";
    busy.value = "install";
    const source = queued.source;
    // 发出安装请求之后页面不再管这个上传：服务端在安装结束（成功或失败）时删它；这时页面关掉也不会让安装用到一半的目录被删。
    if (source.kind === "upload") heldUpload = null;
    const result = await (source.kind === "upload" ? props.registry.install({upload: source.id}) : props.registry.install({path: source.path}));
    if (!result.ok) {
        // 列表过时的码要先重读完再交回原因：框里写着原因，用户取消后看到的是新列表。
        const reason = await failureInDialog(result, source.kind);
        busy.value = null;
        return reason;
    }
    problem.value = null;
    if (queued.flow === "install" && queued.fromMarket !== true) path.value = "";
    await refresh();
    if (queued.fromMarket === true) void market.reloadResults();
    confirmOutcome = "installed";
    busy.value = null;
    return null;
}

function onConfirmOpenChange(open: boolean): void {
    // 取消预览：暂存或上传的文件夹没人要了，删掉。
    if (!open && confirmOutcome !== "installed") discardHeld();
    confirmOpen.value = open;
}

/** 确认框收起之后（淡出结束、焦点栈释放）：装成了就选中它并接着做“全部更新”；取消就停下。 */
async function onConfirmClosed(): Promise<void> {
    const queued = confirm.value;
    if (queued === null) return;
    const installed = confirmOutcome === "installed";
    if (installed && queued.fromMarket !== true) select(queued.preview.id);
    if (queued.flow === "update-all") {
        if (installed) {
            allDone += 1;
            await runQueue();
        } else {
            stopAll();
        }
        return;
    }
    if (installed && queued.preview.relation === "same-content") liveNote.value = text("note.sameContent", {name: nameOfId(queued.preview.id)});
}

function nameOfId(id: string): string {
    const found = items.value.find((item) => item.id === id);
    return found === undefined ? id : displayNameOf(found);
}

// ---- 文件夹与拖入 ----
function collectProblemLines(found: CollectProblem): {readonly reason: string; readonly lines: ReadonlyArray<string>} {
    switch (found.kind) {
        case "too-many-files":
            return {reason: text("upload.problem.too-many-files", {max: UPLOAD_LIMITS.maxFiles}), lines: []};
        case "file-too-large":
            return {reason: text("upload.problem.file-too-large", {path: found.path, max: mib(UPLOAD_LIMITS.maxFileBytes)}), lines: []};
        case "too-large":
            return {reason: text("upload.problem.too-large", {max: mib(UPLOAD_LIMITS.maxTotalBytes)}), lines: []};
        case "path-invalid":
            return {reason: text("upload.problem.path-invalid"), lines: [`${found.path}：${found.detail}`]};
        case "too-deep":
            return {reason: text("upload.problem.too-deep"), lines: []};
        case "read-failed":
            return {reason: text("upload.problem.read-failed", {path: found.path}), lines: []};
    }
}

/**
 * 一个文件夹走完“收集、检查、上传、预览”：收集与检查在页面里（拒绝的当场说明、不上传），上传成功后对上传的文件夹调 `inspect`，
 * 之后与别的来源同一个确认框。过程里安装对话框开着，进度与失败都写在里面。任何一步失败都不留下上传：预览失败就删。
 */
async function installFolder(collect: () => Promise<CollectResult>, archive = false): Promise<void> {
    const client = props.folderUpload;
    if (client === null || client === undefined) return;
    if (working.value || confirmOpen.value) {
        await showProblem("upload-busy-now", text("upload.busyNow"), []);
        return;
    }
    installOpen.value = true;
    busy.value = "upload";
    problem.value = null;
    try {
        const collected = await collect();
        if (disposed) return;
        if (!collected.ok) {
            const {reason, lines} = collectProblemLines(collected.problem);
            await showProblem(collected.problem.kind, reason, lines);
            return;
        }
        const {folder} = collected;
        // 单个插件包没有“根上有 package.json”可查：包里的内容由服务端解开后预览。
        const verdict = archive ? null : pluginFolderProblem(folder);
        if (verdict !== null) {
            await showProblem("no-manifest", verdict.kind === "nested" ? text("upload.nested", {name: verdict.name}) : text("upload.noManifest"), []);
            return;
        }
        const collision = archive ? null : pathCollision(folder);
        if (collision !== null) {
            await showProblem("path-invalid", text("upload.problem.path-invalid"), [collision]);
            return;
        }
        uploadAbort = new AbortController();
        uploadPercent.value = 0;
        const uploaded = await client.upload(folder, {signal: uploadAbort.signal, onProgress: (sent, total) => (uploadPercent.value = total === 0 ? 100 : Math.floor((sent * 100) / total))});
        uploadAbort = null;
        if (disposed) {
            // 页面在上传途中卸载了：上传到了就删（卸载那一刻 `heldUpload` 还没有它）。
            if (uploaded.ok) void client.discard(uploaded.id, {keepalive: true});
            return;
        }
        if (!uploaded.ok) {
            await showProblem(uploaded.code, text(`upload.errors.${uploaded.code}` satisfies `upload.errors.${UploadFailureCode}`), uploaded.detail === "" ? [] : [uploaded.detail]);
            return;
        }
        heldUpload = uploaded.id;
        uploadPercent.value = null;
        const result = await props.registry.inspect({upload: uploaded.id});
        if (!result.ok) {
            discardHeld();
            await report(result, "upload");
            return;
        }
        problem.value = null;
        const note = archive ? text("upload.sourcePackage", {name: folder.name, files: uploaded.files}) : text("upload.source", {name: folder.name, files: uploaded.files, size: sizeText(uploaded.bytes)});
        queueConfirm({preview: result.value, flow: "install", source: {kind: "upload", id: uploaded.id, note}});
    } finally {
        uploadAbort = null;
        uploadPercent.value = null;
        busy.value = null;
    }
}

const ARCHIVE = /\.(?:zip|tgz|tar|tar\.gz|gz|7z|rar)$/iu;
/** 插件包（plugin-sources 的“插件包”）：只有这种压缩包收，由服务端解包；别的压缩包请先解压。 */
const PLUGIN_PACKAGE = /\.nbook\.zip$/iu;

/** 拖进来的东西：恰好一个文件夹或一个插件包才收，别的说明为什么不收。 */
async function dropped(dropItems: ReadonlyArray<DroppedItem>): Promise<void> {
    const only = dropItems.length === 1 ? dropItems[0]! : null;
    if (only !== null && only.kind === "file" && only.file !== null && PLUGIN_PACKAGE.test(only.name)) {
        const file = only.file;
        // 作为只有一个顶层文件的“文件夹”上传：服务端按这一次上传只有一个插件包的判据解包（plugin-sources 输出 19）。
        await installFolder(() => Promise.resolve(file.size > UPLOAD_LIMITS.maxFileBytes
            ? {ok: false, problem: {kind: "file-too-large", path: file.name}}
            : {ok: true, folder: {name: file.name, files: [{path: file.name, file}], bytes: frameBytes(file.name, file.size)}}), true);
        return;
    }
    if (only === null || only.kind === "file") {
        const archive = only !== null && ARCHIVE.test(only.name);
        installOpen.value = true;
        await showProblem(archive ? "archive" : "not-folder", text(archive ? "upload.archive" : "upload.notFolder"), []);
        return;
    }
    await installFolder(() => collectFolder(only.entry, COLLECT_OPTIONS));
}

function onFolderPicked(files: ReadonlyArray<File>): void {
    // 空文件夹没有文件可上传：说清楚没有清单，不要什么反应都没有。
    if (files.length === 0) void showProblem("no-manifest", text("upload.noManifest"), []);
    else void installFolder(() => Promise.resolve(collectInputFiles([...files], COLLECT_OPTIONS)));
}

/** 设置窗口里的任何位置（侧栏、标题、列表下面的空白）都是落点：页面根只有内容那么高，只认它会让空白处的松手被当成“落在别处”。 */
function inDropRegion(target: EventTarget | null): boolean {
    const region = pageRoot.value?.closest("[data-settings-window]") ?? pageRoot.value;
    return target instanceof Node && region?.contains(target) === true;
}

/**
 * 窗口上的拖放（页面挂载期间，给了上传客户端才处理）：含文件的拖动一律 `preventDefault`（落在没人接的地方，浏览器的缺省动作是把
 * 文件当文档打开、整页导航走）；落在设置窗口里的当作拖入，其余提示拖到插件页。拖动经过时显示覆盖层，离开窗口（`relatedTarget` 为空）或松手
 * 时收起。松手时在事件的同步段里读出条目，之后异步遍历。
 */
function onWindowDragOver(event: DragEvent): void {
    if (props.folderUpload == null || !dragHasFiles(event.dataTransfer)) return;
    event.preventDefault();
    const inside = inDropRegion(event.target);
    if (event.dataTransfer !== null) event.dataTransfer.dropEffect = inside ? "copy" : "none";
    dragging.value = inside;
}

function onWindowDragLeave(event: DragEvent): void {
    if (event.relatedTarget === null) dragging.value = false;
}

function onWindowDrop(event: DragEvent): void {
    if (props.folderUpload == null || !dragHasFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragging.value = false;
    if (inDropRegion(event.target)) {
        void dropped(readDrop(event.dataTransfer!));
        return;
    }
    void showProblem("drop-outside", text(working.value || confirmOpen.value ? "upload.busyNow" : "upload.outside"), []);
}
const leavePage = (): void => discardHeld(true);

// ---- 启用、禁用、固定、卸载 ----
async function toggle(item: PluginListEntry, enabled: boolean): Promise<void> {
    if (working.value) return;
    busy.value = `toggle:${item.id}`;
    const result = enabled ? await props.registry.enable({id: item.id}) : await props.registry.disable({id: item.id});
    busy.value = null;
    if (!result.ok) {
        await report(result);
        return;
    }
    problem.value = null;
    replace(result.value.plugin);
}

/** 固定或取消固定：结果只带登记表里的几项，检查结果（固定后作废）以服务端为准，所以重新读列表。 */
async function setPinned(item: PluginListEntry, pinned: boolean): Promise<void> {
    if (working.value) return;
    busy.value = `pin:${item.id}`;
    const result = await props.registry.setPinned({id: item.id, pinned});
    busy.value = null;
    if (!result.ok) {
        await report(result);
        return;
    }
    problem.value = null;
    replace(result.value.plugin);
    await refresh();
    liveNote.value = pinned ? text("note.pinned", {name: displayNameOf(item), version: item.version}) : text("note.unpinned", {name: displayNameOf(item)});
}

function openUninstall(item: PluginListEntry): void {
    if (working.value || item.state === "uninstalling") return;
    uninstalling.value = item;
    uninstallOpen.value = true;
}

/** `id` 走后选中的插件：同一组里的下一个，没有就上一个，再没有就左栏的第一项（第三方在前、内置在后）。 */
function neighbourOf(id: string, list: ReadonlyArray<PluginListEntry>): string | null {
    const group = list.filter((item) => item.source === "third-party");
    const at = group.findIndex((item) => item.id === id);
    const next = at < 0 ? undefined : (group[at + 1] ?? group[at - 1]);
    if (next !== undefined) return next.id;
    return [...group, ...list.filter((item) => item.source === "builtin")].find((item) => item.id !== id)?.id ?? null;
}

/**
 * 卸载确认框的 `run`：成功交回 `null`（框随后关闭，`closed` 里放焦点）；失败的原因交回，由框写在正文里。
 * `busy` 在这期间保持“卸载中”，页面其余操作不可用。
 */
async function runUninstall(): Promise<string | null> {
    const item = uninstalling.value;
    if (item === null || busy.value !== null) return null;
    busy.value = `uninstall:${item.id}`;
    const result = await props.registry.uninstall({id: item.id});
    busy.value = null;
    if (!result.ok) return failureInDialog(result);
    problem.value = null;
    afterUninstall = neighbourOf(item.id, items.value);
    if (afterUninstall !== null) select(afterUninstall);
    replace(result.value.plugin);
    return null;
}

/**
 * 卸载框收起（焦点栈释放）之后：打开它的菜单项没了，焦点放到左栏的当前条目。卸载没成功时，插件若仍可操作，框把焦点还给
 * 打开它的“更多”按钮；插件已在卸载中（失败后重读的列表里是这样）时按钮也没了，同样放到左栏条目，不落到 body。
 */
async function onUninstallClosed(): Promise<void> {
    const target = afterUninstall;
    afterUninstall = null;
    const gone = target === null && uninstalling.value !== null && items.value.find((item) => item.id === uninstalling.value!.id)?.state === "uninstalling";
    if (target === null && !gone) return;
    await nextTick();
    rail.value?.focusCurrent();
}

// ---- 检查更新、更新与全部更新 ----
async function checkUpdates(): Promise<void> {
    if (working.value) return;
    busy.value = "check";
    liveNote.value = "";
    const result = await props.registry.checkUpdates({});
    busy.value = null;
    if (!result.ok) {
        await report(result);
        return;
    }
    problem.value = null;
    checkedAt.value = result.value.checkedAt;
    await refresh();
    const found = updatableIds.value.length;
    liveNote.value = found > 0 ? text("note.checked", {count: found}) : text("note.checkedNone");
}

type StepOutcome = "installed" | "up-to-date" | "paused" | "failed";

/**
 * 更新一个插件：重新求最新兼容版本（`stageUpdate`）、取预览（`inspect`），没有需要留意的变化就直接装；有就停在确认框
 * （`flow` 决定确认之后往哪走）。失败写在页面的失败说明区。
 */
async function updateOne(id: string, flow: "update" | "update-all"): Promise<StepOutcome> {
    busy.value = `update:${id}`;
    const staged = await props.registry.stageUpdate({id}, {signal: updateAbort.signal});
    if (disposed) return abandonUpdate(staged.ok ? staged.value.upload : undefined);
    if (!staged.ok) {
        busy.value = null;
        select(id);
        await report(staged);
        return "failed";
    }
    if (staged.value.upToDate || staged.value.upload === undefined) {
        busy.value = null;
        liveNote.value = text("note.upToDate", {name: nameOfId(id)});
        await refresh();
        return "up-to-date";
    }
    const upload = staged.value.upload;
    heldUpload = upload;
    const inspected = await props.registry.inspect({upload}, {signal: updateAbort.signal});
    // 卸载时 `heldUpload` 已经有它，`onBeforeUnmount` 删过了。
    if (disposed) return abandonUpdate(undefined);
    if (!inspected.ok) {
        busy.value = null;
        discardHeld();
        select(id);
        await report(inspected, "upload");
        return "failed";
    }
    if (canUpdateWithoutConfirm(inspected.value)) {
        // 没有任何提醒：直接装，不弹确认框（plugin-sources 输出 18）。
        heldUpload = null;
        const installed = await props.registry.install({upload});
        busy.value = null;
        if (!installed.ok) {
            select(id);
            await report(installed, "upload");
            return "failed";
        }
        replace(installed.value.plugin);
        await refresh();
        return "installed";
    }
    busy.value = null;
    select(id);
    openConfirm({preview: inspected.value, source: {kind: "upload", id: upload, note: ""}, flow});
    return "paused";
}

/** 页面已卸载：结果不再往页面里写；刚暂存、还没记进 `heldUpload` 的上传没人会交给安装，删掉。 */
function abandonUpdate(upload: string | undefined): StepOutcome {
    if (upload !== undefined) void props.folderUpload?.discard(upload, {keepalive: true});
    return "failed";
}

async function updateSingle(item: PluginListEntry): Promise<void> {
    if (working.value) return;
    problem.value = null;
    liveNote.value = "";
    await updateOne(item.id, "update");
}

async function updateAll(): Promise<void> {
    if (working.value || updatableIds.value.length === 0) return;
    problem.value = null;
    liveNote.value = "";
    allQueue = [...updatableIds.value];
    allDone = 0;
    await runQueue();
}

/** 按队列逐个更新：停在需要确认的插件上（`updatingAll` 放开，确认后 `onConfirmClosed` 接着做）；失败就停。 */
async function runQueue(): Promise<void> {
    updatingAll.value = true;
    while (allQueue.length > 0) {
        const id = allQueue[0]!;
        allQueue = allQueue.slice(1);
        const outcome = await updateOne(id, "update-all");
        if (disposed) return;
        if (outcome === "installed") {
            allDone += 1;
        } else if (outcome === "paused") {
            pauseNote.value = pauseNoteOf();
            updatingAll.value = false;
            return;
        } else if (outcome === "failed") {
            stopAll(false);
            return;
        }
    }
    updatingAll.value = false;
    liveNote.value = allDone > 0 ? text("note.updateAllDone", {count: allDone}) : "";
}

/** 停下“全部更新”：其余的保持原版本。失败那一路（`note` 为假）失败说明已经写了，不再加一句。 */
function stopAll(note = true): void {
    const rest = allQueue.length;
    allQueue = [];
    allDone = 0;
    updatingAll.value = false;
    pauseNote.value = "";
    if (note) liveNote.value = rest > 0 ? text("note.updateAllStopped", {count: rest}) : text("note.updateAllStoppedNone");
}

function pauseNoteOf(): string {
    const rest = allQueue.length;
    if (allDone > 0 && rest > 0) return text("updateAll.pauseDoneRest", {done: allDone, count: rest});
    if (allDone > 0) return text("updateAll.pauseDoneOnly", {done: allDone});
    if (rest > 0) return text("updateAll.pauseRest", {count: rest});
    return text("updateAll.pauseNone");
}

// ---- 重启 ----
/**
 * 点“立即重启”先不带 `force`；有在跑的工作时服务端以 `work-running` 拒绝，弹确认框列出工作，确认后带 `force` 再请求。成功后不清 `busy`：
 * 按钮停在“正在重启”，之后交给窗口的自动重新加载。
 */
async function requestRestart(): Promise<void> {
    if (working.value) return;
    busy.value = "restart";
    const result = await props.registry.restart({force: false});
    if (result.ok) {
        problem.value = null;
        restarting.value = true;
        // 按钮已停用，焦点不能留在它上面：把焦点放到提示行，键盘用户不回到文档起点。
        await nextTick();
        focusRestartStatus();
        return;
    }
    busy.value = null;
    if (result.code === "work-running") {
        restartWork.value = result.detail.work;
        restartOpen.value = true;
        return;
    }
    if (result.code === "restart-unavailable") {
        await showProblem(result.code, text("restart.unavailable"), []);
        // 页面的状态过期了（托管者不在了）：重读列表，按钮随 `restart.available` 收起。
        await refresh();
        return;
    }
    await report(result);
}

/**
 * 重启确认框的 `run`：带 `force` 再请求。成功不清 `busy`（同 `requestRestart`），框随后关闭，焦点在它的 `closed` 里放到提示行
 * （框关闭、焦点栈释放之后）。失败的原因写在框里；清单在这期间变了就换成最新的。
 */
async function runRestart(): Promise<string | null> {
    busy.value = "restart";
    const result = await props.registry.restart({force: true});
    if (result.ok) {
        problem.value = null;
        restarting.value = true;
        return null;
    }
    busy.value = null;
    if (result.code === "work-running") {
        restartWork.value = result.detail.work;
        return text("restart.workChanged");
    }
    if (result.code === "restart-unavailable") {
        // 页面的状态过期了（托管者不在了）：重读列表，按钮随 `restart.available` 收起。
        await refresh();
        return text("restart.unavailable");
    }
    return failureInDialog(result);
}

/** 登记方的插件在列表里时用它的显示名，不在时（列表过期）就是 id：不把内部 id 当成给用户看的名字写。 */
function pluginNameOf(id: string): string {
    const found = items.value.find((item) => item.id === id);
    return found === undefined ? id : displayNameOf(found);
}

/** 确认框里的一行行工作：服务端自己的、项目里的，以及登记方抛错或项目不应答而取不到的。 */
const restartLines = computed<ReadonlyArray<string>>(() => {
    const work = restartWork.value;
    if (work === null) return [];
    return [
        ...work.items.map((item) => (item.project === null ? port.t(item.text) : text("restart.work.inProject", {project: item.project, work: port.t(item.text)}))),
        ...work.failed.map((item) => {
            if (item.plugin !== null) return text("restart.work.pluginUnknown", {plugin: pluginNameOf(item.plugin)});
            return item.project !== null ? text("restart.work.projectUnknown", {project: item.project}) : text("restart.work.unknown");
        }),
    ];
});

function focusRestartStatus(): void {
    if (restarting.value) restartStatus.value?.focus();
}

onMounted(() => {
    void refresh();
    void market.load();
    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("dragleave", onWindowDragLeave);
    window.addEventListener("drop", onWindowDrop);
    window.addEventListener("pagehide", leavePage);
});

onBeforeUnmount(() => {
    window.removeEventListener("dragover", onWindowDragOver);
    window.removeEventListener("dragleave", onWindowDragLeave);
    window.removeEventListener("drop", onWindowDrop);
    window.removeEventListener("pagehide", leavePage);
    disposed = true;
    market.dispose();
    stageAbort?.abort();
    uploadAbort?.abort();
    updateAbort.abort();
    allQueue = [];
    discardHeld(true);
});
</script>

<template>
    <div ref="pageRoot" class="plugins-page" data-plugins-page :data-plugins-state="state">
        <!-- 拖着文件经过：盖住整页，写“松开以安装插件”。自己不收事件（pointer-events: none），松手仍落在页面根上。 -->
        <div v-if="dragging" class="plugins-page__drop" aria-hidden="true" data-plugin-drop>
            <span class="i-lucide-folder-down plugins-page__drop-icon"></span>
            <span>{{ text('upload.overlay') }}</span>
        </div>

        <!-- Spinner 自己是带名称的 status；aria-busy 标出正在加载的区域。 -->
        <div v-if="state === 'loading'" class="plugins-page__notice plugins-page__notice--delayed" aria-busy="true">
            <Spinner size="sm" :label="text('page.loading')" show-label />
        </div>
        <div v-else-if="state === 'failed'" class="plugins-page__notice" role="alert" data-plugins-load-failure>
            <span>{{ loadFailure }}</span>
            <Button ref="retryButton" size="sm" variant="secondary" data-plugins-retry @click="retry">{{ text('page.retry') }}</Button>
        </div>
        <div v-else class="plugins-page__split">
            <PluginsRail
                ref="rail"
                class="plugins-page__rail"
                :attention="attention"
                :rest="restThirdParty"
                :builtin="builtin"
                :statuses="statuses"
                :name-of="displayNameOf"
                :current="currentId"
                :market-selected="marketOpen"
                :market-count="marketCount"
                :updatable-count="updatableIds.length"
                :checked-at-text="checkedAtText"
                :checking="busy === 'check'"
                :updating-all="updatingAll"
                :updating-id="updatingId"
                :busy="working"
                @select="select"
                @select-market="select(MARKET_SELECTION)"
                @install="openInstall"
                @check-updates="checkUpdates"
                @update-all="updateAll"
            />

            <div class="plugins-page__main">
                <!-- 页面不到 600px 时左栏收成这一块：下拉选插件，加安装、检查与全部更新。 -->
                <div class="plugins-page__picker" data-plugins-narrow-picker>
                    <div class="plugins-page__picker-row">
                        <!-- 缩宽的规则落在外层：Select 的触发器不是它的根元素，拿不到这个组件的样式作用域属性，直接挂在 Select 上不生效，很长的 id 会把右边的按钮挤出去。 -->
                        <div class="plugins-page__picker-select">
                            <Select :model-value="currentId" :options="pickerOptions" size="sm" :aria-label="text('rail.picker')" data-plugin-picker @update:model-value="select" />
                        </div>
                        <Button size="sm" variant="ghost" icon-class="i-lucide-plus" :disabled="working" data-plugin-open-install-narrow @click="openInstall">{{ text('rail.installShort') }}</Button>
                    </div>
                    <div class="plugins-page__picker-actions">
                        <span class="plugins-page__picker-meta">{{ checkedAtText }}</span>
                        <div class="plugins-page__picker-buttons">
                            <Button v-if="updatableIds.length > 0" size="sm" variant="secondary" :loading="updatingAll" :disabled="working && !updatingAll" data-plugin-update-all-narrow @click="updateAll">
                                {{ updatingAll ? text('rail.updatingAll') : `${text('rail.updateAll')} ${updatableIds.length}` }}
                            </Button>
                            <Button size="sm" variant="ghost" icon-class="i-lucide-refresh-cw" :loading="busy === 'check'" :disabled="working && busy !== 'check'" data-plugin-check-narrow @click="checkUpdates">
                                {{ busy === 'check' ? text('rail.checking') : text('rail.check') }}
                            </Button>
                        </div>
                    </div>
                </div>

                <div class="plugins-page__scroll nb-ui-scrollbar-thin">
                    <p v-if="safeMode" class="plugins-page__note plugins-page__note--warning" data-plugins-safe-mode>
                        <span class="i-lucide-shield-alert plugins-page__note-icon" aria-hidden="true"></span>
                        <span>{{ text('page.safeMode') }}</span>
                    </p>
                    <!-- 空着时不占高度；`display: none` 让它暂时不在无障碍树里，第一次失败时容器与文字一起出现，靠 alert 角色出现时的播报。 -->
                    <div ref="problemRegion" class="plugins-page__problem" role="alert" :data-plugin-problem="installOpen ? undefined : problem?.code">
                        <template v-if="problem !== null && !installOpen">
                            <p :key="problem.serial" class="plugins-page__problem-reason" :title="problem.code">{{ problem.reason }}</p>
                            <p v-for="line in problem.lines" :key="`${problem.serial}:${line}`" class="plugins-page__problem-line">{{ line }}</p>
                        </template>
                    </div>
                    <Transition name="nb-ui-switch" mode="out-in">
                        <PluginMarketPage
                            v-if="marketOpen"
                            key="@market"
                            v-model:query="marketQuery"
                            v-model:scope="marketScope"
                            :sources="marketSources"
                            :warning="marketWarning"
                            :load-state="marketLoadState"
                            :load-failure="marketLoadFailure"
                            :available-count="market.available.value.length"
                            :plugin-total="market.pluginTotal.value"
                            :refreshing="marketRefreshing"
                            :just-updated="marketJustUpdated"
                            :blocked-reason="marketBlockedReason"
                            :notice="market.notice.value"
                            :items="marketItems"
                            :total="marketTotal"
                            :search-state="marketSearchState"
                            :search-failure="marketSearchFailure"
                            :searched-query="marketSearchedQuery"
                            :staging-id="marketStaging"
                            :source-name="market.sourceName"
                            :item-market-name="market.itemMarketName"
                            :reason-of="reasonOf"
                            :join="join"
                            :time-text="timeText"
                            :link-add="marketLinkAdd"
                            :add-market="market.add"
                            :remove-market="market.remove"
                            @refresh="market.refreshOne"
                            @toggle-official="market.setOfficialEnabled"
                            @install="installFromMarket"
                            @cancel-stage="cancelStage"
                            @retry="retryMarkets"
                            @link-add-taken="marketLinkAdd = null"
                            @hold-change="(held: boolean) => (marketHeld = held)"
                        />
                        <PluginDetail
                            v-else-if="current !== null"
                            :key="current.id"
                            :item="current"
                            :name="displayNameOf(current)"
                            :description="descriptionOf(current)"
                            :status="statuses.get(current.id)!"
                            :problems="problemLinesOf(current)"
                            :snapshot-at="listedAt"
                            :busy-key="busy"
                            :checking="busy === 'check'"
                            :join="join"
                            :time-text="timeText"
                            :market-name-of="market.nameOfKey"
                            :origin-market="market.sourceOfUrl"
                            @toggle="(enabled: boolean) => toggle(current!, enabled)"
                            @pin="(pinned: boolean) => setPinned(current!, pinned)"
                            @uninstall="openUninstall(current!)"
                            @update="updateSingle(current!)"
                            @check-updates="checkUpdates"
                        />
                    </Transition>
                </div>

                <!-- 右栏底部常驻：生效时机的提示与“立即重启”。上边线只画在右栏内，不穿过左栏的竖线。 -->
                <footer class="plugins-page__footer" :class="{'plugins-page__footer--pending': hasPending}" :data-plugins-restart-pending="hasPending ? '' : undefined" data-plugins-restart>
                    <span :class="hasPending ? 'i-lucide-triangle-alert' : 'i-lucide-info'" class="plugins-page__footer-icon" aria-hidden="true"></span>
                    <!-- 重启请求受理后文字换成“正在重启”：role=status 的内容变化会播报；按钮停用后焦点也移到这里（requestRestart）。 -->
                    <span ref="restartStatus" class="plugins-page__status" role="status" tabindex="-1" :title="footerTitle">
                        <span>{{ text(restarting ? 'restart.restarting' : hasPending ? 'page.pendingNote' : 'page.restartNote') }}</span>
                        <span v-if="liveNote !== ''" class="plugins-page__live-note" data-plugins-live-note> · {{ liveNote }}</span>
                    </span>
                    <!-- 没有托管者或在安全模式时没有按钮，提示行照旧只写“重启后生效”。 -->
                    <Button
                        v-if="hasPending && restart.available"
                        class="plugins-page__restart"
                        size="sm"
                        variant="secondary"
                        :loading="busy === 'restart'"
                        :disabled="restarting || (working && busy !== 'restart')"
                        :data-plugins-restarting="restarting ? '' : undefined"
                        data-plugins-restart-now
                        @click="requestRestart"
                    >
                        {{ text(restarting ? 'restart.restarting' : 'restart.now') }}
                    </Button>
                </footer>
            </div>
        </div>

        <PluginInstallDialog
            ref="installDialog"
            :open="installOpen"
            :source="path"
            :staging="staging"
            :upload-percent="uploadPercent"
            :blocked="working && !staging && uploadPercent === null"
            :problem="installOpen ? problem : null"
            :can-upload="folderUpload != null"
            :from-link="installFromLink"
            @update:open="onInstallOpenChange"
            @update:source="onSourceChange"
            @submit="submitSource"
            @cancel-stage="cancelStage"
            @folder-picked="onFolderPicked"
            @closed="onInstallClosed"
        />

        <PluginConfirmDialog
            :open="confirmOpen"
            :preview="confirm?.preview ?? null"
            :run="runConfirm"
            :pause-note="pauseNote"
            :source-note="confirm?.source.kind === 'upload' ? confirm.source.note : ''"
            :hint="confirm?.hint ?? ''"
            :join="join"
            :origin-market="market.sourceOfUrl"
            @update:open="onConfirmOpenChange"
            @closed="onConfirmClosed"
        />

        <!-- 卸载在重启后删除安装目录且到重启前不能撤回，是收不回的确认：AlertDialog 加 run，进行中与失败原因都由它在框里写。 -->
        <AlertDialog
            v-model:open="uninstallOpen"
            :title="text('uninstall.title')"
            :confirm-label="text('row.uninstall')"
            :cancel-label="text('dialog.cancel')"
            :run="runUninstall"
            data-plugin-uninstall-dialog
            @closed="onUninstallClosed"
        >
            <template #description>
                <p v-if="uninstalling !== null" class="plugins-page__dialog-text">{{ text('uninstall.body', {id: uninstalling.id}) }}</p>
            </template>
        </AlertDialog>

        <AlertDialog
            v-model:open="restartOpen"
            :title="text('restart.title')"
            :confirm-label="text('restart.confirm')"
            :cancel-label="text('dialog.cancel')"
            :run="runRestart"
            data-plugins-restart-dialog
            @closed="focusRestartStatus"
        >
            <template #description>
                <p class="plugins-page__dialog-text">{{ text('restart.body') }}</p>
                <ul class="plugins-page__dialog-list" data-plugins-restart-work>
                    <li v-for="(line, index) in restartLines" :key="index">{{ line }}</li>
                </ul>
            </template>
        </AlertDialog>
    </div>
</template>

<style scoped>
.plugins-page {
    position: relative;
    height: 100%;
    min-height: 0;
    container-type: inline-size;
    color: var(--text-main);
}

/* 拖入的覆盖层：盖住整页、不收指针事件，松手仍落在页面根上。 */
.plugins-page__drop {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    /* 页面比视口高时整页正中可能在视口之外：文字靠上放。 */
    align-items: flex-start;
    justify-content: center;
    padding-top: var(--space-7);
    gap: var(--space-2);
    border: 2px dashed var(--accent-main);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
    color: var(--accent-text);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    pointer-events: none;
}

.plugins-page__drop-icon {
    font-size: 1.25em;
}

.plugins-page__split {
    display: flex;
    height: 100%;
    min-height: 0;
    gap: var(--space-5);
}

.plugins-page__main {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

/* 两侧留内边距防止贴边控件的焦点环被滚动容器裁切（同 ProvidersPage 与 ProfileSettingsPage）。 */
.plugins-page__scroll {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-4);
    overflow-y: auto;
    scrollbar-gutter: stable;
    padding: var(--space-2) var(--space-2) var(--space-5);
}

.plugins-page__note {
    display: flex;
    gap: var(--space-3);
    align-items: center;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.plugins-page__note--warning {
    color: var(--status-warning);
}

.plugins-page__note-icon {
    width: var(--text-sm);
    height: var(--text-sm);
    flex-shrink: 0;
}

.plugins-page__problem:empty {
    display: none;
}

.plugins-page__problem {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    overflow-wrap: anywhere;
}

/* 失败原因与对话框里的文字都是内容，要能复制（nb-ui 规范的“文字能否选中”）。 */
.plugins-page__problem-reason {
    margin: 0;
    user-select: text;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-danger);
}

.plugins-page__problem-line {
    margin: 0;
    user-select: text;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.plugins-page__notice {
    display: flex;
    min-height: 160px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-5);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    text-align: center;
    overflow-wrap: anywhere;
}

/* 读得快时不闪：加载指示约 200ms 后才显现。 */
.plugins-page__notice--delayed {
    animation: plugins-page-appear 0s linear 200ms both;
}

@keyframes plugins-page-appear {
    from {
        visibility: hidden;
    }

    to {
        visibility: visible;
    }
}

/*
 * 常驻、高度固定：有待生效的变化时整行铺底色，只换颜色与文字，不改高度，右栏的内容不跟着动。文字单行省略（全文在 title），
 * 窄页面也不折行，否则接上结果文字（liveNote）会把这一行撑高。
 */
.plugins-page__footer {
    display: flex;
    height: calc(var(--control-h-sm) + var(--space-4));
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    border-top: var(--border-w) solid var(--divider);
    background: transparent;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
    user-select: none;
    transition: color var(--motion-move) var(--ease-layout), background-color var(--motion-move) var(--ease-layout);
}

.plugins-page__footer--pending {
    background: var(--status-warning-bg);
    color: color-mix(in srgb, var(--status-warning) 75%, var(--text-main));
}

.plugins-page__footer-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}

/* 只为接住焦点（tabindex=-1），不是可操作的控件：不画焦点环。 */
.plugins-page__status {
    min-width: 0;
    flex: 1 1 0;
    overflow: hidden;
    outline: none;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.plugins-page__live-note {
    color: var(--text-secondary);
}

.plugins-page__restart {
    flex-shrink: 0;
}

.plugins-page__picker {
    display: none;
}

.plugins-page__dialog-text {
    margin: 0 0 var(--space-3);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.plugins-page__dialog-list {
    margin: var(--space-1) 0 0;
    padding-left: var(--space-5);
}

/* 页面不到 600px：左栏收成顶部下拉加“安装”（断点与 ProvidersPage、ProfileSettingsPage 一致）。 */
@container (max-width: 600px) {
    .plugins-page__rail {
        display: none;
    }

    .plugins-page__picker {
        display: flex;
        flex-shrink: 0;
        flex-direction: column;
        gap: var(--space-2);
        padding: 0 var(--space-2) var(--space-3);
        margin-bottom: var(--space-2);
        border-bottom: var(--border-w) solid var(--divider);
    }

    .plugins-page__picker-row {
        display: flex;
        min-width: 0;
        align-items: center;
        gap: var(--space-2);
    }

    .plugins-page__picker-select {
        min-width: 0;
        flex: 1 1 0;
    }

    .plugins-page__picker-actions {
        display: flex;
        min-width: 0;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
    }

    .plugins-page__picker-meta {
        font-size: var(--text-xs);
        color: var(--text-muted);
        user-select: none;
    }

    .plugins-page__picker-buttons {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-1);
    }
}
</style>
