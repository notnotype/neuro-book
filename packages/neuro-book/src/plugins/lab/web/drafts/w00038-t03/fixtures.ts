/**
 * w00038 t03 切片 7 + t04 切片 5 插件页原型（第 1 轮 + 第 2 轮两栏）Lab 场景登记。
 */
import {defineLabFixture, type LabFixture} from "../../scene-kit";
import type PluginsDraftSettingsView from "./PluginsDraftSettingsView.vue";
import type PluginsTwoPaneSettingsView from "./PluginsTwoPaneSettingsView.vue";

type Props = InstanceType<typeof PluginsDraftSettingsView>["$props"];
const scene = (id: string, label: string, props: Props) => ({id, label, input: {props}});

type TwoPaneProps = InstanceType<typeof PluginsTwoPaneSettingsView>["$props"];
const r2Scene = (id: string, label: string, props: TwoPaneProps) => ({id, label, input: {props}});

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof PluginsDraftSettingsView>({
        component: "PluginsDraftSettingsView",
        scenes: [
            scene("r1-installed", "r1 已安装（可更新 / 固定 / 不兼容 / 限流 / 封禁）", {
                initialTab: "installed",
                preset: "default",
            }),
            scene("r1-market", "r1 市场页签（市场源与搜索浏览）", {
                initialTab: "market",
                preset: "default",
            }),
            scene("r1-confirm-github", "r1 确认框：GitHub 来源（acme/nbook-tts）", {
                initialTab: "installed",
                initialConfirm: "github",
            }),
            scene("r1-confirm-warnings", "r1 确认框：升级带三种警告", {
                initialTab: "installed",
                initialConfirm: "warnings",
            }),
            scene("r1-narrow", "r1 窄宽度（390px 容器）", {
                initialTab: "installed",
                preset: "default",
                narrowFrame: true,
            }),
            scene("r1-installed-clean", "r1 已安装：无待处理项（汇总行高度对照）", {
                initialTab: "installed",
                preset: "clean",
            }),
            scene("r1-market-empty", "r1 市场页签：搜索无结果空态", {
                initialTab: "market",
                initialSearchQuery: "不存在的插件词",
            }),
            scene("r1-add-market-error", "r1 添加市场对话框：索引获取失败态", {
                initialTab: "market",
                initialAddMarketError: true,
            }),
        ],
        load: async () => (await import("./PluginsDraftSettingsViewFixture.vue")).default as never,
    }),
    defineLabFixture<typeof PluginsTwoPaneSettingsView>({
        component: "PluginsTwoPaneSettingsView",
        scenes: [
            r2Scene("r2-plugin", "r2 第三方插件（可更新、需确认）", {
                initialSelection: "inkworks.scene-cards",
                preset: "default",
            }),
            r2Scene("r2-banned", "r2 被封禁插件", {
                initialSelection: "shadow.auto-sync",
                preset: "default",
            }),
            r2Scene("r2-builtin", "r2 内置插件", {
                initialSelection: "nbook.editor",
                preset: "default",
            }),
            r2Scene("r2-market", "r2 市场（市场源与浏览）", {
                initialSelection: "market",
                preset: "default",
            }),
            r2Scene("r2-install", "r2 安装入口打开", {
                initialSelection: "inkworks.scene-cards",
                preset: "default",
                initialInstallOpen: true,
            }),
            r2Scene("r2-narrow", "r2 窄宽度（左栏收成下拉）", {
                initialSelection: "inkworks.scene-cards",
                preset: "default",
            }),
            r2Scene("r2-clean", "r2 无待处理插件", {
                initialSelection: "amber.word-cadence",
                preset: "clean",
            }),
        ],
        load: async () => (await import("./PluginsTwoPaneSettingsViewFixture.vue")).default as never,
    }),
];
