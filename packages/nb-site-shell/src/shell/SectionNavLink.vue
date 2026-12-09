<script setup lang="ts">
import type {AnchorHTMLAttributes} from "vue";
import {RouterLink} from "vue-router";
import type {RouteLocationRaw} from "vue-router";

const props = withDefaults(
    defineProps<{
        to: RouteLocationRaw;
        icon: string;
        label: string;
        current: boolean;
        dot?: boolean;
        dotLabel?: string;
        dotAttrs?: Readonly<Record<string, string>>;
    } & /* @vue-ignore */ AnchorHTMLAttributes>(),
    {dot: false, dotLabel: undefined, dotAttrs: undefined},
);
</script>

<template>
    <!-- 显式给 `aria-current`，盖掉 RouterLink 按地址算的那一份：子页面也要能标成当前项。 -->
    <RouterLink :to="props.to" class="nb-site-nav-link nb-ui-focus-ring-inset" :aria-current="props.current ? 'page' : undefined">
        <span :class="[props.icon, 'nb-site-nav-link__icon']" aria-hidden="true" />
        <span class="nb-site-nav-link__label">{{ props.label }}</span>
        <span
            v-bind="props.dotAttrs"
            class="nb-site-nav-link__dot"
            :class="{'is-on': props.dot}"
            :role="props.dot ? 'img' : undefined"
            :aria-label="props.dot ? props.dotLabel : undefined"
            :data-nb-site-dot="props.dot ? 'on' : 'off'"
        />
    </RouterLink>
</template>

<style scoped>
.nb-site-nav-link {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    height: var(--control-h-md);
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.nb-site-nav-link:hover,
.nb-site-nav-link[aria-current="page"] {
    background-color: var(--overlay-item-active);
    color: var(--text-main);
}

.nb-site-nav-link[aria-current="page"] {
    font-weight: var(--weight-medium);
}

.nb-site-nav-link__icon {
    flex: none;
    width: 14px;
    height: 14px;
}

.nb-site-nav-link__label {
    overflow: hidden;
    text-overflow: ellipsis;
}

.nb-site-nav-link__dot {
    flex: none;
    width: 6px;
    height: 6px;
    margin-left: auto;
    border-radius: var(--radius-pill);
    background-color: var(--status-warning);
    visibility: hidden;
}

.nb-site-nav-link__dot.is-on {
    visibility: visible;
}

@media (max-width: 720px) {
    .nb-site-nav-link {
        gap: 6px;
    }

    .nb-site-nav-link__icon {
        display: none;
    }

    .nb-site-nav-link__dot {
        margin-left: 0;
    }
}
</style>
