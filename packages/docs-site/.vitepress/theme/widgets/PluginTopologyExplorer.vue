<!--
  B2 小组件“插件目录与运行位置”：左边是最小插件的目录树，点一个文件，右边亮出它在哪里跑（构建期、两端共用、
  浏览器、服务端或项目子进程）与它的职责、能导入的 SDK 子路径。键盘上下键在文件间移动。数据见 data/plugin-topology.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { FILES, ZONES } from "./data/plugin-topology";

const index = ref(2);
const file = computed(() => FILES[index.value]);
const tree = ref<HTMLElement>();
function onKey(e: KeyboardEvent) {
  const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!d) return;
  e.preventDefault();
  index.value = (index.value + d + FILES.length) % FILES.length;
  tree.value?.querySelectorAll<HTMLElement>("[role=option]")[index.value]?.focus();
}
const name = (path: string) => path.split("/").at(-1);
</script>

<template>
  <div class="w-grid-side">
    <div ref="tree" class="w-panel pte-tree" role="listbox" aria-label="插件目录" @keydown="onKey">
      <span class="w-label">hello-plugin/</span>
      <template v-for="(f, i) in FILES" :key="f.path">
        <span v-if="f.depth && (i === 0 || FILES[i - 1].path.split('/')[0] !== f.path.split('/')[0])" class="pte-dir w-mono">{{ f.path.split("/")[0] }}/</span>
        <button
          class="pte-file w-mono"
          :class="{ active: i === index }"
          :style="{ paddingLeft: `${10 + f.depth * 14}px` }"
          type="button"
          role="option"
          :aria-selected="i === index"
          :tabindex="i === index ? 0 : -1"
          @click="index = i"
        >{{ name(f.path) }}</button>
      </template>
    </div>

    <div class="w-stack">
      <div class="pte-zones" aria-hidden="true">
        <span v-for="z in ZONES" :key="z.id" class="pte-zone" :class="{ on: z.id === file.zone }">{{ z.label }}</span>
      </div>
      <Transition name="w-fade" mode="out-in">
        <div :key="file.path" class="w-panel-raised w-stack-sm">
          <span class="w-mono" style="font-weight: 600; color: var(--ink-main)">{{ file.path }}</span>
          <span class="w-row"><span class="w-label">运行位置</span><span class="w-tag">{{ file.runs }}</span></span>
          <p class="w-text" style="margin: 0">{{ file.duty }}</p>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style>
.pte-tree { display: flex; flex-direction: column; gap: 2px; }
.pte-dir { padding: 4px 10px 0 24px; color: var(--ink-3); }
.pte-file {
  text-align: left;
  padding-top: 5px;
  padding-bottom: 5px;
  padding-right: 10px;
  border-radius: var(--r-item);
  color: var(--ink-2);
  transition: background-color var(--motion-fast), color var(--motion-fast);
}
.pte-file:hover { background-color: var(--bg-hover); color: var(--ink-main); }
.pte-file.active { background-color: var(--bg-active); color: var(--accent-ink); font-weight: 600; }
.pte-zones { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.pte-zone {
  text-align: center;
  font-size: 12px;
  padding: 7px 4px;
  border-radius: var(--r-item);
  border: 1px dashed var(--line-mid);
  color: var(--ink-3);
  transition: background-color var(--motion-base), color var(--motion-base), border-color var(--motion-base);
}
.pte-zone.on { border-style: solid; border-color: var(--accent-line); background-color: var(--accent-soft); color: var(--accent-ink); font-weight: 600; }
@media (max-width: 480px) {
  .pte-zones { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
