<!--
  G7 小组件“时间约束”：两组互不相连的事（城门线 A、B、C 与旧事线 X、Y）交给真实的 nb-time 现场求解，
  显示每件事的范围与依据。“制造一条时间矛盾”给 C 加上“在 A 之前”：城门线三件事卷入冲突环、范围不可确定，
  旧事线不受影响（局部降级）。「几天」可在 2–9 天与 2–4 天之间切换，范围立刻按新词表重算，说法本身不变。
  计算在 data/time-playground.ts，与测试里核对等价块的是同一个函数。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { CALENDAR_NOTE, CONFLICT_SAID, FEW_DEFAULT, solveTimeDemo } from "./data/time-playground";

const conflict = ref(false);
const few = ref<"default" | "short">("default");
const results = computed(() => solveTimeDemo({ conflict: conflict.value, few: few.value === "default" ? FEW_DEFAULT : { min: 2, max: 4 } }));
const groups = computed(() => [
  { title: "分量一 · 城门线", items: results.value.filter((r) => r.group === 1) },
  { title: "分量二 · 旧事线", items: results.value.filter((r) => r.group === 2) },
]);
</script>

<template>
  <div class="w-stack">
    <p class="w-note" style="margin: 0">{{ CALENDAR_NOTE }}</p>
    <div class="w-row-between">
      <div class="w-row">
        <span class="w-label">「几天」</span>
        <button class="preset-pill" :class="{ active: few === 'default' }" type="button" @click="few = 'default'">{{ FEW_DEFAULT.min }}–{{ FEW_DEFAULT.max }} 天</button>
        <button class="preset-pill" :class="{ active: few === 'short' }" type="button" @click="few = 'short'">2–4 天</button>
      </div>
      <button class="w-switch" type="button" role="switch" :aria-checked="conflict" @click="conflict = !conflict">
        <span class="w-switch-track" aria-hidden="true"></span>制造一条时间矛盾（{{ CONFLICT_SAID }}）
      </button>
    </div>

    <div class="w-grid-2">
      <div v-for="g in groups" :key="g.title" class="w-stack-sm">
        <span class="w-label">{{ g.title }}</span>
        <div v-for="r in g.items" :key="r.id" class="w-panel tcp-event" :class="{ 'tcp-conflict': r.state === 'conflict' }">
          <span class="w-row-between">
            <span class="w-title"><span class="w-mono" style="color: var(--accent-ink)">{{ r.id }}</span> {{ r.name }}</span>
            <span v-if="r.state === 'conflict'" class="w-tag bad">time-conflict</span>
          </span>
          <span class="w-mono" style="color: var(--ink-3)">{{ r.said }}<template v-if="conflict && r.id === 'C'">；{{ CONFLICT_SAID }}</template></span>
          <Transition name="w-fade" mode="out-in">
            <span :key="r.range" class="w-text" :style="{ color: r.state === 'conflict' ? 'var(--diff-del-ink)' : 'var(--ink-main)', fontWeight: 600 }">{{ r.range }}</span>
          </Transition>
          <span v-if="r.basis.length" class="w-note">依据：{{ r.basis.join("；") }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style>
.tcp-event { display: flex; flex-direction: column; gap: 4px; transition: background-color 320ms var(--ease-layout), border-color 320ms var(--ease-layout); }
.tcp-conflict { background-color: var(--diff-del-bg); border-color: var(--diff-del-line); }
</style>
