<!--
  T8 小组件“六件事 × 四档审批模式”：拨四档开关，六行即时亮出“直接做”或“问你”；
  放行写入与自动判断也不放过的几格加重显示。点一行停下来的事，原地展开那张审批卡，可以试着带理由拒绝。
  切到全部放行时顶部亮起提醒。数据与判定说明见 data/approval-modes.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { AUTO_NOTE, causeFor, isDirect, MODES, ROWS, YOLO_WARNING, type ModeId } from "./data/approval-modes";

const props = withDefaults(defineProps<{ defaultMode?: string }>(), { defaultMode: "ask" });
const mode = ref<ModeId>(MODES.some((m) => m.id === props.defaultMode) ? (props.defaultMode as ModeId) : "ask");
const open = ref<string | null>(null);
const reason = ref("");
const rejected = ref<string | null>(null);

const rows = computed(() =>
  ROWS.map((r) => ({ ...r, verdict: r.verdicts[mode.value], direct: isDirect(r.verdicts[mode.value]), stress: r.stressed?.includes(mode.value) })),
);

function toggle(id: string, direct: boolean) {
  if (direct) return;
  open.value = open.value === id ? null : id;
  reason.value = "";
  rejected.value = null;
}
function setMode(id: ModeId) {
  mode.value = id;
  if (open.value && isDirect(ROWS.find((r) => r.id === open.value)!.verdicts[id])) open.value = null;
}
</script>

<template>
  <div class="w-stack">
    <div class="w-row-between">
      <div class="seg-group" role="radiogroup" aria-label="审批模式">
        <button
          v-for="m in MODES"
          :key="m.id"
          class="seg-btn"
          :class="{ active: mode === m.id }"
          type="button"
          role="radio"
          :aria-checked="mode === m.id"
          @click="setMode(m.id)"
        >{{ m.label }} <span class="w-mono" style="font-size: 11px; opacity: 0.75">{{ m.id }}</span></button>
      </div>
    </div>

    <Transition name="w-fade">
      <div v-if="mode === 'yolo'" class="reconcile-banner" role="status">{{ YOLO_WARNING }}</div>
    </Transition>

    <div class="w-stack-sm" role="list" aria-label="星璃常做的六件事">
      <div v-for="r in rows" :key="r.id" role="listitem">
        <button
          class="w-choice amm-row"
          :class="{ active: open === r.id }"
          type="button"
          :aria-expanded="r.direct ? undefined : open === r.id"
          :disabled="r.direct"
          @click="toggle(r.id, r.direct)"
        >
          <span class="w-text" style="color: var(--ink-main)">{{ r.action }}</span>
          <span class="w-tag" :class="[r.direct ? 'ok' : 'warn', { strong: r.stress }]">{{ r.verdict }}</span>
        </button>
        <Transition name="w-fade">
          <div v-if="open === r.id && r.card" class="w-approval amm-card">
            <div class="approval-head">
              <span class="approval-who">星璃想要{{ r.action }}</span>
              <span class="approval-badge">为什么会问：{{ causeFor(r, mode) }}</span>
            </div>
            <div class="w-approval-file">{{ r.card.target }}</div>
            <div class="diff-box">
              <div v-if="r.card.del" class="diff-row del"><span class="diff-sign">-</span><span>{{ r.card.del }}</span></div>
              <div class="diff-row add"><span class="diff-sign">+</span><span>{{ r.card.add }}</span></div>
            </div>
            <div v-if="rejected === r.id" class="reconcile-banner matched" role="status">
              已拒绝，星璃收到了你的理由：“{{ reason || "先别动" }}”，会照着重来。
            </div>
            <div v-else class="w-row">
              <input v-model="reason" class="w-reason" style="flex: 1; min-width: 160px" placeholder="写一句拒绝理由（可不写）" aria-label="拒绝理由" />
              <button class="mini-btn mini-btn-ghost" type="button" @click="rejected = r.id">拒绝</button>
              <button class="mini-btn mini-btn-approve" type="button" @click="open = null">批准</button>
            </div>
          </div>
        </Transition>
      </div>
    </div>
    <p v-if="mode === 'auto'" class="w-note">{{ AUTO_NOTE }}</p>
  </div>
</template>

<style>
.amm-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.amm-row:disabled { cursor: default; }
.amm-row:disabled:hover { border-color: var(--line-soft); }
.amm-row .w-tag { white-space: normal; text-align: right; }
.amm-card { margin-top: 6px; }
</style>
