<!--
  A2 小组件“安装文档 Skill”：选工具，生成把线上 skill.md 存进它的 Skill 目录的命令（可一键复制）；右侧是 Agent
  读文档的三步；底部按钮从本站取 T8 或 G9 页的 .md 实时内容，看 Agent 真正拉到的是什么。数据见 data/docs-skill.ts。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { useData, withBase } from "vitepress";
import { copyText } from "../site-state";
import { installCommand, PREVIEWS, STEPS, TOOLS } from "./data/docs-skill";

const props = withDefaults(defineProps<{ defaultTool?: string }>(), { defaultTool: "generic" });
const { theme } = useData<{ siteUrl: string }>();
const toolId = ref(TOOLS.some((t) => t.id === props.defaultTool) ? props.defaultTool : "generic");
const tool = computed(() => TOOLS.find((t) => t.id === toolId.value)!);
const command = computed(() => installCommand(tool.value, theme.value.siteUrl));
const steps = computed(() => STEPS(theme.value.siteUrl));

const preview = ref<{ code: string; text: string } | null>(null);
const loading = ref(false);
async function load(p: (typeof PREVIEWS)[number]) {
  loading.value = true;
  try {
    const res = await fetch(withBase(`${p.link}.md`));
    if (!res.ok) throw new Error(String(res.status));
    preview.value = { code: p.code, text: (await res.text()).split("\n").slice(0, 28).join("\n") };
  } catch {
    preview.value = { code: p.code, text: `取不到 ${p.link}.md（开发服务下由中间件提供，构建后是静态文件）` };
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="w-stack">
    <div class="seg-group" role="radiogroup" aria-label="工具">
      <button
        v-for="t in TOOLS"
        :key="t.id"
        class="seg-btn"
        :class="{ active: toolId === t.id }"
        type="button"
        role="radio"
        :aria-checked="toolId === t.id"
        @click="toolId = t.id"
      >{{ t.label }}</button>
    </div>

    <div class="w-grid-2">
      <div class="w-stack-sm">
        <span class="w-label">{{ tool.name }}</span>
        <div class="w-code dsi-cmd">
          <span>{{ command }}</span>
          <button class="cmd-copy-btn" type="button" @click="copyText(command, tool.id === 'neurobook' ? '步骤已复制' : '命令已复制')">复制</button>
        </div>
        <p class="w-note" style="margin: 0">放在：{{ tool.path }}</p>
        <p class="w-note" style="margin: 0">{{ tool.effect }}</p>
      </div>
      <ol class="dsi-steps">
        <li v-for="(s, i) in steps" :key="s.title" class="w-panel">
          <span class="w-tag strong">{{ i + 1 }} · {{ s.title }}</span>
          <span class="w-text">{{ s.text }}</span>
        </li>
      </ol>
    </div>

    <div class="w-row">
      <span class="w-label">预览 Agent 实际拉到的纯 Markdown</span>
      <button v-for="p in PREVIEWS" :key="p.code" class="uri-chip" :class="{ active: preview?.code === p.code }" type="button" :disabled="loading" @click="load(p)">{{ p.code }} · {{ p.link }}.md</button>
    </div>
    <Transition name="w-fade">
      <pre v-if="preview" class="w-code scroll">{{ preview.text }}</pre>
    </Transition>
  </div>
</template>

<style>
.dsi-cmd { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.dsi-cmd > span { min-width: 0; }
.dsi-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.dsi-steps li { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
</style>
