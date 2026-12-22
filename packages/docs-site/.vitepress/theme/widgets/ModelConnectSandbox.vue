<!--
  T4 小组件“练习版连接卡”：和应用首次引导里连模型的那一步同样的表单，但不联网。
  选服务商、贴上练习用的假密钥（密钥框不能手打，免得读者把真密钥贴进网页）、点测试连接看到连通；
  下面一排试错按钮，点哪一颗就显示应用里真会出现的那句报错，旁边写原因与下一步。数据见 data/model-connect.ts。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { defaultLine, ERRORS, LATENCY, NOTICE, OLLAMA_URL, PRACTICE_KEY, PROVIDERS, type ConnectError } from "./data/model-connect";

const props = withDefaults(defineProps<{ defaultProvider?: string }>(), { defaultProvider: "deepseek" });
const providerId = ref(PROVIDERS.some((p) => p.id === props.defaultProvider) ? props.defaultProvider : "deepseek");
const provider = computed(() => PROVIDERS.find((p) => p.id === providerId.value)!);
const key = ref("");
const customName = ref("我的中转站");
const customUrl = ref("https://example.com/v1");
const state = ref<"idle" | "testing" | "ok" | "error">("idle");
const error = ref<ConnectError | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

const ready = computed(() => provider.value.kind === "local" || key.value !== "");
const displayName = computed(() => (provider.value.kind === "custom" ? customName.value || "自定义" : provider.value.name));

function pick(id: string) {
  providerId.value = id;
  state.value = "idle";
  error.value = null;
}
function test() {
  clearTimeout(timer);
  error.value = null;
  state.value = "testing";
  timer = setTimeout(() => (state.value = "ok"), 700);
}
function fail(e: ConnectError) {
  clearTimeout(timer);
  error.value = e;
  state.value = "error";
}
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="w-stack">
    <div class="reconcile-banner" role="note">{{ NOTICE }}</div>

    <div class="w-panel-raised w-stack">
      <div class="mc-providers" role="radiogroup" aria-label="服务商">
        <button
          v-for="p in PROVIDERS"
          :key="p.id"
          class="w-choice mc-provider"
          :class="{ active: providerId === p.id }"
          type="button"
          role="radio"
          :aria-checked="providerId === p.id"
          @click="pick(p.id)"
        >{{ p.name }}</button>
      </div>

      <Transition name="w-fade" mode="out-in">
        <div v-if="provider.kind === 'local'" key="local" class="w-stack-sm">
          <label class="w-label" for="mc-url">本机地址</label>
          <input id="mc-url" class="uri-input" :value="OLLAMA_URL" readonly />
        </div>
        <div v-else :key="provider.kind" class="w-stack-sm">
          <template v-if="provider.kind === 'custom'">
            <label class="w-label" for="mc-name">服务名称</label>
            <input id="mc-name" v-model="customName" class="uri-input" />
            <label class="w-label" for="mc-api">接口地址（兼容 OpenAI）</label>
            <input id="mc-api" v-model="customUrl" class="uri-input" />
          </template>
          <label class="w-label" for="mc-key">密钥</label>
          <div class="w-row">
            <input id="mc-key" class="uri-input" :value="key" readonly placeholder="练习卡不能手打密钥" />
            <button class="mini-btn mini-btn-ghost" type="button" @click="key = PRACTICE_KEY">贴上练习用的密钥</button>
          </div>
        </div>
      </Transition>

      <div class="w-row-between">
        <button class="mini-btn mini-btn-approve" type="button" :disabled="!ready || state === 'testing'" @click="test">
          {{ state === "testing" ? "正在测试…" : "测试连接" }}
        </button>
        <span v-if="!ready" class="w-note">先贴上练习用的密钥</span>
      </div>

      <Transition name="w-fade" mode="out-in">
        <div v-if="state === 'ok'" key="ok" class="reconcile-banner matched" role="status">
          <strong>{{ LATENCY }}</strong>　{{ defaultLine(displayName) }}
        </div>
        <div v-else-if="state === 'error' && error" :key="error.button" class="calc-result err" role="alert">
          <div class="calc-res-uri" style="font-family: inherit">{{ error.message }}</div>
          <div class="calc-res-desc"><span class="w-label">原因　</span>{{ error.cause }}</div>
          <div class="calc-res-desc"><span class="w-label">下一步　</span>{{ error.fix }}</div>
        </div>
      </Transition>
    </div>

    <div class="w-stack-sm">
      <span class="w-label">提前演练报错：如果……</span>
      <div class="w-row">
        <button
          v-for="e in ERRORS"
          :key="e.button"
          class="preset-pill"
          :class="{ active: error?.button === e.button }"
          style="font-family: inherit"
          type="button"
          @click="fail(e)"
        >{{ e.button }}</button>
      </div>
    </div>
  </div>
</template>

<style>
.mc-providers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.mc-provider {
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-main);
}
@media (max-width: 480px) {
  .mc-providers { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
