/**
 * w00062 t05 小说站作者工作台“写作”视图原型（第 1 轮 / 第 2 轮）的 Component Lab 场景登记。
 * 桌面建议 vp=1440x900，手机建议 vp=390x844 与 360x740。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsStudioEditor from "./NovelsStudioEditor.vue";

type StudioEditorProps = InstanceType<typeof NovelsStudioEditor>["$props"];
const scene = (id: string, label: string, props: StudioEditorProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof NovelsStudioEditor>({
        component: "NovelsStudioEditor",
        scenes: [
            scene("r1-toolbar-a", "r1 候选 A · 固定工具条", {
                initialToolbarMode: "fixed",
            }),
            scene("r1-selection-b", "r1 候选 B · 选区浮动菜单", {
                initialToolbarMode: "floating",
                initialDemoState: "selection",
            }),
            scene("r1-slash-b", "r1 候选 B · 斜杠块插入菜单", {
                initialToolbarMode: "floating",
                initialDemoState: "slash",
            }),
            scene("r1-comment", "r1 批注 · 私有批注读写卡片", {
                initialToolbarMode: "fixed",
                initialDemoState: "comment",
            }),
            scene("r1-dialect-edit", "r1 方言 · 提示块编辑微条", {
                initialToolbarMode: "fixed",
                initialDemoState: "callout",
            }),
            scene("r1-save-states", "r1 保存 · 未保存与多态切换", {
                initialToolbarMode: "fixed",
                initialSaveState: "dirty",
            }),
            scene("r1-conflict", "r1 保存 · 远端草稿冲突", {
                initialToolbarMode: "fixed",
                initialSaveState: "conflict",
            }),
            scene("r1-near-limit", "r1 字数 · 超过 80% 上限提示", {
                initialToolbarMode: "fixed",
                initialContentPreset: "near-limit",
            }),
            scene("r1-mobile-a", "r1 手机 · 候选 A 底部横滑条", {
                initialToolbarMode: "fixed",
            }),
            scene("r1-mobile-b", "r1 手机 · 候选 B 浮动与快捷插入", {
                initialToolbarMode: "floating",
                initialDemoState: "selection",
            }),
            scene("r1-focus", "r1 专注态 · 折叠目录树 760 纸面", {
                initialToolbarMode: "floating",
                initialFocusMode: true,
            }),
            scene("r1-empty", "r1 边界 · 空章占位", {
                initialToolbarMode: "fixed",
                initialContentPreset: "empty",
            }),
            scene("r1-readonly", "r1 边界 · 只读禁用态", {
                initialToolbarMode: "fixed",
                initialReadonly: true,
            }),
            scene("r1-loading", "r1 边界 · 加载骨架", {
                initialToolbarMode: "fixed",
                initialLoading: true,
            }),
            // ---- 第 2 轮：案头纸笺外壳 + 移动端全路径适配 ----
            scene("r2-desktop", "r2 桌面 · 案头纸笺外壳", {
                shell: "r2",
                initialToolbarMode: "fixed",
            }),
            scene("r2-desktop-focus", "r2 桌面 · 专注态折叠目录树", {
                shell: "r2",
                initialToolbarMode: "fixed",
                initialFocusMode: true,
            }),
            scene("r2-desktop-tree-many", "r2 桌面 · 三卷 24 章目录树", {
                shell: "r2",
                catalogPreset: "many",
                initialToolbarMode: "fixed",
            }),
            scene("r2-mobile", "r2 手机 · 单行主头与底条", {
                shell: "r2",
                catalogPreset: "many",
                initialToolbarMode: "fixed",
            }),
            scene("r2-mobile-drawer", "r2 手机 · 左目录抽屉展开", {
                shell: "r2",
                catalogPreset: "many",
                initialToolbarMode: "fixed",
                initialMobileTreeOpen: true,
            }),
            scene("r2-mobile-keyboard", "r2 手机 · 软键盘上抬底条", {
                shell: "r2",
                initialToolbarMode: "fixed",
                simulatedKeyboardInsetPx: 296,
            }),
            scene("r2-mobile-conflict", "r2 手机 · 远端草稿冲突", {
                shell: "r2",
                initialToolbarMode: "fixed",
                initialSaveState: "conflict",
            }),
            scene("r2-mobile-popovers", "r2 手机 · 批注/链接/斜杠浮层演示", {
                shell: "r2",
                initialToolbarMode: "fixed",
                initialDemoState: "comment",
            }),
        ],
        // 按 Lab 运行时场景注册表约定按需加载 fixture 组件。
        load: async () => (await import("./NovelsStudioEditorFixture.vue")).default as never,
    }),
];
