<!--
  顶栏：品牌、六个分区胶囊、搜索、GitHub 与昼夜切换（定稿原型 r3-final 的 site-header 一比一移植）。
  分区胶囊指向该分区第一篇稳定页；当前高亮按地址的第一段判断。
-->
<script setup lang="ts">
import { computed } from "vue";
import { withBase } from "vitepress";
import BrandMark from "./BrandMark.vue";
import GithubIcon from "./GithubIcon.vue";
import { siteState, toggleTheme, useCatalog } from "../site-state";

const { sections, currentSection, theme } = useCatalog();

const navItems = computed(() => [
  { key: "home", label: "首页", link: "/" },
  ...sections.value.map((s) => ({
    key: s.key,
    label: s.label,
    link: s.pages.find((p) => !p.placeholder)?.link ?? "/",
  })),
]);
</script>

<template>
  <header class="site-header" role="banner">
    <div class="header-inner">
      <div class="header-left">
        <button
          class="icon-pill mobile-menu-btn"
          type="button"
          aria-label="打开文档目录"
          title="目录"
          @click="siteState.drawerOpen = true"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h12" /></svg>
        </button>
        <a class="brand-btn" :href="withBase('/')" aria-label="返回 NeuroBook 文档首页">
          <BrandMark />
          <span class="brand-word">NeuroBook</span>
          <span class="brand-sep" aria-hidden="true"></span>
          <span class="brand-sub">文档</span>
        </a>
      </div>

      <nav class="header-nav" aria-label="主导航">
        <a
          v-for="item in navItems"
          :key="item.key"
          class="nav-pill"
          :class="{ 'is-active': currentSection === item.key }"
          :href="withBase(item.link)"
          :aria-current="currentSection === item.key ? 'page' : undefined"
        >{{ item.label }}</a>
      </nav>

      <div class="header-right">
        <button class="search-pill" type="button" aria-label="搜索全站文档（Command K）" @click="siteState.searchOpen = true">
          <span class="search-pill-left">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <span class="search-pill-text">检索卷目与协议…</span>
          </span>
          <kbd class="kbd-chip">⌘K</kbd>
        </button>

        <a class="icon-pill" :href="theme.repoUrl" target="_blank" rel="noopener noreferrer" title="GitHub 仓库" aria-label="GitHub 仓库">
          <GithubIcon />
        </a>

        <button
          class="icon-pill"
          type="button"
          :aria-label="siteState.theme === 'dark' ? '切换到日间主题' : '切换到夜读主题'"
          title="切换昼夜主题"
          @click="toggleTheme"
        >
          <svg v-if="siteState.theme === 'light'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" /></svg>
          <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20.2 14.8A8.3 8.3 0 0 1 9.2 3.8a8.4 8.4 0 1 0 11 11Z" /></svg>
        </button>
      </div>
    </div>
  </header>
</template>
