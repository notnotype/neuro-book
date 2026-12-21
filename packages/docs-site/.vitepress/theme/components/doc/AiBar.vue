<!--
  页顶“复制 Markdown”与“在 AI 中打开”菜单。Markdown 取自构建产出的 `<页面地址>.md`（小组件已换成等价文字，
  见 lib/ai-artifacts.ts），开发服务由 config.ts 的中间件现生成同样的内容。

  ChatGPT 与 Claude 能从地址带入提示词，提示词只放 .md 地址，让对方自己去读；Gemini 没有预填参数，
  先把整页 Markdown 复制进剪贴板再打开，用户粘贴即可。复制要在用户点击的那一拍里发生，
  所以挂载后先把本页 Markdown 取好放着。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { withBase } from "vitepress";
import { copyText, showToast, useCatalog } from "../../site-state";

const { currentPage, theme } = useCatalog();
const open = ref(false);
const root = ref<HTMLElement>();
const markdown = ref<string | null>(null);

const mdPath = computed(() => (currentPage.value ? withBase(`${currentPage.value.link}.md`) : ""));
const mdUrl = computed(() => (currentPage.value ? `${theme.value.siteUrl}${currentPage.value.link}.md` : ""));
const prompt = computed(() => `Read ${mdUrl.value} so I can ask questions about it.`);

async function load() {
  markdown.value = null;
  if (!mdPath.value || currentPage.value?.placeholder) return;
  try {
    const res = await fetch(mdPath.value);
    if (res.ok) markdown.value = await res.text();
  } catch {
    // 离线或被拦：点击时再提示
  }
}

async function copyMarkdown() {
  if (markdown.value === null) await load();
  if (markdown.value === null) {
    showToast("没取到本页 Markdown，请稍后再试");
    return;
  }
  await copyText(markdown.value, "已复制本页 Markdown");
}

function openIn(target: "chatgpt" | "claude" | "gemini") {
  open.value = false;
  const q = encodeURIComponent(prompt.value);
  if (target === "chatgpt") window.open(`https://chat.openai.com/?hint=search&q=${q}`, "_blank", "noopener");
  else if (target === "claude") window.open(`https://claude.ai/new?q=${q}`, "_blank", "noopener");
  else {
    void copyMarkdown().then(() => showToast("已复制本页 Markdown，在 Gemini 里粘贴即可"));
    window.open("https://gemini.google.com/app", "_blank", "noopener");
  }
}

function onDocClick(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") open.value = false;
}

watch(mdPath, load);
onMounted(() => {
  void load();
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onKey);
});
onBeforeUnmount(() => {
  document.removeEventListener("click", onDocClick);
  document.removeEventListener("keydown", onKey);
});

const ITEMS = [
  { key: "chatgpt", label: "在 ChatGPT 中打开", hint: "带上本页 .md 地址提问", sub: "直带" },
  { key: "claude", label: "在 Claude 中打开", hint: "带上本页 .md 地址提问", sub: "直带" },
  { key: "gemini", label: "在 Gemini 中打开", hint: "复制 Markdown 后直接粘贴", sub: "先复制" },
] as const;
</script>

<template>
  <div v-if="currentPage && !currentPage.placeholder" ref="root" class="ai-bar">
    <button class="ai-action-btn" type="button" @click="copyMarkdown">复制 Markdown</button>
    <button
      class="ai-action-btn"
      type="button"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span>在 AI 中打开</span>
      <span class="caret-down" aria-hidden="true">▾</span>
    </button>
    <div class="glass-dropdown" :class="{ open }" role="menu">
      <button v-for="item in ITEMS" :key="item.key" class="glass-menu-item" role="menuitem" type="button" @click="openIn(item.key)">
        <span class="glass-menu-text">
          <span>{{ item.label }}</span>
          <span class="glass-menu-hint">{{ item.hint }}</span>
        </span>
        <span class="glass-menu-sub">{{ item.sub }}</span>
      </button>
      <div class="glass-menu-sep" role="separator"></div>
      <a class="glass-menu-item" role="menuitem" :href="mdPath" target="_blank" @click="open = false">
        <span class="glass-menu-text">
          <span>查看本页 .md 原文</span>
          <span class="glass-menu-hint">小组件已换成等价文字</span>
        </span>
        <span class="glass-menu-sub mono">.md</span>
      </a>
      <a class="glass-menu-item" role="menuitem" :href="withBase('/llms.txt')" target="_blank" @click="open = false">
        <span class="glass-menu-text">
          <span>查看 llms.txt 索引</span>
          <span class="glass-menu-hint">全站机器可读入口清单</span>
        </span>
        <span class="glass-menu-sub mono">.txt</span>
      </a>
    </div>
  </div>
</template>
