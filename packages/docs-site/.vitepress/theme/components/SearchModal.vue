<!--
  ⌘K 检索（定稿原型 cmdModal）：上面一栏按编号、标题、分区名与一句说明过滤卷目，下面一栏是 Pagefind 全文检索
  （构建时建索引，见 lib/search-index.ts），摘要里高亮命中的词。两栏共用一条键盘选择：上下键在全部结果里移动，
  回车跳转，Esc 关闭。没输入时只列卷目；开发服务下没有全文索引，只搜卷目并说明一句。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useData, useRouter, withBase } from "vitepress";
import { siteState, useCatalog } from "../site-state";
import { loadPagefind, searchFullText, type FullTextHit } from "./search/pagefind";

const { sections } = useCatalog();
const { site } = useData();
const router = useRouter();
const query = ref("");
const selected = ref(0);
const input = ref<HTMLInputElement>();
const list = ref<HTMLElement>();

/** 全文检索的状态：idle 没输入；loading 在查；ready 有结果（可能为空）；unavailable 没有索引（开发服务） */
const fullState = ref<"idle" | "loading" | "ready" | "unavailable">("idle");
const fullHits = shallowRef<FullTextHit[]>([]);

const catalogHits = computed(() => {
  const q = query.value.trim().toLowerCase();
  const all = sections.value.flatMap((s) =>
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
  // 有输入时卷目只留前几条，把位置让给全文结果
  return q ? all.slice(0, 5) : all;
});

type Item = { kind: "page"; href: string } | { kind: "text"; href: string };
const items = computed<Item[]>(() => [
  ...catalogHits.value.map((p) => ({ kind: "page" as const, href: withBase(p.link) })),
  ...fullHits.value.map((h) => ({ kind: "text" as const, href: h.url })),
]);

let searchSeq = 0;
watch(query, async (raw) => {
  selected.value = 0;
  const q = raw.trim();
  const seq = ++searchSeq;
  if (!q) {
    fullHits.value = [];
    fullState.value = "idle";
    return;
  }
  fullState.value = "loading";
  const api = await loadPagefind(site.value.base);
  if (seq !== searchSeq) return;
  if (!api) {
    fullHits.value = [];
    fullState.value = "unavailable";
    return;
  }
  const hits = await searchFullText(api, q);
  // 被后来的输入取代（Pagefind 的防抖返回 null，或者更晚的一次已经开始）时丢掉
  if (hits === null || seq !== searchSeq) return;
  fullHits.value = hits;
  fullState.value = "ready";
});

watch(
  () => siteState.searchOpen,
  async (open) => {
    if (!open) return;
    query.value = "";
    selected.value = 0;
    // 打开时就开始下载索引的入口文件，第一次输入不用再等它
    void loadPagefind(site.value.base);
    await nextTick();
    input.value?.focus();
  },
);

watch(selected, async () => {
  await nextTick();
  list.value?.querySelector<HTMLElement>(".cmd-item.selected")?.scrollIntoView({ block: "nearest" });
});

function go(href: string) {
  siteState.searchOpen = false;
  void router.go(href);
}

function onInputKey(e: KeyboardEvent) {
  const n = items.value.length;
  if (e.isComposing) return;
  if (e.key === "ArrowDown" && n) {
    e.preventDefault();
    selected.value = (selected.value + 1) % n;
  } else if (e.key === "ArrowUp" && n) {
    e.preventDefault();
    selected.value = (selected.value - 1 + n) % n;
  } else if (e.key === "Enter" && n) {
    e.preventDefault();
    go(items.value[Math.min(selected.value, n - 1)].href);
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

const textOffset = computed(() => catalogHits.value.length);
const noResults = computed(
  () => query.value.trim() !== "" && !catalogHits.value.length && fullState.value === "ready" && !fullHits.value.length,
);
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
          placeholder="搜索卷目与全文（如：世界引擎、回溯、bot://）"
          autocomplete="off"
          aria-label="检索关键词"
          aria-controls="cmd-results"
          :aria-activedescendant="items.length ? `cmd-item-${selected}` : undefined"
          @keydown="onInputKey"
        />
        <kbd class="kbd-chip">ESC</kbd>
      </div>
      <div id="cmd-results" ref="list" class="cmd-results" role="listbox" aria-label="检索结果">
        <div v-if="catalogHits.length" class="cmd-group-label">卷目</div>
        <button
          v-for="(p, i) in catalogHits"
          :id="`cmd-item-${i}`"
          :key="p.link"
          class="cmd-item"
          :class="{ selected: i === selected }"
          role="option"
          :aria-selected="i === selected"
          type="button"
          @mouseenter="selected = i"
          @click="go(withBase(p.link))"
        >
          <span class="cmd-item-left">
            <span class="catalog-code">{{ p.code }}</span>
            <span class="cmd-item-title">{{ p.title }}</span>
          </span>
          <span class="cmd-item-sec">{{ p.placeholder ? "待实装" : p.sectionLabel }}</span>
        </button>

        <template v-if="query.trim()">
          <div class="cmd-group-label">
            全文
            <span v-if="fullState === 'loading'" class="cmd-group-hint">正在检索…</span>
            <span v-else-if="fullState === 'unavailable'" class="cmd-group-hint">全文索引在构建版里生成，开发服务下只搜卷目</span>
          </div>
          <button
            v-for="(h, j) in fullHits"
            :id="`cmd-item-${textOffset + j}`"
            :key="h.url"
            class="cmd-item cmd-hit"
            :class="{ selected: textOffset + j === selected }"
            role="option"
            :aria-selected="textOffset + j === selected"
            type="button"
            @mouseenter="selected = textOffset + j"
            @click="go(h.url)"
          >
            <span class="cmd-hit-head">
              <span class="catalog-code">{{ h.code }}</span>
              <span class="cmd-item-title">{{ h.title }}</span>
              <span v-if="h.section" class="cmd-hit-section">› {{ h.section }}</span>
            </span>
            <!-- 摘要来自 Pagefind：正文已转义，只有 <mark> 是它加的 -->
            <span class="cmd-hit-excerpt" v-html="h.excerpt"></span>
          </button>
        </template>

        <div v-if="noResults" class="cmd-empty">没有找到与「{{ query.trim() }}」有关的卷目或正文</div>
      </div>
      <div class="cmd-foot" aria-hidden="true">
        <span><kbd class="kbd-chip">↑</kbd><kbd class="kbd-chip">↓</kbd> 选择</span>
        <span><kbd class="kbd-chip">↵</kbd> 打开</span>
        <span><kbd class="kbd-chip">ESC</kbd> 关闭</span>
      </div>
    </div>
  </div>
</template>
