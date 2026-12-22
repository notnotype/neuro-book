<!--
  首页五分区卷目带。每栏列出该分区全部稳定页，再列出以 P 开头的规划功能（标“待实装”，指向只有标题的占位页）；
  其它占位页只出现在左侧目录里，首页不铺开。篇数只数稳定页。
-->
<script setup lang="ts">
import { computed } from "vue";
import { withBase } from "vitepress";
import { useCatalog } from "../../site-state";

const { sections } = useCatalog();

/** 首页重点推荐的两篇：带可直接上手的交互，用醒目底色与短标签 */
const FEATURED: Record<string, string> = { T6: "活交互", R1: "试算器" };

const columns = computed(() =>
  sections.value.map((s) => ({
    key: s.key,
    heading: s.heading,
    count: s.pages.filter((p) => !p.placeholder).length,
    pages: s.pages.filter((p) => !p.placeholder || p.code.startsWith("P")),
  })),
);
</script>

<template>
  <section class="catalog-band" aria-label="文档卷目总览">
    <div class="section-header-row">
      <h2 class="section-heading">按卷查阅 · 教程与参考分家</h2>
      <p class="section-sub">先动手跑通《星瑕》，再按需翻阅长篇指南、插件开发、协议手册与 AI 入口</p>
    </div>

    <div class="catalog-columns">
      <div v-for="col in columns" :key="col.key" class="catalog-col">
        <div class="catalog-col-head">
          <span class="catalog-col-title">{{ col.heading }}</span>
          <span class="catalog-col-count">{{ col.count }} 篇</span>
        </div>
        <ul class="catalog-list">
          <li v-for="p in col.pages" :key="p.link">
            <a class="catalog-item-btn" :class="{ featured: FEATURED[p.code] }" :href="withBase(p.link)" :title="p.title">
              <span class="catalog-code">{{ p.code }}</span>
              <span>{{ p.short }}</span>
              <span v-if="FEATURED[p.code]" class="catalog-live-dot">{{ FEATURED[p.code] }}</span>
              <span v-else-if="p.placeholder" class="catalog-soon-tag">待实装</span>
            </a>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
