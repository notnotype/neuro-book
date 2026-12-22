<!--
  T1 小组件“同一场改稿，三种工具”：上面是同一段第 38 章正文与同一句需求，切换三枚标签看这一场改稿在三种工具里
  怎么走，下面四个维度跟着换成那一种工具的做法。NeuroBook 一栏收尾是一张红绿审批卡。数据见 data/three-tools.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { DIMENSIONS, NBOOK_DIFF, PASSAGE, REQUEST, TOOLS } from "./data/three-tools";

const toolId = ref("nbook");
const tool = computed(() => TOOLS.find((t) => t.id === toolId.value)!);
</script>

<template>
  <div class="w-stack">
    <div class="w-panel w-stack-sm">
      <span class="w-label">第 38 章 · 待改的一段</span>
      <p class="w-quote" style="margin: 0">{{ PASSAGE }}</p>
      <div class="w-msg user" style="align-self: flex-start; max-width: 100%"><span class="w-msg-who">作者</span>{{ REQUEST }}</div>
    </div>

    <div class="seg-group" role="tablist" aria-label="工具">
      <button
        v-for="t in TOOLS"
        :key="t.id"
        class="seg-btn"
        :class="{ active: toolId === t.id }"
        type="button"
        role="tab"
        :aria-selected="toolId === t.id"
        @click="toolId = t.id"
      >{{ t.name }}</button>
    </div>

    <Transition name="w-fade" mode="out-in">
      <div :key="tool.id" class="w-stack" role="tabpanel">
        <div class="reconcile-banner" :class="{ matched: tool.tone === 'ok' }">{{ tool.scene }}</div>
        <div v-if="tool.id === 'nbook'" class="w-approval">
          <div class="approval-head">
            <span class="approval-who">星璃想改第 38 章这一句</span>
            <span class="approval-badge">等你点头</span>
          </div>
          <div class="diff-box" style="margin-bottom: 0">
            <div class="diff-row del"><span class="diff-sign">-</span><span>{{ NBOOK_DIFF.del }}</span></div>
            <div class="diff-row add"><span class="diff-sign">+</span><span>{{ NBOOK_DIFF.add }}</span></div>
          </div>
        </div>
        <dl class="ttc-dims">
          <div v-for="(d, i) in DIMENSIONS" :key="d" class="ttc-dim">
            <dt class="w-label">{{ d }}</dt>
            <dd class="w-text">{{ tool.cells[i] }}</dd>
          </div>
        </dl>
      </div>
    </Transition>
  </div>
</template>

<style>
.ttc-dims {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}
.ttc-dim {
  border-radius: var(--r-control);
  border: 1px solid var(--line-soft);
  background-color: var(--bg-paper);
  padding: 10px 12px;
}
.ttc-dim dd { margin: 4px 0 0; }
@media (max-width: 560px) {
  .ttc-dims { grid-template-columns: minmax(0, 1fr); }
}
</style>
