<!--
  T6 小组件“蛋糕账本”：存款流水三行（期初、办卡、订蛋糕），改蛋糕价钱后真实 nb-canon 重算余额，
  并按引擎给出的核对提醒显示“正文写的”与“算出来的”差多少；对上时提醒消失、浮出正文后文那一句。

  改价钱是一次作者写入（editChangeAmount），交给引擎串行处理：连续输入时只保留最后一个值，
  上一次写完再写下一次，免得两次写入拿同一个基线版本互相冲突。
-->
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import type { PendingCheck, XingxiaWorld } from "./canon/xingxia-world";
import { CAKE_PRESETS, LATER_LINE } from "./data/world-engine-t6";

const props = withDefaults(defineProps<{ presets?: string }>(), { presets: CAKE_PRESETS.join(",") });
const PRESETS = computed(() => props.presets.split(",").map(Number).filter(Number.isFinite));

const ESTIMATE = 300;
const world = shallowRef<XingxiaWorld | null>(null);
const failed = ref(false);
const price = ref(ESTIMATE);
const opening = ref(0);
const afterCard = ref(0);
const balance = ref<number | null>(null);
const checks = shallowRef<PendingCheck[]>([]);
const busy = ref(false);

let api: typeof import("./canon/xingxia-world") | undefined;
let queued: number | null = null;

function read() {
  if (!world.value || !api) return;
  opening.value = api.characterAfter(world.value, "c10").deposit;
  afterCard.value = api.characterAfter(world.value, "c14").deposit;
  balance.value = api.characterAfter(world.value, "c15").deposit;
  checks.value = api.depositChecks(world.value);
}

onMounted(async () => {
  try {
    api = await import("./canon/xingxia-world");
    world.value = await api.openXingxiaWorld();
    read();
  } catch (error) {
    console.warn("世界引擎重放失败", error);
    failed.value = true;
  }
});

async function apply(next: number) {
  price.value = next;
  queued = next;
  if (busy.value || !world.value || !api) return;
  busy.value = true;
  try {
    while (queued !== null) {
      const amount = queued;
      queued = null;
      await api.editChangeAmount(world.value, "c15", amount);
      read();
    }
  } catch (error) {
    console.warn("改价钱失败", error);
    failed.value = true;
  } finally {
    busy.value = false;
  }
}

function onInput(e: Event) {
  const raw = Number((e.target as HTMLInputElement).value);
  if (!Number.isFinite(raw)) return;
  void apply(Math.max(0, Math.min(afterCard.value || 21800, Math.round(raw))));
}

const check = computed(() => checks.value[0]);
const fmt = (n: number | null) => (n === null ? "…" : n.toLocaleString("en-US"));
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("en-US")}`;
</script>

<template>
  <div>
    <div class="ledger-rows">
      <div class="ledger-row">
        <div>第 1 章 · 期初存款</div>
        <span class="ledger-delta tnum" style="color: var(--ink-3)">初值</span>
        <span class="ledger-bal tnum">{{ world ? fmt(opening) : "…" }}</span>
      </div>
      <div class="ledger-row">
        <div>第 2 章 · 给妹妹办卡</div>
        <span class="ledger-delta tnum">{{ world ? signed(afterCard - opening) : "…" }}</span>
        <span class="ledger-bal tnum">{{ world ? fmt(afterCard) : "…" }}</span>
      </div>
      <div class="ledger-row editable">
        <div>
          第 2 章 · 订草莓蛋糕
          <span class="ledger-note">{{ price === ESTIMATE ? "估计：正文未写价钱" : "你改过的价钱" }}</span>
        </div>
        <span class="ledger-delta tnum">-{{ price.toLocaleString("en-US") }}</span>
        <span class="ledger-bal tnum">{{ fmt(balance) }}</span>
      </div>
    </div>

    <div class="cake-controls">
      <div class="preset-row">
        <span style="font-size: 13px; color: var(--ink-3); margin-right: 4px">蛋糕价钱</span>
        <button
          v-for="v in PRESETS"
          :key="v"
          class="preset-pill"
          :class="{ active: price === v }"
          type="button"
          :disabled="!world"
          @click="apply(v)"
        >{{ v.toLocaleString("en-US") }}</button>
      </div>
      <label class="cake-input-wrap">
        <span>自定义</span>
        <input
          class="cake-input tnum"
          type="number"
          min="0"
          :max="afterCard || 21800"
          step="100"
          :value="price"
          :disabled="!world"
          aria-label="自定义蛋糕价钱"
          @input="onInput"
        />
      </label>
    </div>

    <div v-if="failed" class="reconcile-banner" role="alert">
      世界引擎没能在这个浏览器里运行，点右上角“看 AI 等价版”查看同一份数据。
    </div>
    <div v-else-if="world" class="reconcile-banner" :class="{ matched: !check }" role="status">
      <template v-if="check">
        <div>
          核对提醒：正文写手机弹出余额 <strong class="mono tnum">{{ fmt(check.written) }}</strong>，账本算出来是
          <strong class="mono tnum">{{ fmt(check.computed) }}</strong>（相差
          <strong class="mono tnum">{{ signed(check.computed - check.written) }}</strong>）。机器只提醒，不替你改稿子。
        </div>
      </template>
      <template v-else>
        <div>账本与正文核对一致：余额正好是 <strong class="mono tnum">{{ fmt(balance) }}</strong>，核对提醒已自动消除。</div>
        <div class="reconcile-quote">“{{ LATER_LINE }}”</div>
      </template>
    </div>
  </div>
</template>
