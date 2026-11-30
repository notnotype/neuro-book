<script setup lang="ts">
/**
 * w00053 t04 第 3 轮静态稿：官方站管理面板的外框（同名 .md），照 `nb-site-web` 的 `AdminShell` 画：
 * 左边导航（多了“问卷”一项，在“看板”之后），右边是页面。应用的 Lab 不能引官方站的包，所以这里照样子另画一份，只给草稿用。
 */
const NAV = [
    {key: "dashboard", label: "看板", icon: "i-lucide-chart-line"},
    {key: "surveys", label: "问卷", icon: "i-lucide-clipboard-list"},
    {key: "users", label: "用户", icon: "i-lucide-users"},
    {key: "codes", label: "注册码与邀请码", icon: "i-lucide-ticket"},
    {key: "clients", label: "OAuth 客户端", icon: "i-lucide-key-round"},
    {key: "audit", label: "审计", icon: "i-lucide-scroll-text"},
];
</script>

<template>
    <div class="site-frame-draft" data-site-frame-draft>
        <nav class="site-frame-draft__nav" aria-label="管理">
            <div class="site-frame-draft__brand">NeuroBook</div>
            <a
                v-for="item in NAV"
                :key="item.key"
                href="#"
                class="site-frame-draft__item"
                :aria-current="item.key === 'surveys' ? 'page' : undefined"
                @click.prevent
            >
                <span :class="item.icon" aria-hidden="true" />
                <span>{{ item.label }}</span>
            </a>
            <div class="site-frame-draft__me">
                <span class="site-frame-draft__avatar" aria-hidden="true">N</span>
                <span>notnotype</span>
            </div>
        </nav>
        <main class="site-frame-draft__main">
            <slot />
        </main>
    </div>
</template>

<style scoped>
.site-frame-draft {
    display: grid;
    grid-template-columns: 216px minmax(0, 1fr);
    width: 100%;
    height: 100%;
    min-height: 720px;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.site-frame-draft__nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 16px 10px 12px;
}

.site-frame-draft__brand {
    padding: 4px 10px 18px;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 600;
}

.site-frame-draft__item {
    display: flex;
    align-items: center;
    gap: 10px;
    height: var(--control-h-md);
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
}

.site-frame-draft__item span:first-child {
    width: 16px;
    height: 16px;
}

.site-frame-draft__item[aria-current="page"] {
    background: var(--overlay-item-active);
    color: var(--text-main);
    font-weight: 600;
}

.site-frame-draft__me {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: auto;
    padding: 6px 10px;
    color: var(--text-secondary);
}

.site-frame-draft__avatar {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--accent-main) 16%, transparent);
    color: var(--accent-main);
    font-size: var(--text-xs);
    font-weight: 600;
}

.site-frame-draft__main {
    min-width: 0;
    min-height: 0;
    padding: 16px 20px 20px 4px;
    overflow: hidden;
}
</style>
