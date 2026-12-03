<script setup lang="ts">
/**
 * NeuroBook 官方静态宣传站根外壳（https://neurobook.net/）：
 * 仅承担轻量原生路径分发（`/`、`/download`、`404`）与夜/昼外观记忆，零重型路由开销。
 */
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";

import DownloadPage from "./DownloadPage.vue";
import HomepageSanctum from "./HomepageSanctum.vue";
import NotFoundView from "./NotFoundView.vue";

type SiteRoute = "home" | "download" | "not-found";

function parseRoute(pathname: string): SiteRoute {
    const clean = pathname.replace(/\/+$/u, "") || "/";
    if (clean === "/" || clean === "/index.html") return "home";
    if (clean === "/download" || clean === "/download/index.html") return "download";
    return "not-found";
}

function readInitialAppearance(): "night" | "day" {
    if (typeof document !== "undefined" && document.documentElement.dataset.siteAppearance === "day") return "day";
    try {
        return window.localStorage.getItem("nb-site-appearance") === "day" ? "day" : "night";
    } catch {
        return "night";
    }
}

const pathname = ref(typeof window === "undefined" ? "/" : window.location.pathname);
const appearance = ref<"night" | "day">(readInitialAppearance());
const route = computed<SiteRoute>(() => parseRoute(pathname.value));
const isNight = computed(() => appearance.value === "night");

function syncMeta(): void {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.siteAppearance = appearance.value;
    document.documentElement.style.backgroundColor = appearance.value === "day" ? "#ece3d2" : "#120c10";
    document.documentElement.style.colorScheme = appearance.value === "day" ? "light" : "dark";
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor !== null) themeColor.content = appearance.value === "day" ? "#ece3d2" : "#120c10";
    try {
        window.localStorage.setItem("nb-site-appearance", appearance.value);
    } catch {
        // 隐私模式忽略本地存储写入
    }
}

function syncTitle(): void {
    if (typeof document === "undefined") return;
    if (route.value === "download") {
        document.title = "下载 NeuroBook — Windows / macOS / 命令行官方发行包";
    } else if (route.value === "not-found") {
        document.title = "页面走失了 — NeuroBook";
    } else {
        document.title = "NeuroBook — 面向长篇小说的本地优先创意写作 IDE";
    }
}

watch(appearance, syncMeta, {immediate: true});
watch(route, syncTitle, {immediate: true});

function navigate(targetPath: string): void {
    if (typeof window === "undefined") return;
    if (window.location.pathname !== targetPath) {
        window.history.pushState(null, "", targetPath);
    }
    pathname.value = targetPath;
    window.scrollTo({top: 0, behavior: "auto"});
}

function onPopState(): void {
    pathname.value = window.location.pathname;
}

onMounted(() => {
    window.addEventListener("popstate", onPopState);
});

onBeforeUnmount(() => {
    window.removeEventListener("popstate", onPopState);
});
</script>

<template>
    <HomepageSanctum
        v-if="route === 'home'"
        start="top"
        :appearance="appearance"
        @update:appearance="appearance = $event"
        @navigate="navigate"
    />
    <DownloadPage
        v-else-if="route === 'download'"
        :night="isNight"
        @toggle-night="appearance = isNight ? 'day' : 'night'"
        @navigate="navigate"
    />
    <NotFoundView v-else :night="isNight" @navigate="navigate" />
</template>
