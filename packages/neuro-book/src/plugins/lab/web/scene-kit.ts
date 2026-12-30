/**
 * 插件场景用 Lab 的唯一入口（docs/specs/ui/component-lab.md 的“输入边界”）。各插件的场景放在 `plugins/<插件>/web/lab/`，
 * 由总登记表（`./fixtures/index.ts`）收集；它们用到 Lab 的东西只从这里取，架构测试（`src/architecture.test.ts`）拦下
 * 插件场景对 Lab 其它模块的引用，Lab 内部怎么拆就不牵连插件。只导出插件场景与草稿真用到的，加上场景说明
 * （`./fixtures/README.md`）教的写法；要别的再加。
 */
export {
    defineDraftFixture,
    defineLabFixture,
    type DefineDraftFixtureOptions,
    type DraftSceneSpec,
    type LabDraftDisplayMode,
    type LabFixture,
} from "./fixtures/define";
export {createSubjectFixture, defineSubjectFixture} from "./fixtures/subject-fixture";
export {useLabSubject, type LabFixtureProps, type LabHostDriven, type LabSceneInput} from "./lab-subject";
export {LAB_EVENT_SINK, useLabDataSink, useLabEventSink} from "./lab-event-sink";
export {LAB_LOCALE} from "./lab-locale";
export {default as LabFixtureControls} from "./LabFixtureControls.vue";
// Agent 对话场景的样本与宿主：插件里画对话中某一行或某张卡的场景（例如反馈插件的 report_issue 一行）要用同一份样本与渲染器。
export {conversationContext} from "./fixtures/nb-agent-ui/data";
export {labAgentRenderers, labAgentServices, provideLabMarkdown} from "./fixtures/nb-agent-ui/host";
// 工作流的样本图：`nbook.workflow` 的运行视图与对话卡片画的是同一次运行。
export {NOW as WORKFLOW_SAMPLE_NOW, triageDetail, triageGraph} from "./fixtures/nb-workflow-ui/samples";
