<script setup lang="ts">
/**
 * 插件页右栏详情（同名 .md 的“详情”）：所选插件的头、状态区与属性清单三块。
 *
 * - 头：图标格、名称与一枚主徽标；第二行 id、版本与“已禁用”，同字号、基线对齐；
 * - 状态区：把命中的状态按主徽标的顺序画成行，第一行是主状态行（大图标、较大的标题、这块里唯一的实底主按钮），其余是次要行；
 *   可更新、检查失败、只有不兼容的新版本三种同一时刻只画一行（沿用旧详情的先后）；整块包在 `Collapsible` 里，同一个插件的状态
 *   出现或消失时高度过渡，收起期间保留上一次的行，免得先变空再收；
 * - 属性清单：来源、代码仓库、发布者、贡献，以及固定时的“版本：固定在 x”（带“取消固定”）；
 * - 被市场封禁的插件：开关与“固定”停用、不显示更新，封禁行写市场与原因（危险色），卸载照常；
 * - 内置插件只有名称、id、版本、“内置”徽标与说明，没有操作；
 * - 本组件不发请求：操作都经事件交给页面，页面决定忙与失败怎么处理。
 */
import {Badge, Button, Collapsible, DropdownMenu, IconButton, Switch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import FailureDetail from "nbook/ui/failure/FailureDetail.vue";
import type {PluginListEntry} from "../../shared/contracts";
import {bannedMarketsText, bansOf, contributionsText, isBanned as isBannedItem, isUninstalling, marketOriginText, notLoadedText, originText, pendingText, pluginIconOf, repositoryDisplay, safeRepositoryUrl, sourceFailureText, targetVersionOf, updatableVersion} from "../plugin-status";
import type {BadgeTone, MarketIdentity, PluginStatusKind, StatusView} from "../plugin-status";
import {usePluginsText} from "../text";

export interface ProblemLine {
    /** 对应问题的类别：入口没有运行或受阻、贡献被拒、消息目录没有取到。 */
    readonly group: "entries" | "contributions" | "catalogs";
    /** 等宽小标签：入口失败与受阻写入口名；贡献被拒写所属入口，顶层的写“清单”；消息目录写语言。 */
    readonly tag: string;
    /** 一句话说是什么事。 */
    readonly what: string;
    /** 原因：受阻原因、拒绝原因；`what` 已经说全时为 null。 */
    readonly why: string | null;
    /** 清单或目录哪里不合规，插件作者照着改；直接显示。 */
    readonly note: string | null;
    /** 诊断原文（激活错误的消息），收在“详情”里。 */
    readonly detail: string | null;
    /** 来自服务端的快照（不是本窗口随变化通知更新的）。 */
    readonly fromServer: boolean;
}

const props = defineProps<{
    item: PluginListEntry;
    name: string;
    description: string | null;
    status: StatusView;
    /** 服务端与本窗口的问题合起来、已拆成标签、事、原因的几条。 */
    problems: ReadonlyArray<ProblemLine>;
    /** 页面读到列表的时刻（毫秒）；有来自服务端的问题时，问题行写“服务端的问题截至”这个时刻。 */
    snapshotAt: number | null;
    /** 进行中的写操作（页面的 `busy`）：`toggle:<id>`、`update:<id>` 之类；只有正在操作的控件保持可聚焦，别的停用。 */
    busyKey: string | null;
    /** 这一次检查（手动）在进行：失败行的“重试”显示进行中。 */
    checking: boolean;
    /** 列表按界面语言连接。 */
    join: (parts: ReadonlyArray<string>) => string;
    /** 毫秒时刻写成界面语言里的日期时间。 */
    timeText: (at: number) => string;
    /** 封禁的市场（本地 key）写成给人看的名字。 */
    marketNameOf: (key: string) => string;
    /** 来源记录里的市场索引地址换成市场名；认不出（市场已被移除）时为 `null`，来源行退回写地址。 */
    originMarket: (url: string) => MarketIdentity | null;
}>();

const emit = defineEmits<{
    (event: "toggle", enabled: boolean): void;
    (event: "pin", pinned: boolean): void;
    (event: "uninstall"): void;
    (event: "update"): void;
    (event: "check-updates"): void;
}>();

const text = usePluginsText();
/** 开关停用的原因给读屏用：同页可能不止一份详情在过渡里，id 带插件 id。 */
const bannedToggleId = computed(() => `plugin-detail-banned-toggle-${props.item.id.replace(/[^a-z0-9-]/giu, "-")}`);

const isBuiltin = computed(() => props.item.source === "builtin");
const uninstalling = computed(() => isUninstalling(props.item));
const pinned = computed(() => props.item.pinned === true);
/** 本地来源的插件没有可跟踪的地方：不参与检查，固定也没有意义（服务端同样不检查它）。 */
const isLocal = computed(() => props.item.origin?.kind === "local");
const blockedFor = (key: string): boolean => props.busyKey !== null && props.busyKey !== key;
const updating = computed(() => props.busyKey === `update:${props.item.id}`);
const iconClass = computed(() => pluginIconOf(props.item));
const iconTone = computed(() => {
    if (isBuiltin.value) return "plugin-detail__icon-glyph--muted";
    if (props.problems.length > 0 || props.status.primary?.kind === "problem" || props.status.primary?.kind === "banned") return "plugin-detail__icon-glyph--danger";
    if (props.status.primary?.kind === "update") return "plugin-detail__icon-glyph--info";
    return "";
});

const banned = computed(() => isBannedItem(props.item));
const bans = computed(() => bansOf(props.item));
/** 加载状态：卸载中、本次启动已因封禁没加载（`notLoaded.code === "banned"`）、还在运行（下次启动起才不加载）三种说法。 */
const banLoadStateKey = computed(() => (uninstalling.value ? "detail.banLoadStateUninstalling" : props.item.notLoaded?.code === "banned" ? "detail.banLoadStateNotLoaded" : "detail.banLoadStateRunning"));

const notLoaded = computed(() => props.item.notLoaded);
/** 安全模式没加载是用户选的，封禁有自己的一行：两者都不算问题，不进“问题”行（封禁在封禁行里，安全模式写成一行说明）。 */
const notLoadedProblem = computed(() => (notLoaded.value !== null && notLoaded.value.code !== "safe-mode" && notLoaded.value.code !== "banned" ? notLoaded.value : null));

const info = computed(() => props.item.update ?? null);
const updateErrorLine = computed(() => {
    const error = info.value?.error;
    return error == null ? "" : sourceFailureText(text, error.code) ?? text("updateErrors.unknown", {code: error.code});
});

// ---- 状态区 ----
interface StatusSub {
    readonly text: string;
    readonly danger?: boolean;
    readonly attrs?: Readonly<Record<string, string>>;
}

/** 状态区的一行。内容在算出时就写成文字，收起期间缓存的行不再随插件变化。 */
interface StatusRow {
    readonly key: string;
    readonly kind: PluginStatusKind;
    readonly icon: string;
    readonly tone: BadgeTone;
    readonly title: string;
    readonly subs: ReadonlyArray<StatusSub>;
    readonly attrs: Readonly<Record<string, string>>;
    readonly problemLines: ReadonlyArray<ProblemLine>;
    readonly notLoaded: {readonly code: string; readonly text: string; readonly detail: string} | null;
}

const ROW_STYLE: Readonly<Record<PluginStatusKind, {readonly icon: string; readonly tone: BadgeTone}>> = {
    "pending": {icon: "i-lucide-rotate-cw", tone: "warning"},
    "banned": {icon: "i-lucide-shield-ban", tone: "danger"},
    "problem": {icon: "i-lucide-circle-alert", tone: "danger"},
    "update": {icon: "i-lucide-arrow-up-circle", tone: "info"},
    "check-failed": {icon: "i-lucide-triangle-alert", tone: "neutral"},
    "incompatible": {icon: "i-lucide-info", tone: "neutral"},
};

const UPDATE_LINE_KINDS: ReadonlyArray<PluginStatusKind> = ["update", "check-failed", "incompatible"];
const checkedSub = (): ReadonlyArray<StatusSub> => (info.value === null ? [] : [{text: text("rail.checkedAt", {time: props.timeText(info.value.checkedAt)})}]);

const statusRows = computed<ReadonlyArray<StatusRow>>(() => {
    if (isBuiltin.value) return [];
    const rows: StatusRow[] = [];
    let updateLineDrawn = false;
    const base = (kind: PluginStatusKind, key: string, title: string, subs: ReadonlyArray<StatusSub>, attrs: Record<string, string>, extra: Partial<StatusRow> = {}): StatusRow =>
        ({key, kind, ...ROW_STYLE[kind], title, subs, attrs, problemLines: [], notLoaded: null, ...extra});
    for (const kind of props.status.kinds) {
        if (UPDATE_LINE_KINDS.includes(kind)) {
            // 可更新、检查失败、只有不兼容的新版本同一时刻只画一行：先到先得（顺序就是主徽标的顺序）。
            if (updateLineDrawn) continue;
            updateLineDrawn = true;
        }
        if (kind === "pending") {
            for (const change of props.item.pending) {
                rows.push(base(kind, `pending:${change.kind}`, pendingText(text, change, props.item.version),
                    change.kind === "upgrade" ? [{text: text("detail.status.running", {version: props.item.version})}] : [], {"data-plugin-pending": change.kind}));
            }
        } else if (kind === "banned") {
            rows.push(base(kind, "banned", text("status.bannedBy", {market: bannedMarketsText(props.item, {marketNameOf: props.marketNameOf, join: props.join})}), [
                ...bans.value.map((ban) => ({text: `${props.marketNameOf(ban.market)}：${ban.reason}`, danger: true, attrs: {"data-plugin-ban-item": ban.market}})),
                {text: text(banLoadStateKey.value)},
            ], {"data-plugin-banned-row": ""}));
        } else if (kind === "problem") {
            const count = props.status.problemCount;
            rows.push(base(kind, "problem", text("status.problems", {count}),
                props.snapshotAt !== null && props.problems.some((line) => line.fromServer) ? [{text: text("detail.problemsSnapshotAt", {time: props.timeText(props.snapshotAt)}), attrs: {"data-plugin-problems-snapshot": ""}}] : [], {}, {
                    problemLines: props.problems,
                    notLoaded: notLoadedProblem.value === null ? null : {code: notLoadedProblem.value.code, text: notLoadedText(text, notLoadedProblem.value.code), detail: notLoadedProblem.value.detail},
                }));
        } else if (kind === "update") {
            const latest = updatableVersion(props.item) ?? "";
            rows.push(base(kind, "update", text("status.updatable", {version: latest}), [{text: text("detail.status.current", {version: targetVersionOf(props.item)})}, ...checkedSub()], {"data-plugin-update": latest}));
        } else if (kind === "check-failed") {
            rows.push(base(kind, "check-failed", updateErrorLine.value, checkedSub(), {"data-plugin-update-error": info.value?.error?.code ?? ""}));
        } else {
            const newest = info.value?.newestIncompatible ?? "";
            rows.push(base(kind, "incompatible", text("status.incompatibleLine", {version: newest}), checkedSub(), {"data-plugin-incompatible": newest}));
        }
    }
    return rows;
});

/** 状态区开着：有行要画。收起期间还画着上一次的行，高度收完才没有。 */
const shownRows = ref<ReadonlyArray<StatusRow>>(statusRows.value);
watch(statusRows, (rows) => {
    if (rows.length > 0) shownRows.value = rows;
});
const statusOpen = computed(() => statusRows.value.length > 0);

// ---- 属性清单 ----
const origin = computed(() => props.item.origin ?? null);
/** 来源是市场时写市场（与安装确认框同一个函数），不写索引地址；市场已被移除时退回地址。 */
const originLine = computed(() => {
    const from = origin.value;
    if (from === null) return "";
    const market = from.kind === "market" ? props.originMarket(from.market) : null;
    return market === null ? originText(text, from) : marketOriginText(text, market);
});
const repositoryLink = computed(() => (props.item.repository == null ? null : safeRepositoryUrl(props.item.repository)));
const pinDisabledReason = computed(() => (isLocal.value ? text("detail.localState") : banned.value ? text("detail.bannedPin") : undefined));

const propItems = computed<Array<{key: string; label: string; value: string}>>(() => [
    ...(origin.value !== null ? [{key: "origin", label: text("detail.props.origin"), value: originLine.value}] : []),
    ...(props.item.repository ? [{key: "repository", label: text("detail.repository"), value: repositoryDisplay(props.item.repository)}] : []),
    ...(props.item.publisher ? [{key: "publisher", label: text("detail.publisher"), value: props.item.publisher}] : []),
    ...(props.item.contributes ? [{key: "contributes", label: text("detail.props.contributes"), value: contributionsText(text, props.item.contributes, props.join)}] : []),
    // 固定不是状态，只在这一行写；缺省（未固定）不写。本地来源写它不参与检查更新。
    ...(isLocal.value ? [{key: "local", label: text("detail.props.version"), value: text("detail.localState")}] : pinned.value ? [{key: "pinned", label: text("detail.props.version"), value: text("detail.props.pinnedAt", {version: props.item.version})}] : []),
]);

const menuItems = computed<DropdownMenuItemData[]>(() => [
    {id: pinned.value ? "unpin" : "pin", label: text(pinned.value ? "detail.unpin" : "detail.pin"), iconClass: pinned.value ? "i-lucide-pin-off" : "i-lucide-pin", disabled: isLocal.value || banned.value, title: pinDisabledReason.value},
    {id: "sep", label: "", separator: true},
    {id: "uninstall", label: text("row.uninstall"), iconClass: "i-lucide-trash-2", tone: "danger"},
]);

function onMenuSelect(id: string): void {
    if (props.busyKey !== null) return;
    if (id === "pin") emit("pin", true);
    else if (id === "unpin") emit("pin", false);
    else if (id === "uninstall") emit("uninstall");
}
</script>

<template>
    <article class="plugin-detail" :data-plugin-detail="item.id" :data-plugin-source="item.source" :data-plugin-banned="banned ? bans[0]!.market : undefined">
        <header class="plugin-detail__head">
            <div class="plugin-detail__icon-box" aria-hidden="true">
                <span :class="[iconClass, iconTone]" class="plugin-detail__icon-glyph" />
            </div>

            <div class="plugin-detail__identity">
                <div class="plugin-detail__line1">
                    <h3 class="plugin-detail__title" data-plugin-display-name>{{ name }}</h3>
                    <Badge v-if="isBuiltin" size="sm" variant="soft" tone="neutral" data-plugin-builtin-badge>{{ text("row.builtin") }}</Badge>
                    <Badge
                        v-else-if="status.primary !== null"
                        size="sm"
                        :variant="status.primary.variant"
                        :tone="status.primary.tone"
                        :data-plugin-primary-badge="status.primary.kind"
                    >
                        {{ status.primary.text }}
                    </Badge>
                </div>
                <p class="plugin-detail__line2" data-plugin-detail-subline>
                    <span class="plugin-detail__id select-text">{{ item.id }}</span>
                    <span class="plugin-detail__dot" aria-hidden="true">·</span>
                    <span class="plugin-detail__version select-text">{{ item.version }}</span>
                    <template v-if="status.disabled">
                        <span class="plugin-detail__dot" aria-hidden="true">·</span>
                        <span class="plugin-detail__disabled" data-plugin-disabled-note>{{ text("status.disabled") }}</span>
                    </template>
                </p>
            </div>

            <div v-if="!isBuiltin && !uninstalling" class="plugin-detail__actions">
                <!-- 封禁的插件开关停用：用 span 带提示文字，停用的控件自己收不到悬停。 -->
                <span class="plugin-detail__switch-wrap" :title="banned ? text('detail.bannedToggle') : undefined">
                    <Switch
                        :model-value="item.state === 'enabled'"
                        :disabled="banned || blockedFor(`toggle:${item.id}`)"
                        :aria-label="text('row.toggle', {id: item.id})"
                        :aria-describedby="banned ? bannedToggleId : undefined"
                        data-plugin-toggle
                        @update:model-value="(value: boolean) => emit('toggle', value)"
                    />
                    <span v-if="banned" :id="bannedToggleId" hidden>{{ text("detail.bannedToggle") }}</span>
                </span>
                <DropdownMenu align="end" :items="menuItems" :disabled="busyKey !== null" @select="onMenuSelect">
                    <IconButton
                        size="sm"
                        variant="default"
                        icon-class="i-lucide-ellipsis"
                        :disabled="busyKey !== null"
                        :aria-label="text('detail.moreLabel', {id: item.id})"
                        data-plugin-more
                    />
                    <template #item="{item: menu}">
                        <span
                            class="nb-ui-menu-item__label"
                            :data-plugin-pin="menu.id === 'pin' ? '' : undefined"
                            :data-plugin-unpin="menu.id === 'unpin' ? '' : undefined"
                            :data-plugin-uninstall="menu.id === 'uninstall' ? '' : undefined"
                        >{{ menu.label }}</span>
                    </template>
                </DropdownMenu>
            </div>
        </header>

        <p v-if="description" class="plugin-detail__desc select-text" data-plugin-description>{{ description }}</p>
        <p v-if="notLoaded !== null && notLoaded.code === 'safe-mode'" class="plugin-detail__note" :data-plugin-not-loaded="notLoaded.code">{{ notLoadedText(text, notLoaded.code) }}</p>

        <Collapsible v-if="!isBuiltin" :open="statusOpen" class="plugin-detail__status-collapse">
            <div class="plugin-detail__status" data-plugin-status-area>
                <section
                    v-for="(row, index) in shownRows"
                    :key="row.key"
                    class="plugin-detail__status-row"
                    :class="[index === 0 ? 'plugin-detail__status-row--main' : '', `plugin-detail__status-row--${row.tone}`]"
                    :data-plugin-status-row="row.kind"
                    :data-plugin-status-main="index === 0 ? '' : undefined"
                    v-bind="row.attrs"
                >
                    <span class="plugin-detail__status-icon" aria-hidden="true"><span :class="row.icon" /></span>
                    <div class="plugin-detail__status-body">
                        <p class="plugin-detail__status-title select-text">{{ row.title }}</p>
                        <p v-for="sub in row.subs" :key="sub.text" class="plugin-detail__status-sub select-text" :class="{'plugin-detail__status-sub--danger': sub.danger === true}" v-bind="sub.attrs">{{ sub.text }}</p>
                        <div v-if="row.notLoaded !== null" class="plugin-detail__problem" :data-plugin-not-loaded="row.notLoaded.code">
                            <p class="plugin-detail__problem-what select-text">{{ row.notLoaded.text }}</p>
                            <p v-if="row.notLoaded.detail" class="plugin-detail__problem-why select-text">{{ row.notLoaded.detail }}</p>
                        </div>
                        <div v-for="line in row.problemLines" :key="`${line.tag}|${line.what}|${line.why ?? ''}|${line.note ?? ''}`" class="plugin-detail__problem" :data-plugin-problems="line.group" data-plugin-problem-line>
                            <p class="plugin-detail__problem-what select-text">
                                <code class="plugin-detail__problem-tag" data-plugin-problem-tag>{{ line.tag }}</code>
                                <span>{{ line.what }}</span>
                            </p>
                            <p v-if="line.why !== null" class="plugin-detail__problem-why select-text">{{ line.why }}</p>
                            <p v-if="line.note !== null" class="plugin-detail__problem-why select-text">{{ line.note }}</p>
                            <FailureDetail :detail="line.detail" align="start" />
                        </div>
                    </div>
                    <div class="plugin-detail__status-action">
                        <Button
                            v-if="row.kind === 'update'"
                            size="sm"
                            :variant="index === 0 ? 'primary' : 'secondary'"
                            :loading="updating"
                            :disabled="blockedFor(`update:${item.id}`)"
                            data-plugin-update-run
                            @click="emit('update')"
                        >
                            {{ updating ? text("detail.updating") : text("detail.updateRun") }}
                        </Button>
                        <Button v-else-if="row.kind === 'check-failed'" size="sm" variant="secondary" :loading="checking" :disabled="busyKey !== null && !checking" data-plugin-retry-check @click="emit('check-updates')">
                            {{ text("detail.retry") }}
                        </Button>
                        <Button v-else-if="row.kind === 'banned' && !uninstalling" size="sm" variant="ghost" class="plugin-detail__danger-btn" :disabled="busyKey !== null" data-plugin-banned-uninstall @click="emit('uninstall')">
                            {{ text("row.uninstall") }}
                        </Button>
                    </div>
                </section>
            </div>
        </Collapsible>

        <div v-if="!isBuiltin && propItems.length > 0" class="plugin-detail__props" data-plugin-props>
            <dl class="plugin-detail__props-grid">
                <template v-for="entry in propItems" :key="entry.key">
                    <dt class="plugin-detail__props-key">{{ entry.label }}</dt>
                    <dd class="plugin-detail__props-value">
                        <span v-if="entry.key === 'origin'" class="select-text" :data-plugin-origin="origin?.kind">{{ entry.value }}</span>
                        <span v-else-if="entry.key === 'repository'" data-plugin-repository>
                            <a v-if="repositoryLink !== null" class="plugin-detail__link select-text" :href="repositoryLink" target="_blank" rel="noopener noreferrer" data-plugin-repository-link>
                                <span>{{ entry.value }}</span>
                                <span class="i-lucide-external-link plugin-detail__link-icon" aria-hidden="true" />
                            </a>
                            <span v-else class="select-text">{{ item.repository }}</span>
                        </span>
                        <span v-else-if="entry.key === 'publisher'" class="select-text" data-plugin-publisher>{{ entry.value }}</span>
                        <span v-else-if="entry.key === 'contributes'" class="select-text" data-plugin-contributes>{{ entry.value }}</span>
                        <span v-else-if="entry.key === 'pinned'" class="plugin-detail__pinned" data-plugin-pinned>
                            <span>{{ entry.value }}</span>
                            <Button size="xs" variant="ghost" :disabled="banned || busyKey !== null || uninstalling" :title="pinDisabledReason" data-plugin-pinned-unpin @click="emit('pin', false)">{{ text("detail.unpin") }}</Button>
                        </span>
                        <span v-else>{{ entry.value }}</span>
                    </dd>
                </template>
            </dl>
        </div>
    </article>
</template>

<style scoped>
.plugin-detail {
    display: flex;
    max-width: 720px;
    flex-direction: column;
    gap: var(--space-5);
    user-select: none;
}

.plugin-detail__head {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

.plugin-detail__icon-box {
    display: inline-flex;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    color: var(--text-main);
}

.plugin-detail__icon-glyph {
    width: 20px;
    height: 20px;
}

.plugin-detail__icon-glyph--muted {
    color: var(--text-muted);
}

.plugin-detail__icon-glyph--info {
    color: var(--status-info);
}

.plugin-detail__icon-glyph--danger {
    color: var(--status-danger);
}

.plugin-detail__identity {
    display: flex;
    min-width: 0;
    flex: 1 1 0;
    flex-direction: column;
    gap: 2px;
}

.plugin-detail__line1 {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.plugin-detail__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 1.3;
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* id、版本与“已禁用”同一字号、同一条基线：等宽的 id 与别的字体对齐时不上浮。 */
.plugin-detail__line2 {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1);
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
}

.plugin-detail__id {
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
}

.plugin-detail__version {
    font-variant-numeric: tabular-nums;
}

.plugin-detail__dot {
    color: var(--text-muted);
}

.plugin-detail__disabled {
    color: var(--text-secondary);
}

.plugin-detail__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
}

.plugin-detail__desc {
    max-width: 34em;
    margin: calc(-1 * var(--space-2)) 0 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

/* 状态区：主状态行在上，次要行是 40px 的细行；行之间只有发丝线。 */
.plugin-detail__status {
    display: flex;
    flex-direction: column;
    border-block: var(--border-w) solid var(--divider);
}

.plugin-detail__status-row {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) auto;
    align-items: start;
    gap: var(--space-3);
    min-height: 40px;
    padding-block: var(--space-2);
    --nb-status-tone: var(--text-secondary);
}

.plugin-detail__status-row + .plugin-detail__status-row {
    border-top: var(--border-w) solid var(--divider);
}

.plugin-detail__status-row--warning {
    --nb-status-tone: var(--status-warning);
}

.plugin-detail__status-row--danger {
    --nb-status-tone: var(--status-danger);
}

.plugin-detail__status-row--info {
    --nb-status-tone: var(--status-info);
}

.plugin-detail__status-icon {
    display: inline-flex;
    width: 24px;
    height: 24px;
    align-items: center;
    justify-content: center;
    justify-self: center;
    color: var(--nb-status-tone);
}

.plugin-detail__status-icon > span {
    width: 16px;
    height: 16px;
}

.plugin-detail__status-row--main {
    padding-block: var(--space-3);
}

.plugin-detail__status-row--main .plugin-detail__status-icon {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--nb-status-tone) 14%, transparent);
}

.plugin-detail__status-row--main .plugin-detail__status-icon > span {
    width: 18px;
    height: 18px;
}

.plugin-detail__status-body {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.plugin-detail__status-title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.plugin-detail__status-row--main .plugin-detail__status-title {
    font-size: var(--text-md);
}

.plugin-detail__status-sub {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.plugin-detail__status-sub--danger {
    color: var(--status-danger);
}

.plugin-detail__status-action {
    display: inline-flex;
    min-height: var(--control-h-sm);
    align-items: center;
    justify-content: flex-end;
}

.plugin-detail__danger-btn {
    color: var(--status-danger);
}

/* 一条问题：等宽小标签加一句事，原因在下一行。 */
.plugin-detail__problem {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding-top: var(--space-2);
}

.plugin-detail__problem-what {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: var(--space-2);
    margin: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.plugin-detail__problem-tag {
    flex-shrink: 0;
    padding: 0 var(--space-1);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--text-secondary);
}

.plugin-detail__problem-why {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.4;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

/* 停用的开关收不到悬停：提示文字挂在外面这一层。 */
.plugin-detail__switch-wrap {
    display: inline-flex;
    align-items: center;
}

.plugin-detail__props {
    min-width: 0;
    padding-top: var(--space-1);
}

.plugin-detail__props-grid {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-4) var(--space-5);
    margin: 0;
}

.plugin-detail__props-key {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.plugin-detail__props-value {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    user-select: text;
    white-space: pre-wrap;
}

.plugin-detail__pinned {
    display: inline-flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.plugin-detail__link {
    display: inline-flex;
    max-width: 100%;
    align-items: center;
    gap: var(--space-1);
    color: var(--accent-text);
    text-decoration: none;
    overflow-wrap: anywhere;
}

.plugin-detail__link:hover {
    text-decoration: underline;
}

.plugin-detail__link-icon {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
}

.plugin-detail__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    overflow-wrap: anywhere;
}

@container (max-width: 500px) {
    .plugin-detail__head {
        flex-wrap: wrap;
    }

    .plugin-detail__actions {
        margin-left: auto;
    }

    .plugin-detail__status-row {
        grid-template-columns: 32px minmax(0, 1fr);
    }

    .plugin-detail__status-action {
        grid-column: 2;
        justify-content: flex-start;
    }
}
</style>
