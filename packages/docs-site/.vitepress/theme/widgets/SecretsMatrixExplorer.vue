<!--
  T7 小组件“谁知道什么”：五个秘密 × 彗、星瑕、星瑾、读者与打算怎么揭。切换读到的位置，这一处变了的格子轻亮；
  点亮着的格子，下面显示这次变化的出处。上方三个快捷筛选按当前位置的矩阵过滤行。数据见 data/secrets-matrix.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { changeLine, COLUMNS, FILTERS, matrixAt, POSITIONS, SECRETS, type CellChange } from "./data/secrets-matrix";

const props = withDefaults(defineProps<{ positions?: string }>(), { positions: "initial,ch01-end,ch02-end" });
const shown = computed(() => POSITIONS.filter((p) => props.positions.split(",").includes(p.id)));
const position = ref("initial");
const filter = ref<(typeof FILTERS)[number]["id"]>("all");
const picked = ref<CellChange | null>(null);

const index = computed(() => POSITIONS.findIndex((p) => p.id === position.value));
const matrix = computed(() => matrixAt(position.value));
const before = computed(() => (index.value > 0 ? matrixAt(POSITIONS[index.value - 1].id) : matrix.value));
const changes = computed(() => POSITIONS[index.value].changes);
const changeAt = (secret: string, who: string) => changes.value.find((c) => c.secret === secret && c.who === who);

const rows = computed(() =>
  SECRETS.filter((s) => {
    const reader = matrix.value[s.id]["读者"];
    if (filter.value === "reader-knows") return reader === "知道";
    if (filter.value === "reader-not") return reader === "不知道";
    if (filter.value === "no-plan") return s.plan === "暂未安排";
    return true;
  }),
);
function go(id: string) {
  position.value = id;
  picked.value = POSITIONS.find((p) => p.id === id)!.changes[0] ?? null;
}
const tone = (v: string) => (v.startsWith("知道") ? "ok" : v === "信错了" ? "bad" : v === "怀疑" || v.startsWith("忘了") ? "warn" : "muted");
</script>

<template>
  <div class="w-stack">
    <div class="w-row-between">
      <div class="seg-group" role="radiogroup" aria-label="读到哪里">
        <button
          v-for="p in shown"
          :key="p.id"
          class="seg-btn"
          :class="{ active: position === p.id }"
          type="button"
          role="radio"
          :aria-checked="position === p.id"
          @click="go(p.id)"
        >{{ p.label }}</button>
      </div>
      <div class="w-row" role="group" aria-label="快捷筛选">
        <button
          v-for="f in FILTERS"
          :key="f.id"
          class="uri-chip"
          style="font-family: inherit"
          :class="{ active: filter === f.id }"
          type="button"
          :aria-pressed="filter === f.id"
          @click="filter = f.id"
        >{{ f.label }}</button>
      </div>
    </div>

    <div class="w-scroll">
      <table class="w-table sme-table">
        <thead>
          <tr><th>秘密</th><th v-for="c in COLUMNS" :key="c">{{ c }}</th><th>打算怎么揭</th></tr>
        </thead>
        <tbody>
          <tr v-for="s in rows" :key="s.id">
            <td>{{ s.secret }} <span class="w-tag" :class="s.tier === '绝密' ? 'bad' : 'muted'">{{ s.tier }}</span></td>
            <td v-for="c in COLUMNS" :key="c">
              <button
                v-if="changeAt(s.id, c)"
                class="w-cell changed"
                type="button"
                :aria-pressed="picked === changeAt(s.id, c)"
                @click="picked = changeAt(s.id, c) ?? null"
              ><span class="w-tag" :class="tone(matrix[s.id][c])">{{ matrix[s.id][c] }}</span></button>
              <span v-else class="w-tag" :class="tone(matrix[s.id][c])">{{ matrix[s.id][c] }}</span>
            </td>
            <td class="w-note">{{ s.plan }}</td>
          </tr>
          <tr v-if="!rows.length"><td :colspan="COLUMNS.length + 2" class="w-note">这个位置没有符合筛选的秘密</td></tr>
        </tbody>
      </table>
    </div>

    <Transition name="w-fade" mode="out-in">
      <div v-if="picked" :key="picked.secret + picked.who" class="w-panel w-text" role="status">
        {{ changeLine(picked, before[picked.secret][picked.who]) }}
      </div>
      <p v-else class="w-note" style="margin: 0">{{ changes.length ? "点亮着的格子看出处" : "故事开始前是初值；切到后面的位置看哪些格子变了" }}</p>
    </Transition>
    <p class="w-note" style="margin: 0">读者一列只按正文里的揭示计算：主角心里全知道，正文没写出来，读者仍是不知道。</p>
  </div>
</template>

<style>
.sme-table { min-width: 640px; }
.sme-table td { vertical-align: middle; }
</style>
