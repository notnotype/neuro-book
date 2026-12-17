<script setup lang="ts">
import {computed} from "vue";

import {Tooltip} from "@notnotype/nb-ui/components";

import {CHANNELS} from "../state/workbench";
import type {Channel} from "../state/workbench";
import {useCosmosText} from "../text";

const props = withDefaults(defineProps<{
    expanded: boolean;
    channel: Channel;
    counts: Readonly<Record<Channel, number>>;
    channelDegraded?: boolean;
}>(), {channelDegraded: false});

const emit = defineEmits<{
    toggle: [];
    select: [channel: Channel];
    channels: [];
    onboarding: [];
}>();

const text = useCosmosText();

const ICONS: Readonly<Record<Channel, string>> = {
    all: "i-lucide-newspaper",
    deep_article: "i-lucide-book-open",
    interactive_brief: "i-lucide-chart-column",
    qq_topic: "i-lucide-messages-square",
    vocab_app: "i-lucide-graduation-cap",
};

const activeIndex = computed(() => CHANNELS.indexOf(props.channel));
</script>

<template>
    <!-- 左侧导航浮岛（20px 全圆角 + overflow-hidden）：统一 9px 水平内边距与 36px 图标轴线，收展时切换按钮 0px 原地锚定 -->
    <nav
        class="cosmos-nav-island isolate flex h-full w-full flex-col px-[9px] py-3 select-none"
        :aria-label="text.t('nav.label')"
        :data-expanded="props.expanded"
        data-cosmos-rail
    >
        <!-- Row 1：品牌徽标（固定左上轴线） -->
        <div class="flex h-9 shrink-0 items-center gap-2.5">
            <span
                class="cosmos-serif grid size-9 shrink-0 place-items-center rounded-[12px] text-[17px] shadow-[0_4px_12px_-4px_rgba(31,81,63,0.4)]"
                style="background: var(--accent-main); color: var(--text-inverse);"
                aria-hidden="true"
            >C</span>
            <div
                class="flex min-w-0 flex-col whitespace-nowrap transition-[opacity,transform] duration-[var(--motion-base)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                :class="props.expanded ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-1 opacity-0'"
                :aria-hidden="!props.expanded || undefined"
            >
                <span class="cosmos-serif text-[16px] leading-tight" style="color: var(--text-main);">Cosmos</span>
                <span class="text-[11px] leading-tight" style="color: var(--text-muted);">{{ text.t("nav.brandSub") }}</span>
            </div>
        </div>

        <!-- Row 2：原地锚定的侧栏展开/收起按钮（收起态 56px 与展开态 228–320px 保持完全相同的左上角坐标） -->
        <div class="mt-2 flex h-9 shrink-0 items-center gap-2.5">
            <Tooltip :text="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')" side="right" :disabled="props.expanded">
                <button
                    type="button"
                    class="grid size-9 shrink-0 place-items-center rounded-[11px] border border-transparent transition-[background-color,color,border-color] duration-[var(--motion-fast)] hover:border-[var(--cosmos-line)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-main)]"
                    style="color: var(--text-secondary);"
                    :title="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')"
                    :aria-label="text.t(props.expanded ? 'nav.collapse' : 'nav.expand')"
                    :aria-expanded="props.expanded"
                    data-cosmos-rail-toggle
                    @click="emit('toggle')"
                >
                    <span class="size-[17px]" :class="props.expanded ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'" />
                </button>
            </Tooltip>
            <button
                type="button"
                tabindex="-1"
                class="truncate text-left text-xs whitespace-nowrap transition-[opacity,transform,color] duration-[var(--motion-base)] ease-[var(--ease-layout)] hover:text-[var(--text-main)] motion-reduce:transition-none"
                :class="props.expanded ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-1 opacity-0'"
                style="color: var(--text-muted);"
                :aria-hidden="!props.expanded || undefined"
                @click="emit('toggle')"
            >{{ text.t("nav.collapse") }}</button>
        </div>

        <!-- 中部频道列表：共享 36px 图标轴线，选中项走松烟绿柔胶囊，零左边框 -->
        <div class="cosmos-scroll mt-4 flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto">
            <div
                class="flex h-5 shrink-0 items-center px-2.5 text-[11px] font-medium whitespace-nowrap transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                style="color: var(--text-muted);"
                aria-hidden="true"
            >{{ text.t("nav.groupChannels") }}</div>
            <ul class="relative flex flex-col gap-1">
                <li
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-x-0 top-0 h-9 rounded-[11px] transition-transform duration-[var(--motion-move)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                    :style="{transform: `translateY(${activeIndex * 40}px)`, background: 'var(--accent-bg)'}"
                    data-cosmos-nav-indicator
                />
                <li v-for="entry in CHANNELS" :key="entry" class="relative">
                    <Tooltip :text="text.t(`channel.${entry}`)" side="right" :disabled="props.expanded">
                        <button
                            type="button"
                            class="flex h-9 w-full items-center gap-2.5 rounded-[11px] text-[13px] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-subtle)]"
                            :style="{color: props.channel === entry ? 'var(--accent-text)' : 'var(--text-secondary)', fontWeight: props.channel === entry ? 600 : 400}"
                            :aria-current="props.channel === entry ? 'page' : undefined"
                            :aria-label="text.t(`channel.${entry}`)"
                            :data-cosmos-nav="entry"
                            @click="emit('select', entry)"
                        >
                            <span class="grid size-9 shrink-0 place-items-center">
                                <span class="size-4" :class="ICONS[entry]" />
                            </span>
                            <span
                                class="min-w-0 flex-1 truncate text-left whitespace-nowrap transition-[opacity,transform] duration-[var(--motion-fast)] ease-[var(--ease-layout)] motion-reduce:transition-none"
                                :class="props.expanded ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0'"
                            >{{ text.t(`channel.${entry}`) }}</span>
                            <span
                                class="pr-2.5 text-[11px] tabular-nums transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                                :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                                :style="{color: props.channel === entry ? 'var(--accent-text)' : 'var(--text-muted)'}"
                            >{{ props.counts[entry] }}</span>
                        </button>
                    </Tooltip>
                </li>
            </ul>
        </div>

        <!-- 底部渠道与开箱快捷入口 -->
        <ul class="mt-auto flex shrink-0 flex-col gap-1.5 pt-2.5">
            <li>
                <Tooltip :text="text.t('nav.channels')" side="right" :disabled="props.expanded">
                    <button
                        type="button"
                        class="flex h-10 w-full items-center gap-2.5 overflow-hidden rounded-[12px] border border-[var(--cosmos-line)] pr-2.5 text-left transition-[background-color,border-color] duration-[var(--motion-fast)] hover:border-[var(--border-color)] hover:bg-[var(--bg-hover)]"
                        style="background: var(--bg-subtle); color: var(--text-secondary);"
                        :aria-label="text.t('nav.channels')"
                        data-cosmos-rail-action="channels"
                        @click="emit('channels')"
                    >
                        <span class="relative grid size-9 shrink-0 place-items-center">
                            <span class="i-lucide-radio-tower size-4" />
                            <span
                                class="absolute top-2 right-2 size-1.5 rounded-full"
                                :style="{background: props.channelDegraded ? 'var(--cosmos-clay)' : 'var(--accent-main)'}"
                                aria-hidden="true"
                            />
                        </span>
                        <span
                            class="flex min-w-0 flex-col whitespace-nowrap transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                            :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                        >
                            <span class="truncate text-xs font-medium leading-tight" style="color: var(--text-main);">{{ text.t("nav.channels") }}</span>
                            <span class="truncate text-[11px] leading-tight" style="color: var(--text-muted);">{{ text.t("nav.channelsSub") }}</span>
                        </span>
                    </button>
                </Tooltip>
            </li>
            <li>
                <Tooltip :text="text.t('nav.onboarding')" side="right" :disabled="props.expanded">
                    <button
                        type="button"
                        class="flex h-9 w-full items-center gap-2.5 rounded-[11px] text-[13px] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-main)]"
                        style="color: var(--text-secondary);"
                        :aria-label="text.t('nav.onboarding')"
                        data-cosmos-rail-action="onboarding"
                        @click="emit('onboarding')"
                    >
                        <span class="grid size-9 shrink-0 place-items-center">
                            <span class="i-lucide-wand-sparkles size-4" />
                        </span>
                        <span
                            class="truncate whitespace-nowrap transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none"
                            :class="props.expanded ? 'opacity-100' : 'opacity-0'"
                        >{{ text.t("nav.onboarding") }}</span>
                    </button>
                </Tooltip>
            </li>
        </ul>
    </nav>
</template>
