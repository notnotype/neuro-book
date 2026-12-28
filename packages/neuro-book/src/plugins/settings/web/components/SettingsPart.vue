<script setup lang="ts">
/**
 * 设置窗口里一页中的一个分区（同名 .md）：通用列表、插件画的页面或设置文件。几个分区叠在一页时给页面画分区标题，并给它一份自己的
 * 标题区通道（`page-chrome.ts` 的 `createPartChrome`）。
 */
import {computed, inject, onBeforeUnmount, onMounted, provide, ref} from "vue";

import {createPartChrome, SETTINGS_PAGE_CHROME, SETTINGS_SHARED_NOTE} from "nbook/ui/settings/page-chrome";

import type {SettingsPartView, SettingsWindow} from "../settings-window";
import {useSettingsText} from "../text";
import SettingsFileView from "./SettingsFileView.vue";
import SettingsListSection from "./SettingsListSection.vue";
import SettingsPageFrame from "./SettingsPageFrame.vue";

defineOptions({name: "SettingsPart"});

const props = withDefaults(defineProps<{
    window: SettingsWindow;
    part: Exclude<SettingsPartView, {kind: "entry"}>;
    /** 这一页只有它：页面的操作直接画在窗口的标题区。 */
    alone: boolean;
    /** 整页都是共用的：页顶已经写了，这里不再写一遍。 */
    quiet: boolean;
    /** 整块内部自行滚动的只读页（如“服务商”）：由页面按 `context.writable` 禁用全部写控件，不套 `inert` 以保留滚动与切换浏览。 */
    allowBrowseWhenLocked?: boolean;
}>(), {allowBrowseWhenLocked: false});

const emit = defineEmits<{
    /** 页面打开了下一级、替换了窗口的标题（或退了回来）：同页别的分区要收起（或放回）。 */
    (event: "claimed", value: boolean): void;
}>();

const text = useSettingsText();
const claimed = ref(false);
const actions = ref<HTMLElement | null>(null);
const page = computed(() => (props.part.kind === "page" ? props.window.page(props.part.id) : null));

/** 看着一本书时，页面显示的是所有作品共用的那份：照样画，拨不动。列表的行自己会画成拨不动的样子。 */
const locked = computed(() => props.part.kind === "page" && props.part.shared);

/** 页面自己画小标题时，“所有作品共用”交给它的各组画在标题右边；没有带标题的组来接（`groups` 为 0）才由这里写一行。 */
const groups = ref(0);
const sharedNote = computed(() => (locked.value && !props.quiet ? text("window.sharedPart") : null));
const untitled = computed(() => props.part.kind === "page" && props.part.title === null);
const inGroups = computed(() => untitled.value && groups.value > 0);
provide(SETTINGS_SHARED_NOTE, {
    text: computed(() => (untitled.value ? sharedNote.value : null)),
    take: () => {
        groups.value += 1;
        return () => void (groups.value -= 1);
    },
});

const outer = inject(SETTINGS_PAGE_CHROME)!;
const chrome = createPartChrome(outer, () => props.alone || claimed.value, (value) => {
    claimed.value = value;
    emit("claimed", value);
});
provide(SETTINGS_PAGE_CHROME, chrome);

let detach: (() => void) | null = null;
onMounted(() => {
    if (actions.value !== null) detach = chrome.attachActions(actions.value);
});
onBeforeUnmount(() => detach?.());
</script>

<template>
    <section class="settings-part" :data-settings-section="part.id" :data-kind="part.kind">
        <header v-if="part.kind === 'page' && !alone" v-show="!claimed" class="settings-part__head">
            <h3 v-if="part.title !== null" class="settings-part__title">{{ part.title }}</h3>
            <span v-if="sharedNote !== null && !inGroups" class="settings-part__shared" data-settings-shared-note>{{ sharedNote }}</span>
            <div ref="actions" class="settings-part__actions"></div>
        </header>
        <!-- 组标题在 `inert` 里，读屏念不到写在那里的说明。 -->
        <span v-if="sharedNote !== null && inGroups" class="sr-only">{{ sharedNote }}</span>
        <div class="settings-part__body" :data-locked="locked ? '' : undefined" :data-shared-in-groups="sharedNote !== null && inGroups ? '' : undefined" :inert="(locked && !props.allowBrowseWhenLocked) || undefined">
            <SettingsListSection v-if="part.kind === 'list'" :window="window" :view="part" />
            <SettingsFileView v-else-if="part.kind === 'file'" :window="window" :layer="part.layer" :path="part.path" />
            <SettingsPageFrame
                v-else-if="page !== null"
                :delivery="page.delivery"
                :status="page.status"
                :error="page.error"
                :component="page.component"
                :context="page.context"
                :generation="page.generation"
                :busy="page.busy"
                @retry-entry="window.retryPageEntry(part.id)"
                @reload="window.reloadPage(part.id)"
                @retry-render="window.retryPageRender(part.id)"
                @render-error="(generation: number, message: string) => window.pageRenderFailed(part.id, generation, message)"
            />
        </div>
    </section>
</template>

<style scoped>
.settings-part {
    min-width: 0;
}

/* 分区标题与 `SettingsGroup` 的组标题同一档：一页里只有一级小标题。 */
.settings-part__head {
    display: flex;
    min-height: 36px;
    align-items: center;
    gap: var(--space-5);
    margin-bottom: 10px;
}

/* 页面自己画小标题、又没有操作时，这一行是空的，不占位。 */
.settings-part__head:not(:has(> :not(.settings-part__actions:empty))) {
    display: none;
}

.settings-part__title {
    min-width: 0;
    margin: 0;
    user-select: none;
    font-size: 15px;
    font-weight: var(--weight-strong);
    line-height: 22px;
    color: var(--text-main);
}

.settings-part__shared,
.settings-part__actions {
    flex: none;
    margin-left: auto;
}

.settings-part__shared + .settings-part__actions {
    margin-left: 0;
}

.settings-part__shared {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.settings-part__actions:empty {
    display: none;
}

.settings-part__body {
    height: 100%;
    min-width: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.settings-part__body[data-locked] {
    opacity: 0.55;
}

/* 嵌套在已锁定（0.55）的宿主分区内（如“服务商与模型”经 Teleport 挂入的子视图）时，外层已降淡，内层不再叠加成 0.30。 */
.settings-part__body[data-locked] .settings-part__body[data-locked] {
    opacity: 1;
}

.settings-part__body[data-locked] .settings-part__body[data-shared-in-groups] :deep(:is(.settings-group__actions, .settings-group__card)) {
    opacity: 1;
}

/* 说明写在组标题右边时，标题那一行照常清楚（同列表分区），只把操作与卡片写淡。 */
.settings-part__body[data-locked][data-shared-in-groups] {
    opacity: 1;
}

.settings-part__body[data-shared-in-groups] :deep(:is(.settings-group__actions, .settings-group__card)) {
    opacity: 0.55;
}

/* 整段共用时标题那一行（或页顶）已经说了一次，行里不再各写一遍；留着给读屏当说明念。 */
.settings-part__body[data-locked] :deep([data-settings-row-shared]) {
    display: none;
}
</style>
