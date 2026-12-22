<!--
  整站外壳：星尘底景、顶栏、首页或文档三栏、书卷页尾，以及全站共用的检索框、移动端目录抽屉与状态提示。
  首页由 frontmatter `layout: home` 选中；404 用文档三栏的外壳显示一句找不到。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useData, useRoute, withBase } from "vitepress";
import AmbientCanvas from "./components/AmbientCanvas.vue";
import SiteHeader from "./components/SiteHeader.vue";
import SiteFooter from "./components/SiteFooter.vue";
import SearchModal from "./components/SearchModal.vue";
import HomeView from "./components/home/HomeView.vue";
import DocView from "./components/doc/DocView.vue";
import DocSidebar from "./components/doc/DocSidebar.vue";
import { copyText, siteState, syncThemeFromDocument } from "./site-state";

const { frontmatter, page } = useData();
const route = useRoute();
const isHome = computed(() => frontmatter.value.layout === "home");

watch(
  () => route.path,
  () => (siteState.drawerOpen = false),
);

/** 代码块右上角的复制按钮由 VitePress 渲染，行为原本在默认主题里；这里接管点击 */
function onCodeCopy(e: MouseEvent) {
  const button = (e.target as HTMLElement).closest?.("div[class*='language-'] > button.copy");
  if (!button) return;
  const code = button.parentElement?.querySelector("pre code")?.textContent ?? "";
  void copyText(code, "代码已复制");
  button.classList.add("copied");
  setTimeout(() => button.classList.remove("copied"), 1600);
}

onMounted(() => {
  syncThemeFromDocument();
  document.addEventListener("click", onCodeCopy);
});
onBeforeUnmount(() => document.removeEventListener("click", onCodeCopy));
</script>

<template>
  <AmbientCanvas />
  <div class="desk-aura" aria-hidden="true"></div>
  <SiteHeader />

  <main class="app-root">
    <section class="view-panel active" :aria-label="isHome ? 'NeuroBook 官方文档首页' : String(frontmatter.title ?? '')">
      <HomeView v-if="isHome" />
      <DocView v-else-if="!page.isNotFound" />
      <div v-else class="home-wrap" style="padding: 120px 24px; text-align: center">
        <h1 class="doc-h1">这一页不存在</h1>
        <p class="doc-p"><a :href="withBase('/')" class="underline underline-offset-4">回到文档首页</a>，或按 ⌘K 检索卷目。</p>
      </div>
    </section>
  </main>

  <SiteFooter />
  <SearchModal />

  <div
    class="drawer-backdrop"
    :class="{ open: siteState.drawerOpen }"
    :aria-hidden="!siteState.drawerOpen"
    @click.self="siteState.drawerOpen = false"
  >
    <nav class="mobile-drawer" aria-label="移动端文档目录">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--line-open)">
        <span style="font-size: 15px; font-weight: 600">NeuroBook 文档卷目</span>
        <button class="widget-tool-btn" type="button" @click="siteState.drawerOpen = false">关闭</button>
      </div>
      <DocSidebar home @navigate="siteState.drawerOpen = false" />
    </nav>
  </div>

  <div class="status-toast" :class="{ show: siteState.toast }" role="status" aria-live="polite">
    {{ siteState.toast }}
  </div>
</template>
