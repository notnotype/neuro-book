<!--
  G9 小组件“第 8 章回溯分叉”：上面是主线 main 的四个变更与从切口 c1 分出的 r1；右边并排对照主线（第 8 章末）
  与 r1（第 9 章）。切换分叉类型、勾选 carry 的字段，看 r1 的每个值从哪来；下面预览“单章两段讲两条线”，
  第 8 章开头与末尾各落在哪条线。数据见 data/worldline.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { CARRY, definition, FIELDS, FORK_TYPES, MAIN_CHANGES, r1Value, SPLIT, type ForkType } from "./data/worldline";

const type = ref<ForkType>("rollback");
const carry = ref(new Set<string>(CARRY.map((c) => c.id)));
const position = ref<(typeof SPLIT.positions)[number]["id"]>("end");
function toggle(id: string) {
  const next = new Set(carry.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  carry.value = next;
}
const rows = computed(() => FIELDS.map((f) => ({ ...f, r1: r1Value(f, type.value, carry.value) })));
const line = computed(() => SPLIT.positions.find((p) => p.id === position.value)!.line);
</script>

<template>
  <div class="w-stack">
    <div class="wfs-lines" aria-label="主线与分出的 r1">
      <div class="wfs-main">
        <span class="w-tag strong">main</span>
        <span v-for="c in MAIN_CHANGES" :key="c.id" class="wfs-node" :class="{ cut: c.id === 'c1', trigger: c.id === 'c4' && type === 'rollback' }">
          <span class="w-mono">{{ c.id }}</span><span class="w-note">{{ c.text }}</span>
        </span>
      </div>
      <div class="wfs-branch">
        <span class="wfs-elbow" aria-hidden="true">└─ 从 c1 分出</span>
        <span class="w-tag">r1 · {{ type }}</span>
      </div>
    </div>

    <div class="w-row-between">
      <div class="seg-group" role="radiogroup" aria-label="分叉类型">
        <button v-for="t in FORK_TYPES" :key="t.id" class="seg-btn" :class="{ active: type === t.id }" type="button" role="radio" :aria-checked="type === t.id" @click="type = t.id">{{ t.label }}</button>
      </div>
      <div class="w-row" role="group" aria-label="carry 字段">
        <span class="w-label">carry</span>
        <button
          v-for="c in CARRY"
          :key="c.id"
          class="uri-chip"
          :class="{ active: carry.has(c.id) && type === 'rollback' }"
          type="button"
          :disabled="type !== 'rollback'"
          :aria-pressed="carry.has(c.id)"
          @click="toggle(c.id)"
        >{{ c.path }}</button>
      </div>
    </div>
    <p class="w-note" style="margin: 0">{{ definition(type, carry) }}</p>

    <div class="w-scroll">
      <table class="w-table wfs-table">
        <thead><tr><th>字段</th><th>主线 main（第 8 章末）</th><th>r1（第 9 章）</th><th>r1 的值从哪来</th></tr></thead>
        <tbody>
          <tr v-for="r in rows" :key="r.label">
            <td class="w-label">{{ r.label }}</td>
            <td>{{ r.main }}</td>
            <td><Transition name="w-fade" mode="out-in"><span :key="r.r1.value" class="w-cell" :class="{ changed: r.r1.value !== r.main }" style="display: inline-block; padding: 1px 6px">{{ r.r1.value }}</span></Transition></td>
            <td class="w-note">{{ r.r1.from }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="w-panel w-row-between">
      <span class="w-text">单章两段讲两条线：{{ SPLIT.rule }}</span>
      <span class="w-row">
        <span class="seg-group">
          <button v-for="p in SPLIT.positions" :key="p.id" class="seg-btn" :class="{ active: position === p.id }" type="button" @click="position = p.id">{{ p.label }}</button>
        </span>
        <span class="w-tag strong" role="status">落在 {{ line }}</span>
      </span>
    </div>
  </div>
</template>

<style>
.wfs-lines { display: flex; flex-direction: column; gap: 6px; }
.wfs-main { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wfs-node {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 10px;
  border-radius: var(--r-item);
  border: 1px solid var(--line-soft);
  background-color: var(--bg-paper);
}
.wfs-node.cut { border-color: var(--accent-line); }
.wfs-node.trigger { border-color: var(--warn-line); background-color: var(--warn-bg); }
.wfs-branch { display: flex; align-items: center; gap: 8px; padding-left: 52px; }
.wfs-elbow { font-family: var(--font-mono); font-size: 12px; color: var(--ink-3); }
.wfs-table { min-width: 620px; }
@media (max-width: 560px) {
  .wfs-branch { padding-left: 8px; }
}
</style>
