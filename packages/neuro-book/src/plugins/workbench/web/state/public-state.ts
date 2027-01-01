/**
 * 工作台的公开状态（docs/specs/ui/workbench-layout.md 输出 36）：命令的 `when` 读其中的布尔键，字符串键只供读取。布局 store 还没创建或记录没读完时，依赖它们的布尔键为 false。
 */

import {regionOf} from "@notnotype/nb-workbench-layout";
import {computed} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

import {definePublicState} from "nbook/shared/store/public";
import type {PublicBindings} from "nbook/shared/store/public";

import {workbenchText} from "../../shared/text";
import {regionAnchor} from "./containers";
import type {LayoutDocStore} from "./layout-doc-store";
import {sceneAuxView, scenePieces, sceneSidebarView} from "./scene-store";
import type {SceneStore} from "./scene-store";

export const workbenchState = definePublicState("nbook.workbench", {
    layoutReady: {type: "boolean", unready: false, reason: workbenchText("state.layoutReady.reason")},
    /** 还没有手机呈现：就绪后恒为真。 */
    nonPhone: {type: "boolean", unready: false, reason: workbenchText("state.nonPhone.reason")},
    hasCurrentPanel: {type: "boolean", unready: false, reason: workbenchText("state.hasCurrentPanel.reason")},
    maximized: {type: "boolean", unready: false, reason: workbenchText("state.maximized.reason")},
    panelVisible: {type: "boolean", unready: false, reason: workbenchText("state.panelVisible.reason")},
    /** 底部面板当前激活的容器 id；面板未可见时为空串。 */
    panelActiveContainer: {type: "string", unready: ""},
    sidebarVisible: {type: "boolean", unready: false, reason: workbenchText("state.sidebarVisible.reason")},
    auxiliaryBarVisible: {type: "boolean", unready: false, reason: workbenchText("state.auxiliaryBarVisible.reason")},
    activityBarVisible: {type: "boolean", unready: false, reason: workbenchText("state.activityBarVisible.reason")},
    focusedPart: {type: "string", unready: "editor"},
    /** 当前工作台维度（`"scene"` 或 `"ide"`）。 */
    mode: {type: "string", unready: "scene"},
    /** 当前激活的场景 id。 */
    activeScene: {type: "string", unready: ""},
    /** 场景模式里左岛此刻看的视图（场景声明了 `sidebarTabs` 时）与右栏按需打开着的视图；没有或在 IDE 模式里是空串。 */
    sceneSidebarView: {type: "string", unready: ""},
    sceneAuxView: {type: "string", unready: ""},
    /** 右侧每一块此刻怎么摆，格式见 `sceneFormOf`。 */
    sceneForms: {type: "string", unready: ""},
    /** 正拿着的那一面停在主视图上面时，是哪个视图；没有时是空串。 */
    sceneReturning: {type: "string", unready: ""},
    /** 当前场景能进禅模式；正在禅模式里；禅模式里正文的标记收着。 */
    zenOffered: {type: "boolean", unready: false, reason: workbenchText("state.zenOffered.reason")},
    zen: {type: "boolean", unready: false, reason: workbenchText("state.zen.reason")},
    zenMarksHidden: {type: "boolean", unready: false},
    /** 当前场景以对话为主舞台（Agent 景）；它旁边的对照文档开着没有。 */
    sceneStage: {type: "boolean", unready: false, reason: workbenchText("state.sceneStage.reason")},
    stageEditorOpen: {type: "boolean", unready: false},
});

export function workbenchStateBindings(
    layout: Readonly<ShallowRef<LayoutDocStore | null>>,
    scenes?: SceneStore | null,
): PublicBindings<typeof workbenchState.declarations> {
    const ready = computed(() => layout.value?.state.ready ?? false);
    const current = computed(() => {
        const store = layout.value;
        const id = store?.state.currentPanel ?? null;
        return id === null ? null : (store?.state.doc.panels[id] ?? null);
    });
    /** 当前面板所在的区域；编辑组、浮动窗不在区域里。读原文档：`state.doc` 是深只读代理，`regionOf` 要原对象的类型。 */
    const region = computed(() => {
        const store = layout.value;
        const id = store?.state.currentPanel ?? null;
        return id === null || store === null || store === undefined ? null : regionOf(store.actions.document(), id);
    });
    const panelIsFloating = computed(() => {
        const store = layout.value;
        const id = store?.state.currentPanel ?? null;
        return id !== null && store !== null && store !== undefined && store.state.doc.floats.some((float) => float.panel === id);
    });
    const scene = computed(() => (scenes != null && scenes.state.mode === "scene" ? scenes.state.activeScene : null));
    const stage = computed(() => scene.value?.declaration.primaryRegion === "auxiliarybar");
    return {
        layoutReady: ready,
        nonPhone: computed(() => ready.value),
        hasCurrentPanel: computed(() => ready.value && current.value !== null),
        maximized: computed(() => (layout.value?.state.maximized ?? null) !== null),
        panelVisible: computed(() => layout.value?.actions.partVisible("panel") ?? false),
        panelActiveContainer: computed(() => {
            const store = layout.value;
            if (store === null || !store.actions.partVisible("panel")) return "";
            const effective = store.actions.effectiveDocument();
            const anchor = regionAnchor(effective, "panel");
            return anchor === null ? "" : (effective.panels[anchor]?.activeContainer ?? "");
        }),
        sidebarVisible: computed(() => layout.value?.actions.partVisible("sidebar") ?? false),
        auxiliaryBarVisible: computed(() => layout.value?.actions.partVisible("auxiliarybar") ?? false),
        activityBarVisible: computed(() => layout.value?.actions.partVisible("activitybar") ?? false),
        // 当前面板所在区域的名字（输出 36）；浮动的是 `float`，编辑组是 `editor`。不在区域里又不浮动的工具面板骨架里放不下，留着 `tool` 只是不把它说成编辑组。
        focusedPart: computed(() => (panelIsFloating.value ? "float" : (region.value ?? (current.value?.role === "tool" ? "tool" : "editor")))),
        mode: computed(() => scenes?.state.mode ?? "ide"),
        activeScene: computed(() => scenes?.state.activeSceneId ?? ""),
        sceneSidebarView: computed(() => (scene.value === null ? "" : (sceneSidebarView(scene.value, scenes!.state.ephemeral) ?? ""))),
        sceneAuxView: computed(() => (scene.value === null ? "" : (sceneAuxView(scene.value, scenes!.state.ephemeral) ?? ""))),
        sceneForms: computed(() => (scene.value === null ? [] : scenePieces(scene.value, scenes!.state.ephemeral, layout.value?.state.extent?.width ?? 0)).map(({viewId, form}) => `${viewId}=${form}`).join(" ")),
        sceneReturning: computed(() => (scene.value !== null && scenes!.state.ephemeral.lifted?.returning === true ? scenes!.state.ephemeral.lifted.viewId : "")),
        zenOffered: computed(() => scene.value?.declaration.zen !== undefined),
        zen: computed(() => scenes?.state.zen != null),
        zenMarksHidden: computed(() => scenes?.state.zen?.marksHidden === true),
        sceneStage: stage,
        stageEditorOpen: computed(() => stage.value && scenes!.state.ephemeral.stageEditorOpen),
    };
}
