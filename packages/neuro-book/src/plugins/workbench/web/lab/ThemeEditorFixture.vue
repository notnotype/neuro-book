<script setup lang="ts">
/**
 * ThemeEditor 的 Lab 场景：模型建在内存里的“我的主题”上（`workbench/web/lab/lab-user-themes.ts`），主题目录是真的 `ThemeCatalog`，
 * 预览覆盖照常写进目录但 Lab 的文档根不读它（Lab 不受主题影响），所以这里看的是编辑器自己：分区、配色行、对比度、取景框。
 * 场景名决定库里有什么与打开哪个分区；场景名带 `-english` 的是英文界面。
 */
import {effectScope, onBeforeUnmount} from "vue";

import {baseColors} from "nbook/ui/theme/product-themes";
import {ThemeCatalog} from "nbook/plugins/workbench/web/themes";
import ThemeEditor from "nbook/plugins/workbench/web/components/theme-editor/ThemeEditor.vue";
import {ThemeEditorModel} from "nbook/plugins/workbench/web/components/theme-editor/theme-editor-model";
import type {EditorSection} from "nbook/plugins/workbench/web/components/theme-editor/theme-editor-model";
import type {UserTheme} from "nbook/plugins/workbench/shared/user-themes";

import type {ThemeTransfer} from "nbook/plugins/workbench/web/components/theme-editor/transfer";

import {type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import {createLabUserThemes} from "./lab-user-themes";

const props = defineProps<LabFixtureProps>();

const base = props.scene.replace(/-english$/u, "");

/** 一套已经做出来的主题：书房风格的亮暗配色，没有场景图。 */
const THEME: UserTheme = {
    id: "user:00000000-0000-4000-8000-000000000001",
    declaration: {
        title: {"zh-CN": "夜读", "en-US": "Night reading"},
        base: "nbook",
        light: {colors: {"--bg-main": "#f3ead8", "--bg-panel": "#fbf2e0", "--bg-sidebar": "#e9e0ce", "--bg-hover": "#e1d8c6", "--text-main": "#2e261c", "--text-secondary": "#595145", "--text-muted": "#60584b", "--accent-main": "#8a5a24", "--accent-bg": "rgba(138, 90, 36, 0.14)", "--accent-text": "#82531c"}, frame: {line: "#8a5a24"}},
        dark: {colors: {"--bg-main": "#241c15", "--bg-panel": "#2d241d", "--bg-sidebar": "#1f1711", "--bg-hover": "#372e27", "--text-main": "#efe4d0", "--text-secondary": "#c2b8a7", "--text-muted": "#a69c8d", "--accent-main": "#e0ac62"}},
    },
};

/** 对比度有不合格项的一套：弱化文字太淡。 */
const FAILING: UserTheme = {...THEME, declaration: {...THEME.declaration, light: {...THEME.declaration.light, colors: {...THEME.declaration.light.colors, "--text-muted": "#dcd2bd"}}}};

const svgUrl = (content: string): string => `data:image/svg+xml,${encodeURIComponent(content)}`;
/** 一张 16:9 的夜景：天、月亮、两层山；取景框要有看得出位置的图才看得清。 */
const landscape = (sky: string, hill: string, light: string): string => svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="${sky}"/><circle cx="1180" cy="230" r="90" fill="${light}"/><path d="M0 640 420 380 760 600 1120 340 1600 620V900H0Z" fill="${hill}" opacity=".55"/><path d="M0 760 360 560 820 780 1240 560 1600 740V900H0Z" fill="${hill}"/></svg>`);
const iconSvg = (path: string): string => svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`);

/** 素材文件名到图：产品里由文件服务按文件名给，Lab 没有那些文件，直接给内嵌的图。 */
const ASSETS: Readonly<Record<string, string>> = {
    [`${"a".repeat(64)}.webp`]: landscape("#33435c", "#16202f", "#f3e3b4"),
    [`${"b".repeat(64)}.webp`]: landscape("#8a5a4a", "#3a2230", "#ffd9a0"),
    [`${"c".repeat(64)}.svg`]: iconSvg("M4 4h11l5 5v11H4zM14 4v6h6"),
    [`${"d".repeat(64)}.svg`]: iconSvg("M3 7V5h6l2 2h8v3M3 7v12h16l3-9H6l-3 9"),
};

/** 带图标覆盖、工作态场景和一个没发布的提供者的一套。 */
const WITH_ASSETS: UserTheme = {
    ...THEME,
    declaration: {
        ...THEME.declaration,
        sceneProvider: "acme.sky.clock",
        light: {...THEME.declaration.light, scene: `${"a".repeat(64)}.webp`, workingScene: `${"b".repeat(64)}.webp`, icons: {files: `${"c".repeat(64)}.svg`, "folder-open": `${"d".repeat(64)}.svg`}},
        dark: {...THEME.declaration.dark, icons: {files: `${"c".repeat(64)}.svg`}},
    },
};

const SECTIONS: Readonly<Record<string, EditorSection>> = {basic: "basic", colors: "colors", fonts: "fonts", chrome: "chrome", scene: "scene", "scene-full": "scene", icons: "icons", "icons-empty": "icons", contrast: "contrast", failing: "contrast"};

const themes = base === "empty" || base === "loading" ? [] : [base === "failing" ? FAILING : base === "scene-full" || base === "icons" ? WITH_ASSETS : THEME];
const catalog = new ThemeCatalog([], () => null, () => undefined);
const store = createLabUserThemes(themes, base !== "loading");

const scope = effectScope();
const model = scope.run(() => new ThemeEditorModel({store, catalog, baseColors, newId: () => crypto.randomUUID(), currentAppearance: () => "light"})) as ThemeEditorModel;
model.section.value = SECTIONS[base] ?? "basic";
if (base === "dark") model.appearance.value = "dark";
onBeforeUnmount(() => scope.stop());

/** 场景里没有真实的请求：导出什么都不做，导入总是说读不了。 */
const transfer: ThemeTransfer = {
    exportTheme: async () => null,
    importArchive: async () => ({ok: false, message: {key: "importFailed", params: {reason: "Lab"}}}),
    uploadScene: async () => ({ok: false, reason: "Lab"}),
    uploadIcon: async () => ({ok: false, reason: "Lab"}),
    assetUrl: (name) => ASSETS[name] ?? null,
    copyAssets: async (entry) => ({ok: true, declaration: entry.declaration}),
    // Lab 里能点“清理素材”看确认行与结果：统计给两个、真删都成功。
    statUnusedAssets: async () => ({ok: true, value: {removable: [{name: `${"a".repeat(64)}.webp`, bytes: 120_000}, {name: `${"b".repeat(64)}.svg`, bytes: 800}]}}),
    removeUnusedAssets: async (_keep, names) => ({ok: true, value: {removed: names, skipped: []}}),
};
</script>

<template>
    <ThemeEditor data-lab-subject class="h-full w-full" :model="model" :themes="catalog.list" :transfer="transfer" />
</template>
