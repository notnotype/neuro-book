<!--
  T5 小组件“让星璃审校发色矛盾”：上面并排两章原文，下面是对话。星璃查出矛盾、准备改第 1 章时停在审批卡上：
  批准，第 1 章改成淡金色；带理由拒绝（可点快捷理由），第 1 章不动，星璃改递一张改第 2 章的卡。原文随写入实时变化。
  “重来”由外壳换 key 重新挂载。数据见 data/lyra-walkthrough.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import DiffLines from "./parts/DiffLines.vue";
import {
  ASK, CARD_A, CARD_B, CH01, CH02, DONE_GOLD, DONE_SILVER, FOUND, GOLD_CH01, GOLD_CH02, QUICK_REASON, RETRY, SILVER_CH01, SILVER_CH02,
} from "./data/lyra-walkthrough";

type Step = "card-a" | "done-a" | "card-b" | "done-b";
const step = ref<Step>("card-a");
const reason = ref("");
const rejectReason = ref("");

const ch01 = computed(() => (step.value === "done-a" ? GOLD_CH01 : SILVER_CH01));
const ch02 = computed(() => (step.value === "done-b" ? SILVER_CH02 : GOLD_CH02));
const card = computed(() => (step.value === "card-a" ? CARD_A : step.value === "card-b" ? CARD_B : null));
const unified = computed(() => step.value === "done-a" || step.value === "done-b");

function approve() {
  step.value = step.value === "card-a" ? "done-a" : "done-b";
}
function reject() {
  rejectReason.value = reason.value.trim() || QUICK_REASON;
  step.value = "card-b";
}
</script>

<template>
  <div class="w-stack">
    <div class="w-grid-2">
      <div class="w-panel w-stack-sm" :class="{ 'law-changed': step === 'done-a' }">
        <span class="w-label">{{ CH01.label }}</span>
        <span class="w-quote">{{ ch01 }}</span>
      </div>
      <div class="w-panel w-stack-sm" :class="{ 'law-changed': step === 'done-b' }">
        <span class="w-label">{{ CH02.label }}</span>
        <span class="w-quote">{{ ch02 }}</span>
      </div>
    </div>
    <p class="w-note" style="margin: -4px 0 0" role="status">{{ unified ? "两章的发色已经统一" : "两章的发色对不上" }}</p>

    <div class="w-chat">
      <div class="w-msg user"><span class="w-msg-who">作者</span>{{ ASK }}</div>
      <div class="w-msg agent"><span class="w-msg-who">星璃</span>{{ FOUND }}</div>
      <template v-if="step === 'card-b' || step === 'done-b'">
        <div class="w-msg user"><span class="w-msg-who">作者 · 拒绝理由</span>{{ rejectReason }}</div>
        <div class="w-msg agent"><span class="w-msg-who">星璃</span>{{ RETRY }}</div>
      </template>
      <Transition name="w-fade" mode="out-in">
        <div v-if="card" :key="card.file" class="w-approval">
          <div class="approval-head">
            <span class="approval-who">星璃想修改这个文件</span>
            <span class="approval-badge">等你点头</span>
          </div>
          <div class="w-approval-file">{{ card.file }}</div>
          <DiffLines :before="card.del" :after="card.add" />
          <div class="w-stack-sm">
            <div v-if="step === 'card-a'" class="w-row">
              <input v-model="reason" class="w-reason" style="flex: 1; min-width: 160px" placeholder="拒绝原因（可不写）" aria-label="拒绝原因" />
              <button class="uri-chip" style="font-family: inherit" type="button" @click="reason = QUICK_REASON">{{ QUICK_REASON }}</button>
            </div>
            <div class="approval-btns" style="justify-content: flex-end">
              <button v-if="step === 'card-a'" class="mini-btn mini-btn-ghost" type="button" @click="reject">拒绝</button>
              <button class="mini-btn mini-btn-approve" type="button" @click="approve">批准</button>
            </div>
          </div>
        </div>
        <div v-else key="done" class="w-msg agent"><span class="w-msg-who">星璃</span>{{ step === "done-a" ? DONE_GOLD : DONE_SILVER }}</div>
      </Transition>
    </div>
  </div>
</template>

<style>
.law-changed {
  background-color: var(--diff-add-bg);
  border-color: var(--diff-add-line);
  transition: background-color 360ms var(--ease-layout), border-color 360ms var(--ease-layout);
}
</style>
