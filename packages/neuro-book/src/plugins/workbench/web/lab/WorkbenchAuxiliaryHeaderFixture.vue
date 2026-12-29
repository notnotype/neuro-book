<script setup lang="ts">
/**
 * 右栏自适应两层壳层与编辑器标题「本章剧情」分屏开关 Lab 场景（w00076/t05 定案）：
 * - 单视图极简态（仅「对话」1 个有成员容器）：自动隐藏第一层区域切换栏，顶行 100% 交给 46px 单行 Bot 顶头（`[ 头像 星璃 ▾ ]` + 分区浮片 + `+`），点标题弹出 Bot 名单浮层；
 * - 多视图两层分离态（≥2 个有成员容器）：顶部浮现 36px 区域切换栏（只显示容器/工具名，绝不混入具体 Bot 人名；2 项直排无 `⋯`，≥3 项带 `⋯` 更多菜单），下方严格分离为 34px 活动视图自身内容头；
 * - 正文编辑器标题栏带字开关 `「本章剧情」`（`TitleActions` `showLabel: true`，常规态、`aria-pressed="true"` 分屏开启态、无章节禁用态）；
 * - 窄宽（336/335/310/260）与英文（en-US）各档切换均 0px 零挪位、零溢出。
 */
import {IconButton, Popover} from "@notnotype/nb-ui/components";
import {onMounted, reactive, ref, useTemplateRef} from "vue";

import {useLabEventSink, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {workbenchText, type WorkbenchTextKey} from "nbook/plugins/workbench/shared/text";
import type {AuxiliaryHeaderEntry} from "nbook/plugins/workbench/web/auxiliary-header";
import WorkbenchAuxiliaryHeader from "nbook/plugins/workbench/web/components/WorkbenchAuxiliaryHeader.vue";
import WorkbenchPanelHead from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import type {PanelHeadSlots} from "nbook/plugins/workbench/web/views/view-head";
import TitleActions from "nbook/ui/menus/TitleActions.vue";
import type {TitleActionsModel} from "nbook/ui/menus/title-actions";

import {provideWorkbenchText, workbenchSceneLocale} from "./workbench-text";

const props = defineProps<LabFixtureProps>();
const locale = workbenchSceneLocale(props.scene);
const text = provideWorkbenchText(locale);
const message = (key: WorkbenchTextKey, params?: Readonly<Record<string, string | number>>): string => text.t(workbenchText(key, params));
const AVATAR = new URL("../../../bots/builtin/lyra/avatar.webp", import.meta.url).href;
const english = locale === "en-US";
const sink = useLabEventSink();

const labels = {
    group: message("shell.auxiliaryHeader.label"),
    more: message("shell.auxiliaryHeader.more"),
    moreWaiting: message("shell.auxiliaryHeader.moreWaiting"),
    menu: message("shell.auxiliaryHeader.menu"),
    search: message("shell.auxiliaryHeader.search"),
    clear: message("shell.auxiliaryHeader.clear"),
    builtin: message("shell.auxiliaryHeader.builtin"),
    plugins: message("shell.auxiliaryHeader.plugins"),
    empty: message("shell.auxiliaryHeader.empty"),
    pin: message("shell.auxiliaryHeader.pin"),
    unpin: message("shell.auxiliaryHeader.unpin"),
    moreCurrent: (name: string) => message("shell.auxiliaryHeader.moreCurrent", {name}),
    waiting: (name: string, count: number) => message("shell.auxiliaryHeader.waiting", {name, count}),
    rowMenu: (name: string) => message("shell.auxiliaryHeader.rowMenu", {name}),
};

type ViewId = "chat" | "plot" | "canon" | "flow" | "external" | "acme.stats";
type BotId = "lyra" | "mori" | "qiao";
type BotFace = "chat" | "delegates" | "memory";

interface BotProfile {
    readonly id: BotId;
    readonly name: string;
    readonly role: string;
    readonly initial: string;
    readonly avatar: string | null;
    readonly waiting: number;
}

const BOTS: ReadonlyArray<BotProfile> = english
    ? [
        {id: "lyra", name: "Lumi", role: "Chief Story Partner · Ch.12 Active", initial: "L", avatar: AVATAR, waiting: 0},
        {id: "mori", name: "Mori", role: "Canon & Timeline Auditor", initial: "M", avatar: null, waiting: 1},
        {id: "qiao", name: "Qiao", role: "Prose Rhythm Polisher", initial: "Q", avatar: null, waiting: 0},
    ]
    : [
        {id: "lyra", name: "星璃", role: "主笔搭子 · 第十二章跟进中", initial: "星", avatar: AVATAR, waiting: 0},
        {id: "mori", name: "墨离", role: "设定与时间线校对", initial: "墨", avatar: null, waiting: 1},
        {id: "qiao", name: "阿樵", role: "对白与文风润色", initial: "樵", avatar: null, waiting: 0},
    ];

const FACES: ReadonlyArray<{readonly id: BotFace; readonly label: string; readonly icon: string; readonly count?: number}> = english
    ? [
        {id: "chat", label: "Chat", icon: "i-lucide-message-square"},
        {id: "delegates", label: "Tasks", icon: "i-lucide-clipboard-list", count: 1},
        {id: "memory", label: "Memory", icon: "i-lucide-folder-heart"},
    ]
    : [
        {id: "chat", label: "聊天", icon: "i-lucide-message-square"},
        {id: "delegates", label: "委托单", icon: "i-lucide-clipboard-list", count: 1},
        {id: "memory", label: "记忆", icon: "i-lucide-folder-heart"},
    ];

interface Island {
    readonly key: string;
    readonly width: number;
    readonly caption: string;
    readonly containers: ReadonlyArray<ViewId>;
    readonly openMore: boolean;
    current: ViewId;
    pinned: string[];
    readonly waiting: Readonly<Record<string, number>>;
    botId: BotId;
    face: BotFace;
    rosterOpen: boolean;
    slots: PanelHeadSlots | null;
}

const ALL_CONTAINERS: ReadonlyArray<ViewId> = ["chat", "plot", "canon", "flow", "external", "acme.stats"];

function island(key: string, width: number, caption: string, over: Partial<Island> = {}): Island {
    return {
        key,
        width,
        caption,
        containers: ALL_CONTAINERS,
        openMore: false,
        current: "chat",
        pinned: [],
        waiting: {},
        botId: "lyra",
        face: "chat",
        rosterOpen: false,
        slots: null,
        ...over,
    };
}

const SCENES: Readonly<Record<string, () => Island[]>> = {
    single: () => [
        island("single-default", 380, "380 · 单视图极简态（默认仅「对话」，隐藏第一层，46px 单行顶头）", {containers: ["chat"]}),
        island("single-roster", 380, "380 · 单视图极简态（点「星璃 ▾」展开 Bot 名单切换）", {containers: ["chat"], rosterOpen: true, waiting: {chat: 1}}),
    ],
    board: () => [
        island("b-single", 380, "380 · 单视图极简态（仅对话 1 个容器，自动隐藏第一层）", {containers: ["chat"]}),
        island("b-pair", 380, "380 · 双视图两层分离（对话 + 此刻与设定，无「更多」按钮，0 人名混排）", {containers: ["chat", "canon"]}),
        island("b-multi-chat", 380, "380 · 多视图两层分离（看着对话：36px 区域层 + 34px Bot 内容头）"),
        island("b-multi-plot", 380, "380 · 多视图两层分离（切到本章剧情：第一层 0px 挪位，下方切换章节头）", {current: "plot"}),
        island("b-pinned", 480, "480 · 宽栏全展开（钉选字数统计 + 分区文字全显 + 待处理提醒圆点）", {pinned: ["acme.stats"], waiting: {chat: 2, flow: 1}}),
    ],
    more: () => [
        island("more-open", 380, "380 · 「更多」浮层展开（内置工具与扩展插件分组、筛选、钉选与菜单）", {
            openMore: true,
            pinned: ["acme.stats"],
            waiting: {flow: 1},
        }),
    ],
    narrow: () => [
        island("n-single-310", 310, "310 · 单视图紧凑态（分区收为纯图标）", {containers: ["chat"]}),
        island("n-336", 336, "336 · 两层全名态（本章剧情全称）", {containers: ["chat", "plot", "flow"]}),
        island("n-335", 335, "335 · 两层短名态（本章剧情 → 剧情）", {containers: ["chat", "plot", "flow"]}),
        island("n-260", 260, "260 · 极窄纯图标第一层（data-compact）", {containers: ["chat", "plot", "flow"]}),
    ],
    english: () => [
        island("en-single", 380, "380 · Single-view slim (Tier 1 hidden, Lumi ▾)", {containers: ["chat"]}),
        island("en-multi", 380, "380 · Two-tier separated (Chat + This Chapter + More)"),
        island("en-narrow", 310, "310 · Narrow short label (Plot)", {containers: ["chat", "plot", "flow"]}),
        island("en-pinned", 480, "480 · Wide pinned Workflows + full section labels", {pinned: ["flow"], waiting: {chat: 3, canon: 1}}),
    ],
};

const islands = reactive((SCENES[props.scene] ?? SCENES.board!)());
const splitOpen = ref(true);

const VIEW_META: Readonly<Record<ViewId, {readonly zh: string; readonly en: string; readonly icon: string; readonly role: "chat" | "plot" | "tool"; readonly external?: boolean; readonly detailZh?: string; readonly detailEn?: string}>> = {
    chat: {zh: "对话", en: "Chat", icon: "i-lucide-messages-square", role: "chat"},
    plot: {zh: "本章剧情", en: "This Chapter", icon: "i-lucide-scroll-text", role: "plot"},
    canon: {zh: "此刻与设定", en: "Now & Canon", icon: "i-lucide-book-marked", role: "tool"},
    flow: {zh: "工作流", en: "Workflows", icon: "i-lucide-workflow", role: "tool", detailZh: "1 次等你处理", detailEn: "1 waiting for you"},
    external: {zh: "外部 Agent", en: "External Agents", icon: "i-lucide-plug", role: "tool"},
    "acme.stats": {zh: "字数统计", en: "Word Stats", icon: "i-lucide-chart-line", role: "tool", external: true, detailZh: "acme.stats", detailEn: "acme.stats"},
};

function viewLabel(id: ViewId): string {
    const meta = VIEW_META[id];
    return english ? meta.en : meta.zh;
}

function entriesOf(at: Island): AuxiliaryHeaderEntry[] {
    return at.containers.map((id): AuxiliaryHeaderEntry => {
        const meta = VIEW_META[id];
        const label = viewLabel(id);
        return {
            id,
            label,
            icon: meta.icon,
            tooltip: label,
            viewId: id,
            current: at.current === id,
            pressed: at.current === id,
            role: meta.role,
            ...(meta.role === "plot" ? {shortLabel: message("shell.auxiliaryHeader.short.plot")} : {}),
            detail: (english ? meta.detailEn : meta.detailZh) ?? null,
            waiting: at.waiting[id] ?? 0,
            external: meta.external === true,
            pinned: at.pinned.includes(id),
        };
    });
}

function activeBot(at: Island): BotProfile {
    return BOTS.find((bot) => bot.id === at.botId) ?? BOTS[0]!;
}

function headTabsOf(at: Island) {
    const id = at.current;
    const meta = VIEW_META[id];
    if (id === "chat") {
        const bot = activeBot(at);
        return [{id: `view:${id}`, label: bot.name, icon: meta.icon}];
    }
    return [{id: `view:${id}`, label: viewLabel(id), icon: meta.icon}];
}

function frameActionsOf() {
    return [
        {id: "float", label: english ? "Float Window" : "独立浮窗", icon: "i-lucide-picture-in-picture-2", disabled: false},
        {id: "maximize", label: english ? "Maximize" : "最大化", icon: "i-lucide-maximize-2", disabled: false},
    ];
}

function editorTitleModel(pressed: boolean, disabled = false): TitleActionsModel {
    const title = english ? "This Chapter" : "本章剧情";
    const reason = disabled
        ? (english ? "Open a chapter manuscript first to view This Chapter" : "先打开一章正文才能对照本章剧情")
        : null;
    return {
        buttons: [
            {
                key: "nbook.plot.title.cheat",
                command: "nbook.plot.toggle-chapter-cheat",
                title,
                icon: "i-lucide-scroll-text",
                showLabel: true,
                disabledReason: reason,
                pressed: disabled ? false : pressed,
            },
            {
                key: "nbook.editor.split-right",
                command: "nbook.editor.split-right",
                title: english ? "Split Right" : "向右拆分编辑器",
                icon: "i-lucide-columns-2",
                disabledReason: null,
            },
        ],
        menu: [[{
            key: "nbook.writing.draft",
            command: "nbook.writing.draft",
            title: english ? "Draft This Chapter…" : "写这一章…",
            icon: "i-lucide-sparkles",
            disabledReason: null,
        }]],
    };
}

function onHeadActivate(at: Island): void {
    if (at.current !== "chat") return;
    at.rosterOpen = !at.rosterOpen;
    sink("roster-toggle", {island: at.key, open: at.rosterOpen});
}

function pickBot(at: Island, botId: BotId): void {
    at.botId = botId;
    at.rosterOpen = false;
    sink("select-bot", {island: at.key, botId});
}

const root = useTemplateRef<HTMLElement>("root");
onMounted(() => {
    for (const element of root.value?.querySelectorAll<HTMLElement>("[data-lab-open-more] [data-auxiliary-more]") ?? []) element.click();
});
</script>

<template>
    <div ref="root" data-lab-subject class="grid min-h-[640px] w-full content-start gap-6 bg-(--shell-ground,var(--bg-panel)) p-6 text-(--text-main)">
        <!-- 单视图场景同步展示：IDE 正文编辑器标题栏「本章剧情」对称向右分屏开关（常规态 / 分屏按下态 / 无章节禁用态） -->
        <section v-if="props.scene === 'single'" class="grid w-full max-w-3xl gap-2" data-lab-editor-title-preview>
            <div class="text-xs text-(--text-muted)">
                {{ english ? "IDE Prose Editor Title Action Bar · 'This Chapter' Right-Split Symmetric Toggle" : "IDE 正文编辑器标题动作栏 · 「本章剧情」向右分屏对称开关（未按下 / 已分屏按下 / 未开章节禁用）" }}
            </div>
            <div class="grid gap-2 sm:grid-cols-3">
                <div class="flex h-[38px] items-center justify-between gap-2 rounded-[10px] bg-(--panel-surface,var(--bg-panel)) px-3 shadow-[0_0_0_1px_var(--divider)]">
                    <span class="flex min-w-0 items-center gap-1.5 truncate text-[12.5px] font-medium text-(--text-main)">
                        <span class="i-lucide-file-text size-3.5 shrink-0 text-(--text-muted)" aria-hidden="true" />
                        <span class="truncate">{{ english ? "Ch.12 Tide Watch" : "第十二章 潮声怀表" }}</span>
                    </span>
                    <TitleActions :model="editorTitleModel(false)" identity="lab:closed" :more-label="labels.more" @run="(k) => sink('editor-action', k)" />
                </div>
                <div class="flex h-[38px] items-center justify-between gap-2 rounded-[10px] bg-(--panel-surface,var(--bg-panel)) px-3 shadow-[0_0_0_1px_var(--divider)]">
                    <span class="flex min-w-0 items-center gap-1.5 truncate text-[12.5px] font-medium text-(--text-main)">
                        <span class="i-lucide-file-text size-3.5 shrink-0 text-(--text-muted)" aria-hidden="true" />
                        <span class="truncate">{{ english ? "Ch.12 (Split Open)" : "第十二章（已分屏）" }}</span>
                    </span>
                    <TitleActions :model="editorTitleModel(splitOpen)" identity="lab:open" :more-label="labels.more" @run="() => (splitOpen = !splitOpen)" />
                </div>
                <div class="flex h-[38px] items-center justify-between gap-2 rounded-[10px] bg-(--panel-surface,var(--bg-panel)) px-3 shadow-[0_0_0_1px_var(--divider)]">
                    <span class="flex min-w-0 items-center gap-1.5 truncate text-[12.5px] text-(--text-muted)">
                        <span class="i-lucide-compass size-3.5 shrink-0" aria-hidden="true" />
                        <span class="truncate">{{ english ? "Welcome (No Chapter)" : "欢迎页（无正文）" }}</span>
                    </span>
                    <TitleActions :model="editorTitleModel(false, true)" identity="lab:disabled" :more-label="labels.more" @run="(k) => sink('editor-action', k)" />
                </div>
            </div>
        </section>

        <div class="flex w-full flex-wrap content-start gap-6">
            <figure v-for="at in islands" :key="at.key" class="m-0 grid max-w-full gap-2" :style="{width: `${String(at.width)}px`}">
                <figcaption class="text-xs leading-snug text-(--text-muted)">{{ at.caption }}</figcaption>
                <section
                    class="lab-aux-island flex flex-col overflow-hidden rounded-[12px] bg-(--panel-surface,var(--bg-panel)) shadow-[0_0_0_1px_var(--divider)]"
                    :class="at.openMore ? 'h-[540px]' : at.rosterOpen ? 'h-[430px]' : 'h-[356px]'"
                    :data-lab-open-more="at.openMore ? '' : undefined"
                    :data-lab-panel="at.width"
                    :data-lab-tier-count="at.containers.length >= 2 ? 2 : 1"
                >
                    <!-- 第一层区域切换栏：仅在右栏有 ≥2 个容器时优雅浮现（36px）；只有 1 个容器时自动隐藏 -->
                    <div v-if="at.containers.length >= 2" class="h-9 flex-none" data-lab-tier1>
                        <WorkbenchAuxiliaryHeader
                            :entries="entriesOf(at)"
                            :labels="labels"
                            @select="(id: string) => { at.current = id as ViewId; at.rosterOpen = false; sink('select', id); }"
                            @pin="(id: string, on: boolean) => { at.pinned = on ? [...at.pinned, id] : at.pinned.filter((item) => item !== id); sink('pin', {id, on}); }"
                            @context-menu="(id: string, point: object) => sink('context-menu', {id, ...point})"
                        />
                    </div>

                    <!-- 第二层（或单视图时的唯一顶行）：活动视图自己的面板头（单视图 46px，多视图第二层 34px） -->
                    <div
                        class="flex-none"
                        :class="at.containers.length >= 2 ? 'lab-aux-island__tier2' : 'lab-aux-island__sole-head'"
                        data-lab-tier2
                    >
                        <WorkbenchPanelHead
                            :panel-id="`section:${at.key}:${at.current}`"
                            :label="viewLabel(at.current)"
                            :tabs="headTabsOf(at)"
                            :active="`view:${at.current}`"
                            :more-label="labels.more"
                            title-only
                            :view-head="at.current === 'chat' ? {key: `${at.key}:${at.botId}`, popup: {expanded: at.rosterOpen}, align: 'start'} : null"
                            :frame-actions="frameActionsOf()"
                            @activate="onHeadActivate(at)"
                            @action="(actionId: string) => sink('frame-action', {island: at.key, actionId})"
                            @head-slots="(slots: PanelHeadSlots | null) => (at.slots = slots)"
                        />
                    </div>

                    <!-- 对话视图接管标题区的真实槽位内容：[ 头像 星璃 ▾ ] + 无底槽浮片分区切换 + 新建对话 -->
                    <template v-if="at.current === 'chat' && at.slots !== null">
                        <Teleport :to="at.slots.title">
                            <span class="lab-bot-avatar">
                                <img v-if="activeBot(at).avatar !== null" :src="activeBot(at).avatar!" alt="" class="lab-bot-avatar__img" />
                                <span v-else class="lab-bot-avatar__fallback">{{ activeBot(at).initial }}</span>
                            </span>
                            <span class="lab-bot-name">{{ activeBot(at).name }}</span>
                            <span v-if="(at.waiting.chat ?? 0) > 0" class="lab-bot-waiting">{{ at.waiting.chat }}</span>
                            <span class="lab-bot-chevron i-lucide-chevron-down" :class="{'is-open': at.rosterOpen}" aria-hidden="true" />
                        </Teleport>
                        <Teleport v-if="at.slots.afterTitle !== undefined" :to="at.slots.afterTitle">
                            <div role="radiogroup" class="lab-face-switch" :class="{'is-compact': at.width < 460}" :aria-label="english ? 'Bot sections' : 'Bot 分区'">
                                <button
                                    v-for="item in FACES"
                                    :key="item.id"
                                    type="button"
                                    role="radio"
                                    class="lab-face-switch__tab nb-ui-focus-ring"
                                    :class="{'is-active': at.face === item.id}"
                                    :aria-checked="at.face === item.id"
                                    :aria-label="item.label"
                                    :title="item.label"
                                    @click="at.face = item.id"
                                >
                                    <span :class="[item.icon, 'lab-face-switch__icon']" aria-hidden="true" />
                                    <span v-if="at.width >= 460" class="lab-face-switch__label" :data-label="item.label">{{ item.label }}</span>
                                    <span v-if="item.count !== undefined && item.count > 0" class="lab-face-switch__count">{{ item.count }}</span>
                                </button>
                            </div>
                        </Teleport>
                        <Teleport :to="at.slots.end">
                            <IconButton
                                size="xs"
                                icon-class="i-lucide-plus"
                                :title="english ? 'New Conversation' : '新开一场对话'"
                                :aria-label="english ? 'New Conversation' : '新开一场对话'"
                                @click="sink('new-chat', at.key)"
                            />
                        </Teleport>
                        <Popover
                            :open="at.rosterOpen"
                            :anchor="at.slots.handle"
                            side="bottom"
                            align="start"
                            :side-offset="6"
                            :label="english ? 'Bots & Companions' : '切换对话搭子'"
                            content-class="w-[268px] p-1.5"
                            @update:open="(next: boolean) => (at.rosterOpen = next)"
                        >
                            <div class="grid gap-1" data-lab-roster-popover>
                                <div class="px-2 pt-1 pb-0.5 text-[11px] font-medium text-(--text-muted)">
                                    {{ english ? "Bots & Companions" : "切换对话搭子" }}
                                </div>
                                <button
                                    v-for="bot in BOTS"
                                    :key="bot.id"
                                    type="button"
                                    class="lab-roster-row nb-ui-focus-ring"
                                    :class="{'is-selected': bot.id === at.botId}"
                                    @click="pickBot(at, bot.id)"
                                >
                                    <span class="lab-bot-avatar">
                                        <img v-if="bot.avatar !== null" :src="bot.avatar" alt="" class="lab-bot-avatar__img" />
                                        <span v-else class="lab-bot-avatar__fallback">{{ bot.initial }}</span>
                                    </span>
                                    <span class="grid min-w-0 flex-1 text-left">
                                        <span class="flex items-center gap-1.5">
                                            <span class="truncate text-[12.5px] font-semibold text-(--text-main)">{{ bot.name }}</span>
                                            <span v-if="bot.waiting > 0" class="lab-bot-waiting">{{ bot.waiting }}</span>
                                        </span>
                                        <span class="truncate text-[11px] text-(--text-muted)">{{ bot.role }}</span>
                                    </span>
                                    <span v-if="bot.id === at.botId" class="i-lucide-check size-3.5 shrink-0 text-(--accent-main)" aria-hidden="true" />
                                </button>
                            </div>
                        </Popover>
                    </template>

                    <!-- 真实业务语料内容区：对话流 vs 本章剧情 vs 设定概览 -->
                    <div class="flex min-h-0 flex-1 flex-col justify-between gap-2.5 bg-(--panel-surface,var(--bg-panel)) px-3.5 py-3">
                        <template v-if="at.current === 'chat'">
                            <div class="grid min-h-0 flex-1 content-start gap-2.5 overflow-y-auto">
                                <div class="ml-auto max-w-[86%] rounded-[10px] bg-(--bg-subtle) px-3 py-2 text-[12.5px] leading-relaxed text-(--text-main)">
                                    {{ english ? "Check if Lin Shen already knows the pocket watch stopped at 11:40 in Ch.12." : "帮我核对第十二章：林深此刻知不知道旧怀表停在十一时四十分？" }}
                                </div>
                                <div class="grid gap-1.5 text-[12.5px] leading-relaxed text-(--text-main)">
                                    <p class="m-0">
                                        {{ english ? "Verified against Canon: Lin Shen only saw the cracked glass on the pier in Ch.9 — only Shen Yao knows the stopped hands." : "查过知情账本了：林深在第九章码头只看见表蒙裂纹，指针停在 11:40 目前只有沈遥一人知情。" }}
                                    </p>
                                    <div class="flex items-center justify-between gap-2 rounded-[9px] border border-(--divider) bg-(--surface-elevated,var(--bg-panel)) px-2.5 py-1.5 text-[11.5px]">
                                        <span class="flex min-w-0 items-center gap-1.5 truncate font-medium text-(--text-main)">
                                            <span class="i-lucide-workflow size-3.5 shrink-0 text-(--accent-main)" aria-hidden="true" />
                                            <span class="truncate">{{ english ? "Ch.12 Continuity Check · Completed" : "第十二章连续性体检 · 已完成" }}</span>
                                        </span>
                                        <span class="shrink-0 text-[11px] font-medium text-(--accent-main)">{{ english ? "Open Graph" : "主画布看图" }}</span>
                                    </div>
                                </div>
                            </div>
                            <div class="flex flex-none items-center justify-between rounded-[10px] border border-(--divider) bg-(--bg-main) px-2.5 py-1.5 text-[12px] text-(--text-muted)">
                                <span class="truncate">{{ english ? `Message ${activeBot(at).name}…` : `给${activeBot(at).name}发消息，@ 引用章节或设定…` }}</span>
                                <span class="i-lucide-arrow-up-circle size-4 shrink-0 text-(--text-muted)" aria-hidden="true" />
                            </div>
                        </template>

                        <template v-else-if="at.current === 'plot'">
                            <div class="grid gap-2">
                                <div class="flex items-center justify-between text-[11.5px] text-(--text-muted)">
                                    <span class="font-medium text-(--text-secondary)">{{ english ? "Ch.12 · Old Watch in the Tide" : "第十二章 · 潮声里的旧怀表" }}</span>
                                    <span class="tabular-nums">{{ english ? "3 beats" : "3 拍" }}</span>
                                </div>
                                <div
                                    v-for="(beat, idx) in (english
                                        ? ['Pier fog thickens; Lin Shen tests the ferryman', 'Pocket watch chimes twice inside coat pocket', 'Foreshadow: salt-rusted key left on bollard']
                                        : ['雾锁旧栈桥，林深试探摆渡人', '大衣暗袋里的旧怀表突然走动两秒', '伏笔呼应：系缆桩上留着盐锈铜钥'])"
                                    :key="idx"
                                    class="flex items-start gap-2 rounded-[8px] bg-(--bg-subtle) px-2.5 py-2 text-[12px] leading-snug text-(--text-main)"
                                >
                                    <span class="mt-1 size-1.5 shrink-0 rounded-full bg-(--accent-main)" aria-hidden="true" />
                                    <span>{{ beat }}</span>
                                </div>
                            </div>
                        </template>

                        <template v-else>
                            <div class="grid gap-2 text-[12px] text-(--text-secondary)">
                                <div class="font-medium text-(--text-main)">{{ viewLabel(at.current) }}</div>
                                <div class="rounded-[8px] bg-(--bg-subtle) px-2.5 py-2 leading-relaxed">
                                    {{ english ? "Active tool container in the secondary side bar. Tier 1 keeps tool names strictly separated from Tier 2 content controls." : "当前停靠在右栏的工具容器：第一层只管切换容器，第二层完全归当前视图自己的工具头。" }}
                                </div>
                            </div>
                        </template>
                    </div>
                </section>
            </figure>
        </div>
    </div>
</template>

<style scoped>
.lab-aux-island__sole-head {
    --workbench-panel-head-height: 46px;
    --workbench-title-inset: var(--workbench-fold-inset);
}

.lab-aux-island__tier2 {
    --workbench-panel-head-height: 34px;
}

.lab-aux-island :deep(.workbench-panel-head) {
    position: relative;
}

.lab-aux-island :deep(.workbench-panel-head::after) {
    content: "";
    position: absolute;
    right: 12px;
    bottom: 0;
    left: 12px;
    height: 1px;
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    pointer-events: none;
}

.lab-bot-avatar {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, var(--bg-subtle));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 10%, transparent);
}

.lab-bot-avatar__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.lab-bot-avatar__fallback {
    color: var(--text-main);
    font-size: 11px;
    font-weight: var(--weight-strong);
    line-height: 1;
}

.lab-bot-name {
    overflow: hidden;
    color: var(--text-main);
    font-size: 13px;
    font-weight: var(--weight-strong);
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.lab-bot-waiting {
    flex-shrink: 0;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 10px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: center;
}

.lab-bot-chevron {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.lab-bot-chevron.is-open {
    transform: rotate(180deg);
}

.lab-face-switch {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
}

.lab-face-switch__tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px;
    border: var(--border-w, 1px) solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 11.5px;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.lab-face-switch__tab:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.lab-face-switch__tab.is-active {
    border-color: color-mix(in srgb, var(--text-main) 11%, transparent);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

.lab-face-switch.is-compact {
    gap: 4px;
}

.lab-face-switch.is-compact .lab-face-switch__tab {
    width: 28px;
    height: 24px;
    padding: 0;
}

.lab-face-switch.is-compact .lab-face-switch__count {
    position: absolute;
    top: -3px;
    right: -3px;
    min-width: 13px;
    height: 13px;
    padding: 0 2.5px;
    font-size: 9px;
    line-height: 13px;
    box-shadow: 0 0 0 1.5px var(--panel-surface);
}

.lab-face-switch__icon {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

.lab-face-switch__label {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}

.lab-face-switch__label::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    pointer-events: none;
}

.lab-face-switch__count {
    flex-shrink: 0;
    min-width: 15px;
    height: 15px;
    padding: 0 3.5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 9.5px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 15px;
    text-align: center;
}

.lab-roster-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: none;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.lab-roster-row:hover {
    background: var(--bg-hover);
}

.lab-roster-row.is-selected {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
}
</style>
