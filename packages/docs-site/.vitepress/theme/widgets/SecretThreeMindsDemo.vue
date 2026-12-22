<!--
  T7 小组件“一句话三个人听”：台词居中，下面三个人。点谁就亮出谁对“那几年哥哥是被软禁”的知情程度与心里的话；
  底部开关“如果让读者一开始就知道真相”拨开后，台词不变，读者一格变成知道，浮出张力的变化。数据见 data/three-minds.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { MINDS, QUOTE, READER_KNOWS, SECRET, TWIST_EFFECT, TWIST_LABEL } from "./data/three-minds";

const selected = ref("jin");
const twist = ref(false);
const minds = computed(() => MINDS.map((m) => (twist.value && m.id === "reader" ? READER_KNOWS : m)));
const current = computed(() => minds.value.find((m) => m.id === selected.value)!);
const tone = (level: string) => (level === "knows" ? "ok" : level === "misbelieves" ? "bad" : "warn");
function flip() {
  twist.value = !twist.value;
  selected.value = "reader";
}
</script>

<template>
  <div class="w-stack">
    <p class="w-quote tmd-quote">“{{ QUOTE }}”</p>
    <p class="w-note" style="text-align: center; margin: -6px 0 0">秘密：{{ SECRET }}</p>
    <div class="w-grid-3" role="radiogroup" aria-label="选择视角">
      <button
        v-for="m in minds"
        :key="m.id"
        class="w-choice tmd-person"
        :class="{ active: selected === m.id }"
        type="button"
        role="radio"
        :aria-checked="selected === m.id"
        @click="selected = m.id"
      >
        <span class="tmd-avatar" aria-hidden="true">{{ m.who.slice(-1) }}</span>
        <span class="w-stack-sm" style="gap: 2px; min-width: 0">
          <span class="w-title">{{ m.who }}</span>
          <span class="w-note">{{ m.role }}</span>
        </span>
        <span class="w-tag" :class="tone(m.level)">{{ m.label }}</span>
      </button>
    </div>
    <Transition name="w-fade" mode="out-in">
      <div :key="current.id + current.level" class="w-panel w-stack-sm">
        <span class="w-row"><span class="w-tag" :class="tone(current.level)">{{ current.label }}</span><span class="w-mono" style="color: var(--ink-3)">{{ current.level }}</span></span>
        <p class="w-text" style="margin: 0; color: var(--ink-main)">{{ current.thought }}</p>
        <p v-if="current.source" class="w-note" style="margin: 0">出处：{{ current.source }}</p>
      </div>
    </Transition>
    <button class="w-switch" type="button" role="switch" :aria-checked="twist" @click="flip">
      <span class="w-switch-track" aria-hidden="true"></span>{{ TWIST_LABEL }}
    </button>
    <Transition name="w-fade">
      <div v-if="twist" class="reconcile-banner matched" role="status">{{ TWIST_EFFECT }}<span class="w-note" style="display: block">（张力说明是教学演示的文字，不是引擎生成的）</span></div>
    </Transition>
  </div>
</template>

<style>
.tmd-quote { text-align: center; font-size: 19px; margin: 4px 0 0; }
.tmd-person { display: flex; align-items: center; gap: 10px; }
.tmd-person .w-tag { margin-left: auto; }
.tmd-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  font-family: var(--font-kai);
  font-size: 15px;
  color: var(--accent-ink);
  background-color: var(--accent-soft);
}
</style>
