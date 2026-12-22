<!--
  红绿改动对照：用 nb-ui 的 diffRows（应用里 DiffView 用的同一份算法）先按行、再按字比，改了的字加深标出。
  只画改动的行，不画没变的上下文：审批卡里一般只有一两句。
-->
<script setup lang="ts">
import { computed } from "vue";
import { diffRows } from "@notnotype/nb-ui/diff";

const props = defineProps<{ before: string; after: string }>();
const rows = computed(() => diffRows(props.before, props.after).rows.filter((r) => r.kind !== "same"));
</script>

<template>
  <div class="diff-box">
    <template v-for="(r, i) in rows" :key="i">
      <div v-if="r.left" class="diff-row del">
        <span class="diff-sign">-</span>
        <span><span v-for="(p, j) in r.left" :key="j" :class="{ 'diff-mark': p.mark && r.kind === 'change' }">{{ p.text }}</span></span>
      </div>
      <div v-if="r.right" class="diff-row add">
        <span class="diff-sign">+</span>
        <span><span v-for="(p, j) in r.right" :key="j" :class="{ 'diff-mark': p.mark && r.kind === 'change' }">{{ p.text }}</span></span>
      </div>
    </template>
  </div>
</template>

<style>
.diff-mark {
  border-radius: 3px;
  font-weight: 600;
  box-shadow: inset 0 -1.5px 0 currentColor;
}
</style>
