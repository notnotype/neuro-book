<!--
  G8 小组件“同一个条目，三种视图”：星瑕条目里一段带活标签的主文字（V、StatBar、Pips、If、Ref），
  切换阅读位置与视图：作者阅读态（数值、进度条、圆点、走哪一支）、源码（作者写的标签）、AI 读到的带值写法
  （程序替 AI 填好的只读值，交回时自动去掉）。全部由真实的 nb-canon 在浏览器里算出，见 data/entry-anatomy.ts。
-->
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import type { AnatomyLine } from "./canon/xingxia-world";
import { POSITIONS, VIEWS } from "./data/entry-anatomy";

const rows = shallowRef<Record<string, AnatomyLine[]> | null>(null);
const failed = ref(false);
const position = ref<string>(POSITIONS[1].change);
const view = ref<(typeof VIEWS)[number]["id"]>("author");

onMounted(async () => {
  try {
    const [{ openXingxiaWorld }, { anatomyRows }] = await Promise.all([import("./canon/xingxia-world"), import("./data/entry-anatomy")]);
    rows.value = await anatomyRows(await openXingxiaWorld());
  } catch (error) {
    console.warn("世界引擎渲染条目失败", error);
    failed.value = true;
  }
});
const lines = computed(() => rows.value?.[position.value] ?? []);
const pct = (bar: { value: number; max: number }) => `${Math.max(0, Math.min(100, (bar.value / bar.max) * 100))}%`;
</script>

<template>
  <div class="w-stack">
    <div class="w-row-between">
      <div class="seg-group" role="radiogroup" aria-label="读到哪里">
        <button
          v-for="p in POSITIONS"
          :key="p.change"
          class="seg-btn"
          :class="{ active: position === p.change }"
          type="button"
          role="radio"
          :aria-checked="position === p.change"
          @click="position = p.change"
        >{{ p.label }}</button>
      </div>
      <div class="seg-group" role="tablist" aria-label="视图">
        <button
          v-for="v in VIEWS"
          :key="v.id"
          class="seg-btn"
          :class="{ active: view === v.id }"
          type="button"
          role="tab"
          :aria-selected="view === v.id"
          @click="view = v.id"
        >{{ v.label }}</button>
      </div>
    </div>

    <div v-if="failed" class="reconcile-banner" role="alert">世界引擎没能在这个浏览器里运行，点右上角“看 AI 等价版”查看同一份数据。</div>
    <div v-else class="w-panel-raised cea-sheet" :aria-busy="!rows">
      <div class="w-row-between cea-head">
        <span class="w-title">星瑕 · 主文字</span>
        <span class="w-tag muted">{{ POSITIONS.find((p) => p.change === position)?.label }}</span>
      </div>
      <template v-if="rows">
        <Transition name="w-fade" mode="out-in">
          <div :key="view + position" class="w-stack-sm">
            <div v-for="line in lines" :key="line.source" class="cea-line">
              <span class="w-tag muted cea-kind">{{ line.tag }}</span>
              <template v-if="view === 'author'">
                <span v-if="line.author.bar" class="cea-bar">
                  <span class="w-bar"><span :style="{ width: pct(line.author.bar) }"></span></span>
                  <span class="w-mono" style="white-space: nowrap">{{ line.author.bar.value.toLocaleString("en-US") }} / {{ line.author.bar.max.toLocaleString("en-US") }}</span>
                </span>
                <span v-else-if="line.author.pips" class="w-pips" :aria-label="line.author.text">
                  <span v-for="n in line.author.pips.count" :key="n" :class="{ on: n <= line.author.pips.on }"></span>
                </span>
                <span v-else class="w-text" style="color: var(--ink-main)">{{ line.author.text }}</span>
              </template>
              <code v-else class="w-mono cea-code">{{ view === "source" ? line.source : line.agent }}</code>
            </div>
          </div>
        </Transition>
      </template>
      <div v-else class="w-note">世界引擎正在浏览器里重放样书…</div>
    </div>
    <p v-if="view === 'agent'" class="w-note" style="margin: 0">标签里的值是程序替 AI 填好的只读装饰；AI 交回时这些值被自动去掉，源模板不会被改坏。</p>
  </div>
</template>

<style>
.cea-sheet { display: flex; flex-direction: column; gap: 10px; }
.cea-head { padding-bottom: 8px; border-bottom: 1px solid var(--line-open); }
.cea-line { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; gap: 10px; min-height: 30px; }
.cea-kind { justify-content: center; }
.cea-bar { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cea-code { color: var(--ink-main); overflow-wrap: anywhere; }
</style>
