<!--
  正文小组件的统一外壳（定稿原型 widget-shell）：标题、“重来”与“看 AI 等价版”，下面是交互版或等价块。
  由 lib/widgets.ts 的 toWebMarkdown 生成：attrs 与 source 都是 URI 编码的字符串。

  - 登记了交互实现（registry.ts）：显示交互版；“重来”通过换 key 重新挂载它回到初始状态。
  - 没登记：显示等价块渲染出的 Markdown（默认插槽），不显示“重来”。
  - “看 AI 等价版”：原样显示 AI 读到的那段 Markdown 原文，再点一次切回。
  - 全文检索（Pagefind）不索引交互版，索引隐藏着的那份等价块，搜到的摘要是成句的话。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { WIDGETS } from "./registry";

const props = defineProps<{ name: string; attrs?: string; source?: string }>();

const entry = computed(() => (WIDGETS as Record<string, (typeof WIDGETS)[keyof typeof WIDGETS] | undefined>)[props.name]);
const parsedAttrs = computed<Record<string, string>>(() => {
  try {
    return JSON.parse(decodeURIComponent(props.attrs ?? "%7B%7D")) as Record<string, string>;
  } catch {
    return {};
  }
});
const sourceText = computed(() => decodeURIComponent(props.source ?? ""));
const title = computed(() => {
  if (entry.value?.title) return entry.value.title;
  const first = /\*\*(.+?)\*\*/.exec(sourceText.value)?.[1] ?? props.name;
  return first.replace(/^互动演示等价[表稿说明]*[：:]\s*/, "").replace(/`/g, "");
});

const showSource = ref(false);
const resetKey = ref(0);
</script>

<template>
  <div class="widget-shell" :data-widget="name">
    <div class="widget-header" data-pagefind-ignore>
      <div class="widget-title">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="color: var(--accent)" aria-hidden="true"><path d="M12 2 Q13.7 10.3 22 12 Q13.7 13.7 12 22 Q10.3 13.7 2 12 Q10.3 10.3 12 2 Z" /></svg>
        <span>{{ title }}</span>
      </div>
      <div class="widget-controls">
        <button v-if="entry && !showSource" class="widget-tool-btn" type="button" @click="resetKey++">↺ 重来</button>
        <button
          class="widget-tool-btn"
          :class="{ active: showSource }"
          type="button"
          :aria-pressed="showSource"
          @click="showSource = !showSource"
        >{{ showSource ? "回到网页版" : "看 AI 等价版" }}</button>
      </div>
    </div>
    <div class="widget-body">
      <pre v-if="showSource" class="ai-md-pre">{{ sourceText }}</pre>
      <template v-else-if="entry">
        <!-- 全文检索不收交互版里零散的按钮与数字，收下面这份隐藏的等价块：它和 AI 读到的是同一段话 -->
        <div data-pagefind-ignore="all">
          <component :is="entry.component" :key="resetKey" v-bind="parsedAttrs" />
        </div>
        <div hidden class="widget-search-copy">
          <slot />
        </div>
      </template>
      <div v-else class="widget-fallback">
        <slot />
      </div>
    </div>
  </div>
</template>

<style>
/* 等价块在外壳里：去掉引用自己的底色与边框（外壳的稿面已经是一层），标题已在外壳头部，隐去重复的第一行粗体 */
.widget-fallback > .doc-quote {
  margin: 0;
  padding: 0;
  background: none;
  border: 0;
}
.widget-fallback > .doc-quote > .doc-p:first-child:has(> strong:only-child) {
  display: none;
}
.widget-fallback > .doc-quote .table-scroll {
  margin: 0 0 12px;
}
.widget-fallback > .doc-quote > :last-child {
  margin-bottom: 0;
}
</style>
