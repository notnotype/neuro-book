<script setup lang="ts">
import {Button, DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import type {ButtonHTMLAttributes} from "vue";

import SiteAvatar from "./SiteAvatar.vue";

// 根是菜单的无元素外框，透传的属性要自己交给按钮。
defineOptions({inheritAttrs: false});

const props = withDefaults(
    defineProps<{
        name: string;
        // 头像首字取自它：按钮上写用户名、首字取显示名时给；缺省取 name。
        avatarName?: string;
        avatarUrl?: string | null;
        label: string;
        items: DropdownMenuItemData[];
        placement: "top-bar" | "sidebar";
        loading?: boolean;
        compact?: boolean;
        // 透传到触发按钮的属性只做类型声明；`select` 是本组件自己的事件，不放行同名的原生事件。
    } & /* @vue-ignore */ Omit<ButtonHTMLAttributes, "onSelect" | "name">>(),
    {avatarUrl: null, loading: false, compact: false},
);
const emit = defineEmits<{select: [id: string]}>();

const inSidebar = computed(() => props.placement === "sidebar");
// 侧栏里菜单与触发按钮左右边缘对齐。写最小宽度：手机宽时按钮只有内容宽，菜单仍有 nb-ui 的缺省最小宽。
const popoverStyle = computed(() => ({minWidth: inSidebar.value ? "var(--reka-dropdown-menu-trigger-width)" : "188px"}));
</script>

<template>
    <DropdownMenu
        :items="props.items"
        :side="inSidebar ? 'top' : 'bottom'"
        :align="inSidebar ? 'start' : 'end'"
        :popover-style="popoverStyle"
        @select="(id: string) => emit('select', id)"
    >
        <Button
            v-bind="$attrs"
            variant="ghost"
            class="nb-site-avatar-menu"
            :class="[`nb-site-avatar-menu--${props.placement}`, {'nb-site-avatar-menu--compact': props.compact && !inSidebar}]"
            :block="inSidebar"
            :aria-label="props.label"
            :loading="props.loading"
            data-nb-site-avatar-menu
        >
            <SiteAvatar :name="props.avatarName ?? props.name" :src="props.avatarUrl" />
            <span class="nb-site-avatar-menu__name">{{ props.name }}</span>
            <span :class="[inSidebar ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down', 'nb-site-avatar-menu__chevron']" aria-hidden="true" />
        </Button>
    </DropdownMenu>
</template>

<style scoped>
.nb-site-avatar-menu {
    gap: 10px;
    padding-inline: 10px;
    color: var(--text-secondary);
}

.nb-site-avatar-menu--sidebar {
    justify-content: flex-start;
}

.nb-site-avatar-menu__name {
    overflow: hidden;
    min-width: 0;
    max-width: 96px;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nb-site-avatar-menu--sidebar .nb-site-avatar-menu__name {
    flex: 1;
    max-width: none;
}

.nb-site-avatar-menu__chevron {
    flex: none;
    color: var(--text-muted);
}

.nb-site-avatar-menu--compact {
    padding-inline: var(--space-2);
}

.nb-site-avatar-menu--compact .nb-site-avatar-menu__name,
.nb-site-avatar-menu--compact .nb-site-avatar-menu__chevron {
    display: none;
}

@media (max-width: 720px) {
    .nb-site-avatar-menu--top-bar {
        padding-inline: var(--space-2);
    }

    .nb-site-avatar-menu--top-bar .nb-site-avatar-menu__name,
    .nb-site-avatar-menu--top-bar .nb-site-avatar-menu__chevron {
        display: none;
    }

    .nb-site-avatar-menu--sidebar {
        width: auto;
        min-width: 0;
    }

    .nb-site-avatar-menu--sidebar .nb-site-avatar-menu__name {
        flex: 0 1 auto;
        max-width: 8em;
    }

    /* 侧栏此时钉在页面顶上，菜单向下开。 */
    .nb-site-avatar-menu--sidebar .nb-site-avatar-menu__chevron {
        rotate: 180deg;
    }
}
</style>
