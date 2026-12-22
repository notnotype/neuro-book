<!--
  A3 小组件“机器可读入口”：四个标签对应 llms.txt、单页 .md 镜像、llms-full.txt 与 sitemap.xml，都是本站此刻真实的文件。
  单页镜像一栏左右对照：左边是 T1 页源稿里第一个小组件那一段（:::widget 加 ai-fallback），右边是构建同一个
  toAiMarkdown 转出来的样子。开发服务下没有 sitemap（构建时才生成），那一栏会说明。数据见 data/machine-index.ts。
-->
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useData, withBase } from "vitepress";
import { scanWidgets, toAiMarkdown } from "../../lib/widgets";
import sampleSource from "../../../content/tutorials/overview.md?raw";
import { ENTRIES, SAMPLE_PAGE } from "./data/machine-index";

const props = withDefaults(defineProps<{ defaultTab?: string }>(), { defaultTab: "llms" });
const { theme } = useData<{ siteUrl: string }>();
const tab = ref(ENTRIES.some((e) => e.id === props.defaultTab) ? props.defaultTab : "llms");
const entry = computed(() => ENTRIES.find((e) => e.id === tab.value)!);
const texts = ref<Record<string, string>>({});

/** 源稿里第一个小组件那一段，与它转成 AI 版之后的样子 */
const sample = computed(() => {
  const src = sampleSource.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const block = scanWidgets(src).blocks[0];
  const lines = src.split("\n").slice(block.startLine, block.endLine + 1).join("\n");
  return { source: lines, ai: toAiMarkdown(lines) };
});

async function load(id: string) {
  if (id === "page" || texts.value[id] !== undefined) return;
  const path = ENTRIES.find((e) => e.id === id)!.path;
  try {
    const res = await fetch(withBase(path));
    const body = res.ok ? await res.text() : "";
    texts.value = { ...texts.value, [id]: res.ok ? body : "" };
  } catch {
    texts.value = { ...texts.value, [id]: "" };
  }
}
watch(tab, load, { immediate: true });

const shown = computed(() => {
  const text = texts.value[tab.value];
  if (text === undefined) return "正在取…";
  if (!text) return tab.value === "sitemap" ? "开发服务下没有 sitemap.xml：它在构建时生成。" : "没有取到这个文件。";
  const lines = text.split("\n");
  const head = (tab.value === "sitemap" ? text.replace(/></g, ">\n<").split("\n") : lines).slice(0, 26).join("\n");
  return tab.value === "full" ? `共 ${lines.length.toLocaleString("en-US")} 行，${(text.length / 1024).toFixed(0)} KB（下面是开头）\n\n${head}` : head;
});
</script>

<template>
  <div class="w-stack">
    <div class="seg-group" role="tablist" aria-label="机器可读入口">
      <button
        v-for="e in ENTRIES"
        :key="e.id"
        class="seg-btn"
        :class="{ active: tab === e.id }"
        type="button"
        role="tab"
        :aria-selected="tab === e.id"
        @click="tab = e.id"
      >{{ e.tab }}</button>
    </div>
    <div class="w-row">
      <code class="w-mono" style="color: var(--ink-main)">{{ theme.siteUrl }}{{ entry.path }}</code>
      <span class="w-tag muted">{{ entry.format }}</span>
    </div>
    <p class="w-text" style="margin: 0">{{ entry.scope }}。{{ entry.use }}。</p>
    <Transition name="w-fade" mode="out-in">
      <div v-if="tab === 'page'" key="page" class="w-grid-2">
        <div class="w-stack-sm">
          <span class="w-label">源稿 content/{{ SAMPLE_PAGE.file }}（小组件那一段）</span>
          <pre class="w-code scroll">{{ sample.source }}</pre>
        </div>
        <div class="w-stack-sm">
          <span class="w-label">{{ SAMPLE_PAGE.link }}.md 里的同一段</span>
          <pre class="w-code scroll">{{ sample.ai }}</pre>
        </div>
      </div>
      <pre v-else :key="tab" class="w-code scroll">{{ shown }}</pre>
    </Transition>
  </div>
</template>
