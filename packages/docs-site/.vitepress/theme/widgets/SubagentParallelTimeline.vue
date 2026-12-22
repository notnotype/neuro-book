<!--
  G4 小组件“两个子代理并行”：左边主对话，右边两张子代理卡片，五步依次走：同时派发、并发跑动、审批冒泡到主桌面、
  子代理发问由父 Agent 代答、收拢交卷。第三步的审批卡停在主对话输入框上方，点批准进入下一步。数据见 data/subagents.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { AGENT_A, AGENT_B, STATUS_LABEL, STEPS, type AgentCard } from "./data/subagents";

const props = withDefaults(defineProps<{ steps?: string }>(), { steps: "5" });
const total = computed(() => Math.min(STEPS.length, Math.max(1, Number(props.steps) || STEPS.length)));
const step = ref(0);
const current = computed(() => STEPS[step.value]);
const history = computed(() => STEPS.slice(0, step.value + 1));
const tone = (c: AgentCard) => (c.status === "done" ? "ok" : c.status === "running" ? "" : "warn");
</script>

<template>
  <div class="w-stack">
    <div class="w-row-between">
      <div class="w-steps" role="tablist" aria-label="五步">
        <button
          v-for="(s, i) in STEPS.slice(0, total)"
          :key="s.title"
          class="w-step"
          :class="{ active: i === step, done: i < step }"
          type="button"
          role="tab"
          :aria-selected="i === step"
          @click="step = i"
        >{{ i + 1 }} {{ s.title }}</button>
      </div>
      <button class="mini-btn mini-btn-ghost" type="button" :disabled="step >= total - 1 || current.b.status === 'approval'" @click="step++">下一步 →</button>
    </div>

    <div class="w-grid-2">
      <div class="w-panel w-stack-sm">
        <span class="w-label">主对话 · 星璃</span>
        <div class="w-chat">
          <TransitionGroup name="w-fade">
            <div v-for="(s, i) in history" :key="s.title" class="w-msg agent" :style="{ opacity: i === step ? 1 : 0.62 }">{{ s.main }}</div>
          </TransitionGroup>
        </div>
        <div v-if="current.b.status === 'approval'" class="w-approval">
          <div class="approval-head">
            <span class="approval-who">来自 {{ AGENT_B }}</span>
            <span class="approval-badge">等你批准</span>
          </div>
          <div class="w-approval-file">session://drafts/ch11-ending.md</div>
          <div class="approval-btns" style="justify-content: flex-end; display: flex">
            <button class="mini-btn mini-btn-approve" type="button" @click="step++">批准</button>
          </div>
        </div>
        <div class="spt-input" aria-hidden="true">给星璃发消息…</div>
      </div>

      <div class="w-stack-sm">
        <div v-for="[name, c] in [[AGENT_A, current.a], [AGENT_B, current.b]] as const" :key="name" class="w-panel-raised w-stack-sm">
          <span class="w-row-between">
            <span class="w-title" style="font-size: 13.5px">{{ name }}</span>
            <span class="w-tag" :class="tone(c)">{{ STATUS_LABEL[c.status] }}</span>
          </span>
          <Transition name="w-fade" mode="out-in">
            <span :key="c.detail" class="w-note">{{ c.detail }}</span>
          </Transition>
        </div>
        <Transition name="w-fade" mode="out-in">
          <p :key="step" class="w-text" style="margin: 4px 0 0">{{ current.note }}</p>
        </Transition>
      </div>
    </div>
  </div>
</template>

<style>
.spt-input {
  margin-top: 4px;
  height: 34px;
  display: flex;
  align-items: center;
  padding: 0 12px;
  border-radius: var(--r-control);
  border: 1px solid var(--line-mid);
  background-color: var(--bg-elevated);
  font-size: 13px;
  color: var(--ink-3);
}
</style>
