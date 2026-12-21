<!--
  右侧“本章目录”浮岛：阅读进度条与百分比、当前小节高亮、回到顶部、专注阅读（定稿原型 docs-toc-island）。
  小节取正文里渲染出的 h2（每次换页 onContentUpdated 后重扫）；进度按稿面浮岛滚过的比例算，
  专注阅读的退出条也读同一个百分比（siteState.readingPct）。
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { onContentUpdated } from "vitepress";
import { siteState } from "../../site-state";

interface TocItem {
  id: string;
  text: string;
}

const items = ref<TocItem[]>([]);
const activeId = ref("");
const scrolled = ref(false);

function scan() {
  const heads = Array.from(document.querySelectorAll<HTMLElement>(".doc-content h2[id]"));
  items.value = heads.map((h) => ({
    id: h.id,
    text: (h.textContent ?? "").replace(/#\s*$/, "").replace(/\u200b/g, "").trim(),
  }));
  update();
}

function update() {
  const paper = document.querySelector<HTMLElement>(".docs-paper");
  if (!paper) return;
  const top = paper.getBoundingClientRect().top + window.scrollY;
  const scrollable = Math.max(1, paper.offsetHeight - window.innerHeight + top + 60);
  siteState.readingPct = Math.max(0, Math.min(100, Math.round((window.scrollY / scrollable) * 100)));
  scrolled.value = window.scrollY > 120;
  let current = items.value[0]?.id ?? "";
  for (const item of items.value) {
    const el = document.getElementById(item.id);
    if (el && el.getBoundingClientRect().top <= 160) current = item.id;
  }
  activeId.value = current;
}

function toTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

onContentUpdated(scan);
onMounted(() => {
  scan();
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
});
onBeforeUnmount(() => {
  window.removeEventListener("scroll", update);
  window.removeEventListener("resize", update);
});
</script>

<template>
  <aside class="docs-toc-island" aria-label="本章目录">
    <div class="toc-header">
      <div class="toc-header-row">
        <span class="toc-heading">本章目录</span>
        <span class="toc-pct">{{ siteState.readingPct }}%</span>
      </div>
      <div class="toc-progress-track" aria-hidden="true">
        <div class="toc-progress-fill" :style="{ width: `${siteState.readingPct}%` }"></div>
      </div>
    </div>
    <ul class="toc-list">
      <li v-for="item in items" :key="item.id">
        <a class="toc-link" :class="{ active: activeId === item.id }" :href="`#${item.id}`">
          <span class="toc-dot"></span><span>{{ item.text }}</span>
        </a>
      </li>
    </ul>
    <div class="toc-actions">
      <button class="toc-util-btn" :class="{ 'is-dim': !scrolled }" type="button" @click="toTop">
        <span>↑ 回到顶部</span>
      </button>
      <button
        class="toc-util-btn"
        :class="{ 'is-active': siteState.focusMode }"
        type="button"
        :aria-pressed="siteState.focusMode"
        @click="siteState.focusMode = !siteState.focusMode"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /></svg>
        <span>{{ siteState.focusMode ? "恢复三栏" : "专注阅读" }}</span>
      </button>
    </div>
  </aside>
</template>
