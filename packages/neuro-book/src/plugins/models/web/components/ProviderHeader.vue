<script setup lang="ts">
import type {SnapshotProvider} from "@notnotype/nb-models/contract";
import {Button, DropdownMenu, IconButton, Input, Popover, SegmentedControl, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";

import {composing} from "../composing";
import {IconScaleError, scaleIcon} from "../icon-scale";
import type {IconCodec} from "../icon-scale";
import type {ProviderStatusInfo} from "../provider-status";
import {useModelsText} from "../text";
import ProviderIcon from "./ProviderIcon.vue";

/**
 * 服务商粘性头部（同名 .md，docs/specs/models/settings-pages.md 输出 4、12、19）：
 * 左边是可点击图标（三页签换图标）、行内可改名称与诚实状态点加文字；右边在 `showMore` 时只留一枚 `⋯` 更多菜单
 * （重命名、更换图标、复制一份、认证/代理与请求头、删除这家服务商…），不常驻删除按钮。
 */
type IconChoice = {kind: "upload"; png: string} | {kind: "builtin"; key: string} | {kind: "initial"} | null;

const props = withDefaults(defineProps<{
    provider: SnapshotProvider;
    /** 别家的名称（小写）：改名重名时行内写原因，不发事件。 */
    takenNames?: ReadonlySet<string>;
    /** 内置图标可选的键（模板用到的、图标表里有的）。 */
    builtinKeys?: readonly string[];
    /** 诚实状态点与文案；缺省不显示。 */
    status?: ProviderStatusInfo | null;
    /** 显示右侧 `⋯` 更多菜单（服务商详情头部模式）；为假时保持独立预览模式（显示复制按钮）。 */
    showMore?: boolean;
    /** 布局画法（临时对比开关）：`"a"` 卡片内紧凑头，`"b"` 窗口浅底上的分组页头。 */
    layout?: "a" | "b";
    disabled?: boolean;
    /** 换图标写入中：面板里的控件停用。 */
    iconBusy?: boolean;
    /** 换图标失败的原因（面板内一行）。 */
    iconError?: string;
    /** 复制写入中。 */
    duplicating?: boolean;
    /** 缩图用的解码与编码；缺省是浏览器的画布（dom 测试给假的）。 */
    codec?: IconCodec;
}>(), {takenNames: () => new Set(), builtinKeys: () => [], status: null, showMore: false, layout: "b", disabled: false, iconBusy: false, iconError: "", duplicating: false, codec: undefined});

const emit = defineEmits<{
    (e: "rename", name: string): void;
    (e: "set-icon", icon: IconChoice): void;
    (e: "duplicate"): void;
    (e: "open-advanced"): void;
    (e: "remove"): void;
}>();

const text = useModelsText();
let unmounted = false;
onBeforeUnmount(() => {
    unmounted = true;
});

// ---- 名称 ----
const editing = ref(false);
const draft = ref(props.provider.name);
const nameProblem = ref("");
const nameInput = ref<{$el?: HTMLElement} | HTMLElement | null>(null);
const root = ref<HTMLElement | null>(null);

async function startEditing(): Promise<void> {
    if (props.disabled) return;
    draft.value = props.provider.name;
    nameProblem.value = "";
    editing.value = true;
    await nextTick();
    const element = nameInput.value instanceof HTMLElement ? nameInput.value : nameInput.value?.$el;
    const input = element instanceof HTMLInputElement ? element : element?.querySelector("input");
    input?.focus();
    input?.select();
}

function commit(): void {
    if (unmounted || props.disabled || !editing.value) return;
    const value = draft.value.trim();
    if (value === "" || value === props.provider.name) {
        editing.value = false;
        nameProblem.value = "";
        return;
    }
    if (props.takenNames.has(value.toLowerCase())) {
        nameProblem.value = text("header.nameTaken");
        return;
    }
    editing.value = false;
    nameProblem.value = "";
    emit("rename", value);
}

function onEnter(event: KeyboardEvent): void {
    if (composing(event)) return;
    event.preventDefault();
    commit();
}

async function cancel(): Promise<void> {
    editing.value = false;
    nameProblem.value = "";
    draft.value = props.provider.name;
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-provider-rename]")?.focus();
}

watch(() => props.provider.id, () => {
    editing.value = false;
    nameProblem.value = "";
    draft.value = props.provider.name;
});
watch(() => props.provider.name, (name) => {
    if (!editing.value) draft.value = name;
});

// ---- 图标 ----
const iconOpen = ref(false);
type Tab = "builtin" | "upload" | "initial";
const tab = ref<Tab>("builtin");
const search = ref("");
const uploadError = ref("");
const uploading = ref(false);
const tabs = computed(() => [
    {value: "builtin", label: text("header.icon.tabBuiltin")},
    {value: "upload", label: text("header.icon.tabUpload")},
    {value: "initial", label: text("header.icon.tabInitial")},
]);
const keys = computed(() => {
    const needle = search.value.trim().toLowerCase();
    return props.builtinKeys.filter((key) => needle === "" || key.toLowerCase().includes(needle));
});
const customIcon = computed(() => props.provider.icon !== null);

watch(iconOpen, (open) => {
    if (open) {
        search.value = "";
        uploadError.value = "";
        tab.value = "builtin";
    }
});

function choose(icon: IconChoice): void {
    if (props.disabled) return;
    uploadError.value = "";
    emit("set-icon", icon);
}

const fileInput = ref<HTMLInputElement | null>(null);
async function onFile(event: Event): Promise<void> {
    if (props.disabled) return;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) return;
    uploadError.value = "";
    uploading.value = true;
    try {
        const png = await scaleIcon(file, props.codec);
        if (unmounted) return;
        choose({kind: "upload", png});
    } catch (error) {
        if (unmounted) return;
        const reason = error instanceof IconScaleError ? error.reason : "read-failed";
        uploadError.value = reason === "svg" ? text("header.icon.errors.svg") : reason === "not-image" ? text("header.icon.errors.notImage") : reason === "too-large" ? text("header.icon.errors.tooLarge") : text("header.icon.errors.readFailed");
    } finally {
        if (!unmounted) uploading.value = false;
    }
}
const shownError = computed(() => (uploadError.value !== "" ? uploadError.value : props.iconError));

// ---- 头部 ⋯ 更多菜单 ----
const moreItems = computed<DropdownMenuItemData[]>(() => [
    {id: "rename", label: text("header.rename"), iconClass: "i-lucide-pencil", disabled: props.disabled},
    {id: "icon", label: text("header.changeIcon"), iconClass: "i-lucide-image", disabled: props.disabled},
    {id: "duplicate", label: text("header.duplicate"), iconClass: "i-lucide-copy", disabled: props.disabled || props.duplicating},
    {id: "advanced", label: props.provider.key.kind === "login" ? text("header.advancedLogin") : text("header.advanced"), iconClass: "i-lucide-sliders-horizontal"},
    {id: "sep", label: "", separator: true},
    {id: "remove", label: text("header.remove"), iconClass: "i-lucide-trash-2", tone: "danger", disabled: props.disabled},
]);

function onMoreSelect(id: string): void {
    if (id === "rename") void startEditing();
    else if (id === "icon") iconOpen.value = true;
    else if (id === "duplicate") emit("duplicate");
    else if (id === "advanced") emit("open-advanced");
    else if (id === "remove") emit("remove");
}

watch(() => props.disabled, (off) => {
    if (!off) return;
    editing.value = false;
    nameProblem.value = "";
    draft.value = props.provider.name;
    iconOpen.value = false;
});

function openIconPicker(): void {
    if (!props.disabled) iconOpen.value = true;
}

function focusMore(): void {
    (root.value?.querySelector<HTMLElement>("[data-provider-more]") ?? root.value?.querySelector<HTMLElement>("[data-provider-rename]"))?.focus();
}

defineExpose({startRename: startEditing, openIconPicker, focusMore});
</script>

<template>
    <header ref="root" class="provider-header" :class="[{'provider-header--bar': showMore}, `provider-header--${layout}`]" data-provider-header>
        <div class="provider-header__left">
            <Popover v-model:open="iconOpen" side="bottom" align="start" content-class="provider-header__panel">
                <template #trigger>
                    <button type="button" class="provider-header__icon nb-ui-focus-ring" :aria-label="text('header.icon.button', {name: provider.name})" :disabled="disabled" data-provider-icon-button>
                        <ProviderIcon :icon="provider.icon" :template="provider.template" :name="provider.name" :size="22" />
                    </button>
                </template>
                <div class="provider-header__popover" data-provider-icon-panel>
                    <SegmentedControl v-model="tab" :options="tabs" :aria-label="text('header.icon.title')" size="sm" />
                    <div class="provider-header__panel-body">
                        <template v-if="tab === 'builtin'">
                            <Input v-model="search" size="sm" icon-class="i-lucide-search" :placeholder="text('header.icon.search')" :aria-label="text('header.icon.search')" :disabled="disabled || iconBusy" data-icon-search />
                            <ul v-if="keys.length > 0" class="provider-header__grid">
                                <li v-for="key in keys" :key="key">
                                    <button type="button" class="provider-header__choice nb-ui-focus-ring" :title="key" :aria-label="key" :disabled="disabled || iconBusy" :data-icon-choice="key" @click="choose({kind: 'builtin', key})">
                                        <ProviderIcon :icon="null" :template="key" :name="key" :size="22" />
                                    </button>
                                </li>
                            </ul>
                            <p v-else class="provider-header__muted">{{ text("header.icon.none") }}</p>
                        </template>
                        <template v-else-if="tab === 'upload'">
                            <Button class="provider-header__upload" size="sm" variant="secondary" icon-class="i-lucide-upload" :disabled="disabled || iconBusy || uploading" data-icon-choose @click="fileInput?.click()">{{ uploading || iconBusy ? text("header.icon.uploading") : text("header.icon.chooseFile") }}</Button>
                            <!-- 文件框藏起来、由上面的按钮打开：键盘只有一个停靠点，焦点环画在按钮上。 -->
                            <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden :disabled="disabled || iconBusy || uploading" data-icon-file @change="onFile">
                            <p class="provider-header__muted">{{ text("header.icon.uploadHint") }}</p>
                        </template>
                        <template v-else>
                            <Button class="provider-header__initial" size="sm" variant="secondary" :disabled="disabled || iconBusy" data-icon-initial @click="choose({kind: 'initial'})">
                                <ProviderIcon :icon="{kind: 'initial'}" :template="provider.template" :name="provider.name" :size="18" /> {{ provider.name }}
                            </Button>
                        </template>
                    </div>
                    <p v-if="shownError !== ''" class="provider-header__error" role="alert" data-icon-error>{{ shownError }}</p>
                    <Button v-if="customIcon" size="sm" variant="ghost" icon-class="i-lucide-rotate-ccw" :disabled="disabled || iconBusy" data-icon-restore @click="choose(null)">{{ text("header.icon.restore") }}</Button>
                </div>
            </Popover>

            <div class="provider-header__name">
                <template v-if="!editing">
                    <span class="provider-header__title" data-provider-name @click="startEditing">{{ provider.name }}</span>
                    <Tooltip :text="text('header.rename')">
                        <IconButton class="provider-header__rename-btn" size="xs" icon-class="i-lucide-pencil" :aria-label="text('header.rename')" :disabled="disabled" data-provider-rename @click="startEditing" />
                    </Tooltip>
                </template>
                <div v-else class="provider-header__edit">
                    <Input ref="nameInput" v-model="draft" size="sm" :aria-label="text('header.nameLabel')" :disabled="disabled" :invalid="nameProblem !== ''" data-provider-name-input @keydown.enter="onEnter" @keydown.esc.prevent.stop="cancel" @blur="commit" />
                    <p v-if="nameProblem !== ''" class="provider-header__error" role="alert" data-name-problem>{{ nameProblem }}</p>
                </div>
            </div>

            <span v-if="status !== null && !editing" class="provider-header__status" :class="`provider-header__status--${status.tone}`" :data-tone="status.tone" data-provider-status>
                <span class="provider-header__dot" aria-hidden="true" />
                <span>{{ status.text }}</span>
            </span>
        </div>

        <div class="provider-header__right">
            <DropdownMenu v-if="showMore" :items="moreItems" align="end" :return-focus="() => !editing && !iconOpen" @select="onMoreSelect">
                <IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="text('header.more')" :title="text('header.more')" data-provider-more />
            </DropdownMenu>
            <Tooltip v-else :text="text('header.duplicateTip')">
                <Button size="sm" variant="secondary" :disabled="disabled || duplicating" data-provider-duplicate @click="emit('duplicate')">{{ text("header.duplicate") }}</Button>
            </Tooltip>
        </div>
    </header>
</template>

<style scoped>
.provider-header {
    display: flex;
    min-height: 36px;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 0;
}

.provider-header--bar {
    flex: none;
    min-height: 32px;
    padding: 0;
}

.provider-header__left {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 10px;
}

.provider-header__right {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
}

.provider-header__icon {
    display: inline-flex;
    flex: none;
    margin-left: -4px;
    padding: 4px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.provider-header__icon:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
}

.provider-header__name {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-1);
}

.provider-header__title {
    min-width: 0;
    overflow: hidden;
    font-size: 16px;
    font-weight: var(--weight-strong);
    line-height: 22px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
    cursor: text;
}

.provider-header--a .provider-header__title {
    font-size: 15px;
}

.provider-header__rename-btn {
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.provider-header__name:hover .provider-header__rename-btn,
.provider-header__name:focus-within .provider-header__rename-btn {
    opacity: 1;
}

@media (hover: none), (pointer: coarse) {
    .provider-header__rename-btn {
        opacity: 0.62;
    }
}

.provider-header__edit {
    display: flex;
    width: 220px;
    max-width: 100%;
    min-width: 0;
    flex-direction: column;
    gap: var(--space-1);
}

/* 状态指示沿用现有设置窗口 7px 圆点 + --text-xs（无自定义胶囊底，融合清单附表二第 13 条）。 */
.provider-header__status {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    line-height: 18px;
    white-space: nowrap;
    color: var(--text-secondary);
    user-select: none;
}

.provider-header__dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--text-muted);
    flex: none;
}

.provider-header__status--ok {
    color: var(--status-success);
}

.provider-header__status--ok .provider-header__dot {
    background: var(--status-success);
}

.provider-header__status--warning {
    color: var(--status-warning);
}

.provider-header__status--warning .provider-header__dot {
    background: var(--status-warning);
}

.provider-header__status--error {
    color: var(--status-danger);
}

.provider-header__status--error .provider-header__dot {
    background: var(--status-danger);
}

.provider-header__popover {
    display: flex;
    width: 280px;
    max-width: 100%;
    flex-direction: column;
    gap: var(--space-3);
}

/* 三页签共享固定内容高度：切换“内置 / 上传 / 首字母”或搜索清空时，浮层宽高与位置恒定不跳动。 */
.provider-header__panel-body {
    display: flex;
    height: 224px;
    min-height: 0;
    flex-direction: column;
    gap: var(--space-3);
    overflow: hidden;
}

.provider-header__grid {
    display: grid;
    min-height: 0;
    flex: 1;
    grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
    align-content: start;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
}

.provider-header__choice {
    display: inline-flex;
    width: 100%;
    justify-content: center;
    padding: var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    cursor: pointer;
}

.provider-header__choice:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.provider-header__upload,
.provider-header__initial {
    align-self: flex-start;
}

.provider-header__muted {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.provider-header__error {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}
</style>
