<!--
  浮岛左目录：五个分区，稳定页与占位页按顺序排在一起；有交互小组件的页带金点，占位页带“待实装”。
  桌面左栏与移动端抽屉共用，`home` 为真时在最前面加一行回首页。
-->
<script setup lang="ts">
import { withBase } from "vitepress";
import { useCatalog } from "../../site-state";

defineProps<{ home?: boolean }>();
const emit = defineEmits<{ navigate: [] }>();

const { sections, currentPath } = useCatalog();
</script>

<template>
  <div>
    <div v-if="home" class="sb-group" style="margin-bottom: 12px">
      <a class="sb-item" :class="{ 'is-active': currentPath === '/' }" :href="withBase('/')" @click="emit('navigate')">
        <span class="sb-code">首页</span>
        <span class="sb-title">动态舞台与卷目总览</span>
      </a>
    </div>
    <div v-for="s in sections" :key="s.key" class="sb-group" :data-group-key="s.key">
      <div class="sb-group-title">
        <span>{{ s.heading }}</span>
        <span class="mono tnum">{{ s.pages.filter((p) => !p.placeholder).length }}</span>
      </div>
      <a
        v-for="p in s.pages"
        :key="p.link"
        class="sb-item"
        :class="{ 'is-active': currentPath === p.link }"
        :href="withBase(p.link)"
        :aria-current="currentPath === p.link ? 'page' : undefined"
        @click="emit('navigate')"
      >
        <span class="sb-code">{{ p.code }}</span>
        <span class="sb-title">{{ p.title }}</span>
        <span v-if="p.placeholder" class="sb-soon-tag">待实装</span>
        <span v-else-if="p.live" class="sb-live-dot" title="本页有可交互的小组件"></span>
      </a>
    </div>
  </div>
</template>
