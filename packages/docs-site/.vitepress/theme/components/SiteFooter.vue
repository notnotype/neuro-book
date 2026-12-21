<!-- 书卷三栏页尾：品牌与许可、分区导航与机器入口、外部链接（定稿原型 book-footer 移植） -->
<script setup lang="ts">
import { computed } from "vue";
import { withBase } from "vitepress";
import BrandMark from "./BrandMark.vue";
import { useCatalog } from "../site-state";

const { sections, theme } = useCatalog();

const sectionLinks = computed(() =>
  sections.value.map((s) => ({ label: s.label, link: s.pages.find((p) => !p.placeholder)?.link ?? "/" })),
);
</script>

<template>
  <footer class="book-footer" role="contentinfo">
    <div class="footer-hairline" aria-hidden="true"></div>
    <div class="footer-grid">
      <div class="footer-brand-col">
        <div class="footer-brand-row">
          <BrandMark style="width: 20px; height: 20px" />
          <span class="brand-word" style="font-size: 16px">NeuroBook</span>
          <span class="brand-sep" aria-hidden="true"></span>
          <span class="brand-sub">官方文档</span>
        </div>
        <p class="footer-tagline">本地优先的长篇创作书房与开放插件微内核，每一篇教程都可亲手试跑，每一份参考都直连规范真相源。</p>
        <p class="footer-copyright mono tnum">© 2026 NeuroBook · AGPL-3.0</p>
      </div>
      <div>
        <div class="footer-col-title">分区导航与机器入口</div>
        <div class="footer-link-grid">
          <template v-for="(s, i) in sectionLinks" :key="s.label">
            <a class="footer-link" :href="withBase(s.link)">{{ s.label }}</a>
            <a v-if="i === 0" class="footer-link mono" :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
            <a v-else-if="i === 1" class="footer-link mono" :href="withBase('/sitemap.xml')" target="_blank">sitemap.xml</a>
            <a v-else-if="i === 2" class="footer-link" :href="withBase('/ai/docs-skill')">在线文档 Skill</a>
            <a v-else-if="i === 3" class="footer-link mono" :href="withBase('/llms-full.txt')" target="_blank">llms-full.txt</a>
          </template>
        </div>
      </div>
      <div>
        <div class="footer-col-title">外部链接与社区</div>
        <div class="footer-link-list">
          <a class="footer-link" :href="theme.repoUrl" target="_blank" rel="noopener noreferrer">
            <span>GitHub 仓库</span>
            <span class="footer-ext-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="footer-link" href="https://neurobook.net" target="_blank" rel="noopener noreferrer">
            <span>NeuroBook 官网 · neurobook.net</span>
            <span class="footer-ext-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="footer-link" :href="`${theme.repoUrl}/issues`" target="_blank" rel="noopener noreferrer">
            <span>问题反馈 Issues</span>
            <span class="footer-ext-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="footer-link" :href="`${theme.repoUrl}/releases`" target="_blank" rel="noopener noreferrer">
            <span>发布说明 Releases</span>
            <span class="footer-ext-arrow" aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </div>
  </footer>
</template>
