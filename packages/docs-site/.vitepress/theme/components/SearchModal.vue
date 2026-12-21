<!--
  ⌘K 卷目检索（定稿原型 cmdModal）：按编号、标题、分区名与一句说明过滤全站卷目，方向键选、回车跳转、Esc 关闭。
  只搜卷目，不搜正文全文；全文检索另行接入。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter, withBase } from "vitepress";
import { siteState, useCatalog } from "../site-state";

const { sections } = useCatalog();
const router = useRouter();
const query = ref("");
const selected = ref(0);
const input = ref<HTMLInputElement>();

const results = computed(() => {
  const q = query.value.trim().toLowerCase();
  return sections.value.flatMap((s) =>
    s.pages
      .filter(
        (p) =>
          !q ||
          p.code.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          s.label.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q),
      )
      .map((p) => ({ ...p, sectionLabel: s.label })),
  );
});

watch(query, () => (selected.value = 0));
watch(
  () => siteState.searchOpen,
  async (open) => {
    if (!open) return;
    query.value = "";
    selected.value = 0;
    await nextTick();
    input.value?.focus();
  },
);

function go(link: string) {
  siteState.searchOpen = false;
  void router.go(withBase(link));
}

function onInputKey(e: KeyboardEvent) {
  const n = results.value.length;
  if (e.key === "ArrowDown" && n) {
    e.preventDefault();
    selected.value = (selected.value + 1) % n;
  } else if (e.key === "ArrowUp" && n) {
    e.preventDefault();
    selected.value = (selected.value - 1 + n) % n;
  } else if (e.key === "Enter" && n) {
    go(results.value[selected.value].link);
  }
}

function onGlobalKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    siteState.searchOpen = !siteState.searchOpen;
  } else if (e.key === "Escape" && siteState.searchOpen) {
    siteState.searchOpen = false;
  }
}

onMounted(() => document.addEventListener("keydown", onGlobalKey));
onBeforeUnmount(() => document.removeEventListener("keydown", onGlobalKey));
</script>

<template>
  <div
    class="modal-backdrop"
    :class="{ open: siteState.searchOpen }"
    role="dialog"
    aria-modal="true"
    aria-label="全站文档检索"
    @click.self="siteState.searchOpen = false"
  >
    <div class="glass-modal">
      <div class="cmd-input-row">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" style="color: var(--ink-3)"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input
          ref="input"
          v-model="query"
          class="cmd-input"
          type="text"
          placeholder="搜索教程、指南、插件或 URI 协议（如：世界引擎、子代理、bot://）"
          autocomplete="off"
          aria-label="检索关键词"
          @keydown="onInputKey"
        />
        <kbd class="kbd-chip">ESC</kbd>
      </div>
      <div class="cmd-results" role="listbox">
        <div v-if="!results.length" style="padding: 20px 12px; text-align: center; color: var(--ink-3); font-size: 14px">
          没有找到匹配「{{ query }}」的卷目
        </div>
        <button
          v-for="(p, i) in results"
          :key="p.link"
          class="cmd-item"
          :class="{ selected: i === selected }"
          role="option"
          :aria-selected="i === selected"
          type="button"
          @mouseenter="selected = i"
          @click="go(p.link)"
        >
          <span class="cmd-item-left">
            <span class="catalog-code">{{ p.code }}</span>
            <span class="cmd-item-title">{{ p.title }}</span>
          </span>
          <span class="cmd-item-sec">{{ p.placeholder ? "待实装" : p.sectionLabel }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
