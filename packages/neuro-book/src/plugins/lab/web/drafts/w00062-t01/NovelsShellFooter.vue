<script setup lang="ts">
/**
 * 通用站点页脚（零业务耦合，可由小说站与账号站共用）。
 * 常规页切换时保持常驻不重绘，通过 props 接收品牌名与链接列表，通过 extra 插槽承接可选附属控件。
 */
import {Button, Separator} from "@notnotype/nb-ui/components";

import type {ShellFooterLink} from "./samples";

const props = withDefaults(
    defineProps<{
        brandLabel: string;
        links: readonly ShellFooterLink[];
        maxWidth?: string;
    }>(),
    {
        maxWidth: "1160px",
    },
);

const emit = defineEmits<{
    (event: "link-click", id: string): void;
}>();
</script>

<template>
    <footer class="ns-footer select-none" data-shell-footer>
        <Separator />
        <div class="ns-footer__inner" :style="{maxWidth: props.maxWidth}">
            <span class="ns-footer__brand">{{ props.brandLabel }}</span>
            <div class="ns-footer__right">
                <nav class="ns-footer__links" aria-label="页脚链接">
                    <template v-for="link in props.links" :key="link.id">
                        <a
                            v-if="link.external && link.href"
                            :href="link.href"
                            target="_blank"
                            rel="noreferrer"
                            class="ns-footer__ext nb-ui-focus-ring"
                            :data-shell-footer-link="link.id"
                            @click.prevent="emit('link-click', link.id)"
                        >
                            <span>{{ link.label }}</span>
                            <span class="i-lucide-arrow-up-right ns-footer__ext-icon" aria-hidden="true" />
                        </a>
                        <Button
                            v-else
                            variant="ghost"
                            size="sm"
                            :data-shell-footer-link="link.id"
                            @click="emit('link-click', link.id)"
                        >
                            {{ link.label }}
                        </Button>
                    </template>
                </nav>
                <div v-if="$slots.extra" class="ns-footer__extra">
                    <slot name="extra" />
                </div>
            </div>
        </div>
    </footer>
</template>

<style scoped>
.ns-footer {
    flex: none;
    margin-top: auto;
    background-color: var(--bg-main);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-footer__inner {
    box-sizing: border-box;
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4) var(--space-6);
    width: 100%;
    margin-inline: auto;
    padding: 18px 24px;
}

.ns-footer__brand {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.ns-footer__right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-6);
}

.ns-footer__links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin-right: -10px;
}

.ns-footer__ext {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--control-h-sm);
    padding-inline: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-decoration: none;
    transition: color var(--motion-fast) var(--ease-layout);
}

.ns-footer__ext:hover {
    color: var(--text-main);
    text-decoration: underline;
    text-underline-offset: 3px;
}

.ns-footer__ext-icon {
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.ns-footer__extra {
    display: inline-flex;
    align-items: center;
}

@container ns-shell (max-width: 720px) {
    .ns-footer__inner {
        flex-wrap: wrap;
        padding: var(--space-5) 16px;
    }

    .ns-footer__links {
        margin-left: calc(var(--space-3) * -1);
        margin-right: 0;
    }
}
</style>
