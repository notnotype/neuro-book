<script setup lang="ts">
import {Input, Spinner} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import {streamLines} from "../host/api.js";
import type {SearchCheckoutDone, SearchHit, SearchRecordMatch} from "../host/types.js";
import LoadState from "../parts/LoadState.vue";
import PageShell from "../parts/PageShell.vue";
import SearchResults from "../parts/SearchResults.vue";

/**
 * 搜索页：结果流式到达、逐条出现。搜索词写在地址的 `q` 里，页头的输入框去抖 300 毫秒后改地址；同一时刻只跑一组，
 * 新的搜索开始时取消旧的（服务端也会结束旧的子进程）。
 */
const route = useRoute();
const router = useRouter();
const records = shallowRef<SearchRecordMatch[]>([]);
const hits = shallowRef<SearchHit[]>([]);
const done = shallowRef<SearchCheckoutDone[]>([]);
const finished = ref(false);
/** 当前这批结果是哪个搜索词的：开始搜时（清结果的同一处）才换，高亮与结果对得上；也当结果零件的 key，换词时历史收起。 */
const searchedQ = ref("");
const error = ref<{message: string} | null>(null);
let controller: AbortController | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function run(q: string): Promise<void> {
    controller?.abort();
    records.value = [];
    hits.value = [];
    done.value = [];
    finished.value = false;
    error.value = null;
    searchedQ.value = q;
    if (q.trim().length < 2) {
        finished.value = true;
        return;
    }
    const local = new AbortController();
    controller = local;
    const pendingRecords: SearchRecordMatch[] = [];
    const pendingHits: SearchHit[] = [];
    const pendingDone: SearchCheckoutDone[] = [];
    // 结果一条一条到，攒一帧再交给视图，免得几百条结果触发几百次重排。
    const flush = () => {
        records.value = [...pendingRecords];
        hits.value = [...pendingHits];
        done.value = [...pendingDone];
    };
    const frame = setInterval(flush, 100);
    try {
        await streamLines(`/api/search?q=${encodeURIComponent(q)}`, (line) => {
            if (line.type === "record") pendingRecords.push(line as SearchRecordMatch);
            else if (line.type === "hit") pendingHits.push(line as SearchHit);
            else if (line.type === "checkout_done") pendingDone.push(line as SearchCheckoutDone);
            else if (line.type === "error") error.value = {message: String(line.message)};
        }, local.signal);
        if (controller === local) finished.value = true;
    } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") return;
        error.value = {message: caught instanceof Error ? caught.message : String(caught)};
    } finally {
        clearInterval(frame);
        if (controller === local) flush();
    }
}

const inputWrap = ref<HTMLElement | null>(null);
const text = ref(typeof route.query.q === "string" ? route.query.q : "");
function commit(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    const q = text.value.trim();
    if (q !== (route.query.q ?? "")) void router.replace({query: {...route.query, q: q === "" ? undefined : q}});
}
watch(text, () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(commit, 300);
});
watch(() => route.query.q, (value) => {
    const q = typeof value === "string" ? value : "";
    // 地址从外面变了（后退、全局搜索里选了别的词）才回填：用户还在打的末尾空格不能被改掉。
    if (q !== text.value.trim()) text.value = q;
    void run(q);
}, {immediate: true});
onMounted(() => {
    if (text.value === "") inputWrap.value?.querySelector("input")?.focus();
});
onBeforeUnmount(() => {
    controller?.abort();
    if (timer) clearTimeout(timer);
});

</script>

<template>
    <PageShell :crumbs="[{label: '首页', href: '/'}, {label: '搜索'}]" title="搜索" @navigate="(href) => void router.push(href)">
        <div class="flex items-center gap-3">
            <div ref="inputWrap" class="w-full max-w-xl">
                <Input v-model="text" icon-class="i-lucide-search" clearable placeholder="搜索 Work、Task、产物与文件" aria-label="搜索词" data-search-page-input="true" @keydown.enter="commit" />
            </div>
            <Spinner v-if="!finished && !error" size="sm" label="搜索中" />
        </div>
        <LoadState v-if="error" :loading="false" :error="error" @retry="run(String(route.query.q ?? ''))" />
        <SearchResults :key="searchedQ" :records="records" :hits="hits" :done="done" :finished="finished" :q="searchedQ" @navigate="(href) => router.push(href)" />
    </PageShell>
</template>
