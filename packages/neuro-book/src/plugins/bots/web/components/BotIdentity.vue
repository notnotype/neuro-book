<script setup lang="ts">
/** “Bot”页的身份一组（同名 .md）：头像按钮与菜单、就地改的名字、失败原因一行、删除按钮。 */
import {DropdownMenu, IconButton, Input, Spinner, Tooltip} from "@notnotype/nb-ui/components";
import {computed, ref, useId} from "vue";

import {useBotsPageText} from "../text";
import BotAvatar from "./BotAvatar.vue";

const props = withDefaults(defineProps<{
    name: string;
    storedName: string;
    avatar: string | null;
    avatarState: "preset" | "custom" | "uploading";
    canReset: boolean;
    error: string | null;
    /** 还剩不止一个 bot：删除按钮可用。 */
    removable?: boolean;
    /** 这个 bot 正在删：删除按钮转圈，名字框只读。 */
    removing?: boolean;
}>(), {removable: true, removing: false});

const emit = defineEmits<{
    (event: "name-focus"): void;
    (event: "name-input", value: string): void;
    (event: "name-blur"): void;
    (event: "name-enter"): void;
    (event: "name-cancel"): void;
    (event: "upload"): void;
    (event: "reset"): void;
    (event: "remove"): void;
}>();

const t = useBotsPageText();
const busy = computed(() => props.avatarState === "uploading");
const menuOpen = ref(false);
const avatarButton = ref<HTMLButtonElement | null>(null);
const keepOneId = `bot-keep-one-${useId()}`;

/**
 * 只剩一个与删除中都用 `aria-disabled` 而不是 `disabled`：按钮还能聚焦，只剩一个时悬停与读屏能读到原因（ui-development-spec 第 5 节第 8 条），
 * 确认框关掉时焦点也还能回到它。点了不动。
 */
const removeBlocked = computed(() => !props.removable || props.removing);
function onRemove(): void {
    if (!removeBlocked.value) emit("remove");
}

const menu = computed(() => [
    {id: "upload", label: t("identity.upload"), iconClass: "i-lucide-image-up"},
    {id: "reset", label: t("identity.reset"), iconClass: "i-lucide-rotate-ccw", disabled: !props.canReset, ...(props.canReset ? {} : {title: t("identity.resetUnavailable")})},
]);

/** 写入中与删除中不开菜单：按钮用 `aria-disabled` 而不是 `disabled`，焦点还能停在上面。 */
const avatarLocked = computed(() => busy.value || props.removing);
function onMenuOpen(open: boolean): void {
    menuOpen.value = open && !avatarLocked.value;
}

function onSelect(id: string): void {
    if (id === "upload") emit("upload");
    else if (id === "reset") emit("reset");
}

/** 输入法正在组字：`isComposing`，或旧浏览器里组字最后一个键的 `keyCode` 229。 */
const composing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;

function onNameKeydown(event: KeyboardEvent): void {
    if (composing(event)) return;
    if (event.key === "Enter") emit("name-enter");
    else if (event.key === "Escape") {
        // 设置窗口的 Esc 关闭看到已处理就不关（settings-window.md 输出 21）。
        event.preventDefault();
        event.stopPropagation();
        emit("name-cancel");
    }
}

defineExpose({
    focusAvatar: () => avatarButton.value?.focus(),
});
</script>

<template>
    <header class="bot-identity">
        <DropdownMenu :items="menu" :open="menuOpen" align="start" @update:open="onMenuOpen" @select="onSelect">
            <button
                ref="avatarButton"
                type="button"
                class="bot-identity__avatar"
                :class="{'is-busy': busy}"
                :aria-label="t('identity.changeAvatar')"
                :aria-busy="busy ? 'true' : undefined"
                :aria-disabled="avatarLocked ? 'true' : undefined"
                :data-bot-avatar-state="avatarState"
                data-bot-avatar
            >
                <BotAvatar class="bot-identity__image" :src="avatar" :name="storedName" :size="72" />
                <Transition name="bot-identity-fade">
                    <span v-if="busy" class="bot-identity__spinner"><Spinner size="sm" /></span>
                </Transition>
                <span class="bot-identity__badge" aria-hidden="true"><span class="i-lucide-camera" /></span>
            </button>
            <template #item="{item}">
                <span class="nb-ui-menu-item__label" :data-bot-avatar-upload="item.id === 'upload' ? '' : undefined" :data-bot-avatar-reset="item.id === 'reset' ? '' : undefined">{{ item.label }}</span>
            </template>
        </DropdownMenu>
        <div class="bot-identity__text">
            <Input
                :model-value="name"
                variant="bare"
                class="bot-identity__name"
                :readonly="removing"
                :aria-label="t('identity.name')"
                data-bot-name
                @update:model-value="(value: string) => emit('name-input', value)"
                @focus="emit('name-focus')"
                @blur="emit('name-blur')"
                @keydown="onNameKeydown"
            />
            <p class="bot-identity__error" role="status" :title="error ?? undefined" data-bot-identity-error>
                <Transition name="bot-identity-fade" mode="out-in">
                    <span v-if="error !== null" :key="error" class="bot-identity__error-line">
                        <span class="i-lucide-circle-alert" aria-hidden="true" />
                        <span class="bot-identity__error-text">{{ error }}</span>
                    </span>
                </Transition>
            </p>
        </div>
        <Tooltip :text="removable ? t('remove.button') : t('remove.keepOne')">
            <IconButton
                class="bot-identity__remove"
                :class="{'is-blocked': !removable, 'is-busy': removing}"
                size="sm"
                variant="danger"
                :icon-class="removing ? '' : 'i-lucide-trash-2'"
                :aria-label="t('remove.button')"
                :aria-disabled="removeBlocked ? 'true' : undefined"
                :aria-busy="removing ? 'true' : undefined"
                :aria-describedby="removable ? undefined : keepOneId"
                data-bot-remove
                @click="onRemove"
            >
                <Spinner v-if="removing" size="sm" />
            </IconButton>
        </Tooltip>
        <span v-if="!removable" :id="keepOneId" hidden>{{ t("remove.keepOne") }}</span>
    </header>
</template>

<style scoped>
.bot-identity {
    display: flex;
    align-items: center;
    gap: var(--space-5);
}

/* 头像：72 的圆，外面一圈面板色再一圈分隔线，像从纸面上浮起一点；右下角相机角标常驻，不靠悬停才知道能换。 */
.bot-identity__avatar {
    position: relative;
    display: block;
    width: 72px;
    height: 72px;
    flex-shrink: 0;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--bg-hover);
    box-shadow: 0 0 0 3px var(--bg-panel), 0 0 0 4px var(--divider);
    cursor: pointer;
}

.bot-identity__avatar.is-busy {
    cursor: progress;
}

.bot-identity__avatar:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--bg-panel), var(--focus-ring);
}

.bot-identity__image {
    transition: opacity var(--motion-fast) var(--ease-standard);
}

.bot-identity__avatar.is-busy .bot-identity__image {
    opacity: 0.45;
}

.bot-identity__spinner {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
}

.bot-identity__badge {
    position: absolute;
    right: -2px;
    bottom: -2px;
    display: grid;
    width: 24px;
    height: 24px;
    place-items: center;
    border-radius: 50%;
    background: var(--bg-panel);
    box-shadow: 0 0 0 1px var(--divider);
    color: var(--text-secondary);
    font-size: 13px;
    transition: color var(--motion-fast) var(--ease-standard);
}

.bot-identity__avatar:hover .bot-identity__badge,
.bot-identity__avatar:focus-visible .bot-identity__badge {
    color: var(--accent-main);
}

.bot-identity__text {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-1);
}

/* 名字就是这一页的标题：没有框，悬停与改的时候才露出输入框的底。字往里缩一档、整块往左挪回同样的一档：平时字与下面的组标题左对齐，
   改的时候框不贴着字。 */
.bot-identity__name {
    width: 280px;
    max-width: 100%;
    margin-left: calc(var(--space-2) * -1);
    padding-inline: var(--space-2);
    border-radius: var(--radius-control);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    transition: background-color var(--motion-fast) var(--ease-standard), box-shadow var(--motion-fast) var(--ease-standard);
}

.bot-identity__name:hover {
    background: var(--bg-hover);
}

.bot-identity__name:focus {
    background: var(--bg-input);
    box-shadow: var(--focus-ring);
}

/* 固定一行高：有没有字，下面的内容位置都不变。 */
.bot-identity__error {
    height: 18px;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--status-danger);
}

.bot-identity__error-line {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
}

.bot-identity__error-line > :first-child {
    flex-shrink: 0;
}

.bot-identity__error-text {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

/* 删除按钮贴在身份头的右上角；名字一列（`flex: 1; min-width: 0`）在窄宽下让位。 */
.bot-identity__remove {
    align-self: flex-start;
}

/* 只剩一个：看起来停用，但仍能聚焦、悬停出原因。 */
.bot-identity__remove.is-blocked {
    opacity: 0.4;
    cursor: not-allowed;
}

.bot-identity__remove.is-busy {
    cursor: progress;
}

.bot-identity-fade-enter-active,
.bot-identity-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-standard);
}

.bot-identity-fade-enter-from,
.bot-identity-fade-leave-to {
    opacity: 0;
}

@container (max-width: 600px) {
    .bot-identity__name {
        width: calc(100% + var(--space-2));
    }
}
</style>
