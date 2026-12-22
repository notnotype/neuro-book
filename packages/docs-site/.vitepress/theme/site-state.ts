/**
 * 外壳各部件共用的界面状态：专注阅读、搜索框、移动端目录抽屉、底部状态提示、昼夜主题。
 * 模块级单例：静态构建时每页的初始值都一样，不存页面相关的数据。
 */
import { computed, reactive } from "vue";
import { useData, useRoute } from "vitepress";
import type { DocsThemeConfig } from "../config";
import type { CatalogPage } from "../lib/catalog-model";

export const siteState = reactive({
  focusMode: false,
  searchOpen: false,
  drawerOpen: false,
  toast: "",
  theme: "light" as "light" | "dark",
  /** 当前文档页的阅读进度（0 到 100） */
  readingPct: 0,
});

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string) {
  siteState.toast = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    siteState.toast = "";
  }, 2400);
}

export async function copyText(text: string, okMessage: string) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMessage);
  } catch {
    showToast("浏览器没有允许写入剪贴板，请手动复制");
  }
}

const THEME_KEY = "nb-docs-theme";

/** 页面脚本先于 Vue 在 head 里按存的偏好设好 data-theme（见 config.ts），这里只同步与切换 */
export function syncThemeFromDocument() {
  siteState.theme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

export function toggleTheme() {
  const next = siteState.theme === "dark" ? "light" : "dark";
  siteState.theme = next;
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // 隐私模式下写不进去：本次会话仍按切换后的主题显示
  }
}

export function useCatalog() {
  const { theme, site } = useData<DocsThemeConfig>();
  const route = useRoute();
  const sections = computed(() => theme.value.catalog);
  /** 不带 base 的站内路径，与卷目的 link 同一种写法（route.path 带着 base，部署到子路径时要先去掉） */
  const currentPath = computed(() => {
    const base = site.value.base;
    const path = route.path.startsWith(base) ? `/${route.path.slice(base.length)}` : route.path;
    return path.replace(/\.html$/, "").replace(/\/$/, "") || "/";
  });
  const currentPage = computed<CatalogPage | undefined>(() =>
    sections.value.flatMap((s) => s.pages).find((p) => p.link === currentPath.value),
  );
  const currentSection = computed(() => currentPath.value.split("/")[1] || "home");
  return { sections, currentPath, currentPage, currentSection, theme };
}
