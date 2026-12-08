<script setup lang="ts">
/**
 * 通用用户头像菜单（零业务耦合，可由小说站与账号站共用）。
 * 已登录时复用 nb-ui `DropdownMenu` 与 `Button`，并在需要时自动拼入级联“外观”单选子菜单；
 * 未登录时呈现登录主按钮。
 */
import {Button, DropdownMenu} from "@notnotype/nb-ui/components";
import type {Align, DropdownMenuItemData, Side} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {ShellAppearance, ShellUser} from "./samples";

const APPEARANCE_PREFIX = "appearance:";

const props = withDefaults(
    defineProps<{
        /** 当前用户；为 null 时显示未登录按钮。 */
        user: ShellUser | null;
        /** 退出项之前的主要菜单项，由宿主决定。 */
        items: readonly DropdownMenuItemData[];
        /** 底部危险/退出菜单项（例如退出登录），位于外观分隔线之后。 */
        footerItems?: readonly DropdownMenuItemData[];
        /** 当前外观设置。 */
        appearance?: ShellAppearance;
        /** 是否在菜单中内置级联“外观”子菜单。 */
        showAppearance?: boolean;
        /** 紧凑模式：触发器只展示圆形头像，适合窄屏顶栏。 */
        compact?: boolean;
        /** 满宽左对齐，用于全高侧栏左下角。 */
        block?: boolean;
        /** 窄屏（<= 720px）是否仍保留用户名与箭头（账号站顶栏空间充裕时开启）。 */
        showNameOnMobile?: boolean;
        /** 触发器显示的文字字段。 */
        displayField?: "displayName" | "username";
        /** 箭头朝向；侧栏底部向上弹时传 "up"。 */
        chevronDirection?: "down" | "up";
        /** 菜单弹出方向。 */
        side?: Side;
        /** 菜单横向对齐。 */
        align?: Align;
        /** 未登录按钮文案。 */
        loginLabel?: string;
        /** 触发器菜单无障碍名称。 */
        menuAriaLabel?: string;
        /** 触发器的 data-shell-action 标记，便于测试定位。 */
        triggerTag?: string;
    }>(),
    {
        footerItems: () => [],
        appearance: "system",
        showAppearance: true,
        compact: false,
        block: false,
        showNameOnMobile: false,
        displayField: "displayName",
        chevronDirection: "down",
        side: "bottom",
        align: "end",
        loginLabel: "登录",
        menuAriaLabel: "账号菜单",
        triggerTag: "user-menu",
    },
);

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "update:appearance", value: ShellAppearance): void;
    (event: "login"): void;
}>();

const triggerLabel = computed(() => {
    if (props.user === null) return "";
    return props.displayField === "username" ? props.user.username : props.user.displayName;
});

const composedItems = computed<DropdownMenuItemData[]>(() => {
    const list: DropdownMenuItemData[] = [...props.items];
    if (props.showAppearance) {
        if (list.length > 0 && !list[list.length - 1]?.separator) {
            list.push({id: "sep-appearance", label: "", separator: true});
        }
        list.push({
            id: "appearance",
            label: "外观",
            iconClass: "i-lucide-sun-moon",
            children: [
                {id: `${APPEARANCE_PREFIX}light`, label: "浅色", type: "radio", group: "appearance", checked: props.appearance === "light"},
                {id: `${APPEARANCE_PREFIX}dark`, label: "深色", type: "radio", group: "appearance", checked: props.appearance === "dark"},
                {id: `${APPEARANCE_PREFIX}system`, label: "跟随系统", type: "radio", group: "appearance", checked: props.appearance === "system"},
            ],
        });
    }
    if (props.footerItems.length > 0) {
        if (list.length > 0 && !list[list.length - 1]?.separator) {
            list.push({id: "sep-footer", label: "", separator: true});
        }
        list.push(...props.footerItems);
    }
    return list;
});

const MENU_POPOVER_STYLE = {minWidth: "188px"};

function onSelect(id: string): void {
    if (id.startsWith(APPEARANCE_PREFIX)) {
        const next = id.slice(APPEARANCE_PREFIX.length);
        if (next === "light" || next === "dark" || next === "system") {
            emit("update:appearance", next);
        }
        return;
    }
    emit("select", id);
}
</script>

<template>
    <DropdownMenu
        v-if="props.user !== null"
        :items="composedItems"
        :side="props.side"
        :align="props.align"
        :popover-style="MENU_POPOVER_STYLE"
        :content-props="{'data-shell-user-menu-panel': ''}"
        @select="onSelect"
    >
        <Button
            variant="ghost"
            size="md"
            :block="props.block"
            class="ns-user-trigger"
            :class="{
                'ns-user-trigger--compact': props.compact,
                'ns-user-trigger--block': props.block,
                'ns-user-trigger--mobile-full': props.showNameOnMobile,
            }"
            :aria-label="`${props.menuAriaLabel}：${triggerLabel}`"
            :data-shell-action="props.triggerTag"
        >
            <span class="ns-user-avatar" aria-hidden="true">{{ props.user.initial }}</span>
            <span v-if="!props.compact" class="ns-user-name">{{ triggerLabel }}</span>
            <span
                v-if="!props.compact"
                :class="props.chevronDirection === 'up' ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                class="ns-user-chevron"
                aria-hidden="true"
            />
        </Button>
    </DropdownMenu>
    <Button
        v-else
        variant="primary"
        size="md"
        :data-shell-action="`${props.triggerTag}-login`"
        @click="emit('login')"
    >
        {{ props.loginLabel }}
    </Button>
</template>

<style scoped>
.ns-user-trigger {
    padding-inline: 10px;
    gap: 10px;
}

.ns-user-trigger--block {
    justify-content: flex-start;
    width: 100%;
    color: var(--text-secondary);
}

.ns-user-trigger--block .ns-user-name {
    flex: 1 1 0;
    max-width: none;
    text-align: left;
}

.ns-user-trigger--compact {
    padding-inline: var(--space-3);
}

.ns-user-avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: 1;
}

.ns-user-name {
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-user-chevron {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

@container ns-shell (max-width: 720px) {
    .ns-user-trigger:not(.ns-user-trigger--mobile-full) {
        padding-inline: var(--space-2);
        gap: 0;
    }

    .ns-user-trigger:not(.ns-user-trigger--mobile-full) .ns-user-name,
    .ns-user-trigger:not(.ns-user-trigger--mobile-full) .ns-user-chevron {
        display: none;
    }

    .ns-user-trigger--mobile-full {
        gap: 8px;
        padding-inline: 8px;
    }

    .ns-user-trigger--mobile-full .ns-user-name {
        flex: none;
        max-width: 8em;
    }
}
</style>
