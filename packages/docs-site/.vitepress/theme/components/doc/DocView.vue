<!--
  文档页三栏：浮岛左目录、宣纸稿面正文、本章目录（定稿原型 docs-workspace）。
  占位页只有标题和“待实装”，不显示复制与 AI 菜单、不显示本章目录里的小节。
  专注阅读时左右两栏收起，底部浮出退出条。
-->
<script setup lang="ts">
import { computed, nextTick, onMounted, watch } from "vue";
import { useRoute, withBase } from "vitepress";
import AiBar from "./AiBar.vue";
import DocSidebar from "./DocSidebar.vue";
import DocToc from "./DocToc.vue";
import GithubIcon from "../GithubIcon.vue";
import { siteState, useCatalog } from "../../site-state";
import { readingOrder } from "../../../lib/catalog-model";

const { sections, currentPage, theme } = useCatalog();
const route = useRoute();

const sectionLabel = computed(() => sections.value.find((s) => s.key === currentPage.value?.section)?.label);
const pager = computed(() => {
  const order = readingOrder(sections.value);
  const i = order.findIndex((p) => p.link === currentPage.value?.link);
  return { prev: i > 0 ? order[i - 1] : undefined, next: i >= 0 ? order[i + 1] : undefined };
});
const feedbackUrl = computed(
  () => `${theme.value.repoUrl}/issues/new?title=${encodeURIComponent(`[Docs ${currentPage.value?.code ?? ""}] `)}`,
);

function toTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/** 换页后让左目录露出当前这一篇：只在它不在可见范围里时滚动目录自己，不动页面 */
function revealActiveItem() {
  const scroller = document.querySelector<HTMLElement>(".docs-sidebar .sidebar-scroll");
  const item = scroller?.querySelector<HTMLElement>(".sb-item.is-active");
  if (!scroller || !item) return;
  const top = item.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  if (top < scroller.scrollTop || top + item.offsetHeight > scroller.scrollTop + scroller.clientHeight) {
    scroller.scrollTop = Math.max(0, top - scroller.clientHeight / 3);
  }
}

watch(
  () => route.path,
  () => {
    siteState.focusMode = false;
    void nextTick(revealActiveItem);
  },
);
onMounted(revealActiveItem);
</script>

<template>
  <div class="docs-workspace" :class="{ 'is-focus-mode': siteState.focusMode }">
    <aside class="docs-sidebar" aria-label="文档目录">
      <div class="sidebar-scroll">
        <DocSidebar />
      </div>
    </aside>

    <div class="docs-main-col">
      <article class="docs-paper">
        <div class="article-measure">
          <div class="page-meta-bar">
            <div class="breadcrumb">
              <a :href="withBase('/')">首页</a>
              <template v-if="sectionLabel">
                <span>/</span>
                <span>{{ sectionLabel }}</span>
              </template>
              <template v-if="currentPage">
                <span>/</span>
                <span style="color: var(--ink-main)">{{ currentPage.code }} {{ currentPage.short }}</span>
              </template>
            </div>
            <AiBar />
          </div>

          <!-- 全文检索只索引稳定页的正文（lib/search-index.ts）；编号作为结果里的元数据 -->
          <Content
            class="doc-content"
            :data-pagefind-body="currentPage && !currentPage.placeholder ? '' : undefined"
            :data-pagefind-meta="currentPage && !currentPage.placeholder ? `code:${currentPage.code}` : undefined"
          />
          <p v-if="currentPage?.placeholder" class="doc-placeholder">
            <span class="sb-soon-tag">待实装</span>
          </p>

          <div class="doc-bottom-nav">
            <div class="doc-pager">
              <a v-if="pager.prev" class="pager-card" :href="withBase(pager.prev.link)">
                <span class="pager-dir">← 上一篇</span>
                <span class="pager-title">{{ pager.prev.code }} · {{ pager.prev.short }}</span>
              </a>
              <a v-else class="pager-card" :href="withBase('/')">
                <span class="pager-dir">← 返回</span>
                <span class="pager-title">文档首页</span>
              </a>
              <a v-if="pager.next" class="pager-card is-next" :href="withBase(pager.next.link)">
                <span class="pager-dir">下一篇 →</span>
                <span class="pager-title">{{ pager.next.code }} · {{ pager.next.short }}</span>
              </a>
            </div>
            <div class="doc-feedback-bar">
              <span>{{ currentPage?.description }}</span>
              <a class="feedback-link" :href="feedbackUrl" target="_blank" rel="noopener noreferrer">
                <GithubIcon :size="13" />
                <span>在 GitHub 反馈此页</span>
              </a>
            </div>
          </div>
        </div>
      </article>
    </div>

    <DocToc />
  </div>

  <div class="focus-exit-pill" :class="{ visible: siteState.focusMode }" role="region" aria-label="专注阅读控制条">
    <span class="mono tnum">{{ siteState.readingPct }}%</span>
    <button class="focus-pill-btn" type="button" @click="toTop">↑ 回顶</button>
    <button class="focus-pill-btn" type="button" @click="siteState.focusMode = false">恢复三栏</button>
  </div>
</template>
