<!--
  T6 小组件“边读边变”：左边《星瑕》前两章的六句关键正文，右边星瑕的人物卡。点一句或按上下方向键，
  人物卡就是读到那一句时的样子，比上一句变了的字段轻亮；往回点，数字立刻退回。
  每一刻的数字由真实 nb-canon 世界服务现场算出（canon/xingxia-world.ts），挂载后才在浏览器里重放，
  重放约半秒，期间人物卡显示占位符，不挪动布局。
-->
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import type { CharacterSnapshot } from "./canon/xingxia-world";

const props = withDefaults(defineProps<{ startAt?: string }>(), { startAt: "ch02-card" });

/** 六句正文与它们对应的样本变更（canon 样本里的变更编号） */
const SENTENCES = [
  { pos: "第 1 章 · 餐桌", text: "“吃完再走，今天降温。”", change: "c10" },
  { pos: "第 2 章 · 巷口", text: "松开了维持一早上的认知滤镜。", change: "c11" },
  { pos: "第 2 章 · 银行", text: "办了一张卡，存进两万联邦币。", change: "c14" },
  { pos: "第 2 章 · 甜品店", text: "订了一个草莓蛋糕。", change: "c15" },
  { pos: "第 2 章 · 归途", text: "哥哥的样子回来了。", change: "c16" },
  { pos: "第 2 章 · 门口", text: "“你走的那几年，一个电话都没有。”", change: "c17" },
] as const;
const START: Record<string, number> = { "ch02-card": 2 };

const index = ref(START[props.startAt] ?? 0);
const snapshots = shallowRef<CharacterSnapshot[] | null>(null);
const failed = ref(false);

onMounted(async () => {
  try {
    const { openXingxiaWorld, characterAfter } = await import("./canon/xingxia-world");
    const world = await openXingxiaWorld();
    snapshots.value = SENTENCES.map((s) => characterAfter(world, s.change));
  } catch (error) {
    console.warn("世界引擎重放失败", error);
    failed.value = true;
  }
});

const current = computed(() => snapshots.value?.[index.value]);
const previous = computed(() => (index.value > 0 ? snapshots.value?.[index.value - 1] : undefined));
const changed = (key: keyof CharacterSnapshot) =>
  Boolean(current.value && previous.value && current.value[key] !== previous.value[key]);
const fmt = (n: number) => n.toLocaleString("en-US");
/** 态度一栏引擎给的是“状态：原因”，卡片上只放状态，原因放在悬停提示里 */
const sisterShort = computed(() => current.value?.sister.split("：")[0] ?? "…");

const list = ref<HTMLElement>();
function onKey(e: KeyboardEvent) {
  const delta = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!delta) return;
  e.preventDefault();
  index.value = Math.max(0, Math.min(SENTENCES.length - 1, index.value + delta));
  list.value?.querySelectorAll<HTMLElement>("[role=option]")[index.value]?.focus();
}
</script>

<template>
  <div class="replay-grid">
    <div ref="list" class="replay-sentences" role="listbox" aria-label="选择《星瑕》句子" @keydown="onKey">
      <button
        v-for="(s, i) in SENTENCES"
        :key="s.change"
        class="replay-sent-btn"
        :class="{ active: i === index }"
        role="option"
        :aria-selected="i === index"
        :tabindex="i === index ? 0 : -1"
        type="button"
        @click="index = i"
      >
        <span class="replay-idx tnum">0{{ i + 1 }}</span>
        <span>{{ s.text }}</span>
      </button>
    </div>
    <div class="char-sheet" aria-live="polite">
      <div>
        <div class="char-sheet-head">
          <span class="char-name">星瑕 · 实时人物卡</span>
          <span class="char-pos">{{ SENTENCES[index].pos }}</span>
        </div>
        <div v-if="failed" class="char-rows" role="alert">
          <div class="char-row"><span class="char-label">世界引擎没能在这个浏览器里运行，点右上角“看 AI 等价版”查看同一份数据</span></div>
        </div>
        <div v-else class="char-rows">
          <div class="char-row" :class="{ changed: changed('form') }">
            <span class="char-label">现在的样子</span>
            <span class="char-val">{{ current?.form ?? "…" }}</span>
          </div>
          <div class="char-row" :class="{ changed: changed('mana') }">
            <span class="char-label">魔力</span>
            <span class="char-val mono tnum">{{ current ? fmt(current.mana) : "…" }}</span>
          </div>
          <div class="char-row" :class="{ changed: changed('deposit') }">
            <span class="char-label">存款（联邦币）</span>
            <span class="char-val mono tnum">{{ current ? fmt(current.deposit) : "…" }}</span>
          </div>
          <div class="char-row" :class="{ changed: changed('sister') }">
            <span class="char-label">妹妹的态度</span>
            <span class="char-val" :title="current?.sister">{{ sisterShort }}</span>
          </div>
        </div>
      </div>
      <div class="replay-foot">
        <span>点一句，或按方向键 ↑ ↓</span>
        <span class="mono tnum">{{ index + 1 }} / {{ SENTENCES.length }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.replay-foot {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--line-open);
  font-size: 12px;
  color: var(--ink-3);
  display: flex;
  justify-content: space-between;
}
</style>
