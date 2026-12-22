<!--
  T1 小组件“三档 AI 辅助程度”：三张档位卡，点哪一档，下面的工作台缩略图跟着变：纯手搓没有 AI 入口，
  轻量协作只在角落留一个收起的入口，深度共创打开作品时 AI 助手就展开在侧。数据见 data/assist-levels.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { LEVELS } from "./data/assist-levels";

const props = withDefaults(defineProps<{ default?: string }>(), { default: "light" });
const value = ref(LEVELS.some((l) => l.value === props.default) ? props.default : "light");
const level = computed(() => LEVELS.find((l) => l.value === value.value)!);
</script>

<template>
  <div class="w-stack">
    <div class="w-grid-3" role="radiogroup" aria-label="AI 辅助程度">
      <button
        v-for="l in LEVELS"
        :key="l.value"
        class="w-choice w-stack-sm"
        :class="{ active: value === l.value }"
        type="button"
        role="radio"
        :aria-checked="value === l.value"
        @click="value = l.value"
      >
        <span class="w-row-between">
          <span class="w-title">{{ l.label }}</span>
          <span class="w-mono" style="color: var(--ink-3)">{{ l.value }}</span>
        </span>
        <span class="w-note">{{ l.audience }}</span>
      </button>
    </div>

    <div class="als-desk" :data-level="value" aria-hidden="true">
      <div class="als-tree"><span></span><span></span><span></span><span></span></div>
      <div class="als-paper">
        <span style="width: 40%"></span><span></span><span></span><span style="width: 82%"></span><span></span><span style="width: 64%"></span>
      </div>
      <div class="als-ai">
        <span class="als-ai-head">星璃</span>
        <span></span><span style="width: 70%"></span><span></span>
      </div>
      <span class="als-ai-pill">星璃</span>
    </div>
    <Transition name="w-fade" mode="out-in">
      <p :key="level.value" class="w-text" style="margin: 0">{{ level.behavior }}</p>
    </Transition>
  </div>
</template>

<style>
.als-desk {
  position: relative;
  display: grid;
  grid-template-columns: 0.55fr 2fr 0fr;
  gap: 10px;
  height: 168px;
  padding: 10px;
  border-radius: var(--r-control);
  background-color: var(--bg-recessed);
  border: 1px solid var(--line-soft);
  transition: grid-template-columns var(--motion-enter) var(--ease-layout);
  overflow: hidden;
}
.als-desk[data-level="deep"] { grid-template-columns: 0.55fr 1.5fr 1fr; }
.als-tree, .als-paper, .als-ai {
  border-radius: var(--r-item);
  background-color: var(--bg-paper);
  border: 1px solid var(--line-soft);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
}
.als-tree > span, .als-paper > span, .als-ai > span:not(.als-ai-head) { display: block; height: 7px; border-radius: 4px; background-color: var(--line-mid); width: 100%; }
.als-tree > span { width: 70%; }
.als-ai {
  opacity: 0;
  padding: 10px 0;
  border-width: 0;
  transition: opacity var(--motion-base), padding var(--motion-enter) var(--ease-layout);
}
.als-desk[data-level="deep"] .als-ai { opacity: 1; padding: 10px; border-width: 1px; }
.als-ai > span:not(.als-ai-head) { background-color: var(--accent-soft); }
.als-ai-head, .als-ai-pill { font-size: 11.5px; color: var(--accent-ink); font-weight: 600; }
.als-ai-pill {
  position: absolute;
  right: 18px;
  bottom: 16px;
  padding: 3px 10px;
  border-radius: var(--r-pill);
  background-color: var(--bg-elevated);
  border: 1px solid var(--accent-line);
  box-shadow: var(--shadow-card);
  opacity: 0;
  transform: translateY(6px);
  transition: opacity var(--motion-base), transform var(--motion-base) var(--ease-spring);
}
.als-desk[data-level="light"] .als-ai-pill { opacity: 1; transform: none; }
@media (prefers-reduced-motion: reduce) {
  .als-desk, .als-ai, .als-ai-pill { transition: none; }
}
</style>
