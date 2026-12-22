<!--
  A1 小组件“页顶四个 AI 按钮”：还原文档页右上角的复制 Markdown 与三个“在 AI 中打开”，以示例页（T8）演示：
  复制 Markdown 真的取来那一页的 .md、写进剪贴板并显示开头；ChatGPT 与 Claude 显示拼好的地址与预填提示词（不跳走，
  另给一个真正打开的链接）；Gemini 先复制整页 Markdown 并说明要粘贴一次。地址与提示词与页顶调用同一份函数（ai-links.ts）。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { useData, withBase } from "vitepress";
import { copyText } from "../site-state";
import { aiOpenUrl, aiPrompt, GEMINI_HINT } from "../ai-links";
import { BUTTONS, type ToolbarButton } from "./data/ai-toolbar";

const props = withDefaults(defineProps<{ samplePage?: string }>(), { samplePage: "/tutorials/safe-workspace" });
const { theme } = useData<{ siteUrl: string }>();
const mdUrl = computed(() => `${theme.value.siteUrl}${props.samplePage}.md`);
const active = ref<ToolbarButton | null>(null);
const markdown = ref<string | null>(null);

async function fetchMarkdown() {
  if (markdown.value !== null) return markdown.value;
  try {
    const res = await fetch(withBase(`${props.samplePage}.md`));
    markdown.value = res.ok ? await res.text() : null;
  } catch {
    markdown.value = null;
  }
  return markdown.value;
}

async function press(b: ToolbarButton) {
  active.value = b;
  if (b.id === "copy" || b.id === "gemini") {
    const text = await fetchMarkdown();
    if (text !== null) await copyText(text, b.id === "copy" ? "已复制纯 Markdown" : "已复制本页 Markdown，在 Gemini 里粘贴即可");
  }
}
const head = computed(() => markdown.value?.split("\n").slice(0, 14).join("\n") ?? "正在取示例页的 .md…");
</script>

<template>
  <div class="w-stack">
    <div class="w-row">
      <span class="w-label">示例页 {{ samplePage }}</span>
      <button
        v-for="b in BUTTONS"
        :key="b.id"
        class="ai-action-btn"
        :class="{ 'adt-active': active?.id === b.id }"
        type="button"
        @click="press(b)"
      >{{ b.label }}</button>
    </div>

    <Transition name="w-fade" mode="out-in">
      <div v-if="active" :key="active.id" class="w-panel w-stack-sm">
        <span class="w-row"><span class="w-title">{{ active.label }}</span><span class="w-tag" :class="active.paste.startsWith('不需要') ? 'ok' : 'warn'">{{ active.paste }}</span></span>
        <p class="w-text" style="margin: 0">{{ active.action }}</p>
        <template v-if="active.id === 'copy'">
          <pre class="w-code scroll">{{ head }}</pre>
        </template>
        <template v-else-if="active.id === 'gemini'">
          <div class="reconcile-banner" role="status">{{ GEMINI_HINT }}</div>
        </template>
        <template v-else>
          <span class="w-label">预填的提示词</span>
          <code class="w-code">{{ aiPrompt(mdUrl) }}</code>
          <span class="w-label">打开的地址</span>
          <code class="w-code">{{ aiOpenUrl(active.id, mdUrl) }}</code>
          <a class="w-note" :href="aiOpenUrl(active.id, mdUrl)" target="_blank" rel="noopener noreferrer">真的打开 →</a>
        </template>
        <p class="w-note" style="margin: 0">适合：{{ active.scene }}</p>
      </div>
      <p v-else class="w-note" style="margin: 0">点上面任意一个按钮，看它实际做了什么。</p>
    </Transition>
  </div>
</template>

<style>
.adt-active { border-color: var(--accent-line); color: var(--accent-ink); background-color: var(--bg-active); }
</style>
