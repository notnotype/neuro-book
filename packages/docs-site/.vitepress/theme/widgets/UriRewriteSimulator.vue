<!--
  R1 小组件“单数地址改写与权限”：选会话类型、输入地址（或点预设），即时显示改写后的全局地址、是不是会话自有目录，
  以及 ask 模式下写入的结果或失败码。改写规则在 data/uri-rewrite.ts，等价块每一行都用同一个函数核对过。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { CONTEXTS, PRESETS, rewriteUri } from "./data/uri-rewrite";

const contextId = ref("project");
const input = ref("project://第1章.md");
const ctx = computed(() => CONTEXTS.find((c) => c.id === contextId.value)!);
const result = computed(() => rewriteUri(ctx.value, input.value));
function preset(p: (typeof PRESETS)[number]) {
  contextId.value = p.context;
  input.value = p.input;
}
</script>

<template>
  <div class="w-stack">
    <div class="calc-controls" style="margin-bottom: 0">
      <div class="calc-row">
        <span class="calc-label">会话</span>
        <div class="seg-group" role="radiogroup" aria-label="会话类型">
          <button v-for="c in CONTEXTS" :key="c.id" class="seg-btn" :class="{ active: contextId === c.id }" type="button" role="radio" :aria-checked="contextId === c.id" @click="contextId = c.id">{{ c.label }}</button>
        </div>
      </div>
      <div class="calc-row">
        <span class="calc-label">地址</span>
        <input v-model="input" class="uri-input" spellcheck="false" aria-label="单数或短名地址" />
      </div>
      <div class="calc-row">
        <span class="calc-label">试试</span>
        <button
          v-for="(p, i) in PRESETS"
          :key="i"
          class="uri-chip"
          :class="{ active: p.context === contextId && p.input === input }"
          type="button"
          @click="preset(p)"
        >{{ p.input }}<template v-if="p.context === 'none' || p.context === 'sub'"> · {{ CONTEXTS.find((c) => c.id === p.context)!.label }}</template></button>
      </div>
    </div>

    <Transition name="w-fade" mode="out-in">
      <div :key="contextId + input" class="calc-result" :class="{ err: !result.ok || result.write.includes('被拒') }" role="status">
        <div class="calc-res-head">
          <span class="w-label">改写后的全局地址</span>
          <span class="calc-perm-pill">{{ result.write }}</span>
        </div>
        <div class="calc-res-uri">{{ result.ok ? result.uri : `改写失败：${result.code}` }}</div>
        <div class="calc-res-desc">
          会话自有目录（own）：{{ result.ok && result.own ? "是" : "否" }}<template v-if="result.ok && result.ownNote">（{{ result.ownNote }}）</template>
          · 写入结果按 ask 模式
        </div>
      </div>
    </Transition>
  </div>
</template>
