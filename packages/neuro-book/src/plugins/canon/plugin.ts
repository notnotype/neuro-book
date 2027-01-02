import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {evalObject} from "nbook/plugins/agent/shared/contracts";
import {WORKBENCH_VIEW_CONTAINERS_POINT} from "nbook/plugins/workbench/shared/contracts";

import {BUILTIN_COMPONENTS, BUILTIN_ENTRY_KINDS, CANON_COMPONENTS_POINT} from "./shared/components";
import {STORY_VIEW_CONTAINER} from "./shared/contracts";
import {CANON_ENTRY_KINDS_POINT} from "./shared/entry-kinds";
import {BUILTIN_TAG_DECLARATIONS, BUILTIN_VIEW_TAGS, CANON_TAGS_POINT} from "./shared/tags";
import {canonSettings} from "./shared/settings";
import {nameMarks, nameSettings} from "./shared/name-marks";
import {CANON_OBJECT_DOCS} from "./shared/agent-object-docs";
import {canonText} from "./shared/text";

/**
 * 世界引擎（docs/specs/canon/）：项目入口拥有这部作品的世界，经远程服务给浏览器与服务端用；浏览器入口按调用方
 * 转发；服务端入口给 Agent 贡献读写设定的工具（canon/agent-tools.md）。内置的 Component 类型与条目种类是顶层声明，和第三方的走同一个贡献点（components.md 输入与前置条件、author-ui.md 输入一节）。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.canon",
    version: PRODUCT_VERSION,
    locations: ["project", "server", "browser"],
    contributions: [
        // 侧栏容器“故事”：排在“项目”（0）与“章节”（20）之间。
        {capability: WORKBENCH_VIEW_CONTAINERS_POINT, id: STORY_VIEW_CONTAINER, declaration: {title: canonText("viewContainers.story.title"), icon: "i-lucide-book-open", location: "sidebar", order: 10}},
        ...BUILTIN_COMPONENTS.map(({id, ...declaration}) => ({capability: CANON_COMPONENTS_POINT, id, declaration})),
        ...BUILTIN_ENTRY_KINDS.map(({id, declaration}) => ({capability: CANON_ENTRY_KINDS_POINT, id, declaration})),
        ...[...BUILTIN_TAG_DECLARATIONS, ...BUILTIN_VIEW_TAGS].map(({id, declaration}) => ({capability: CANON_TAGS_POINT, id, declaration})),
        ...canonSettings.contributions,
        // 正文里的设定名词（docs/specs/workbench/prose-marks.md）：设置窗口“正文标记”里的几行。
        nameMarks.settingContribution,
        ...nameSettings.contributions,
        // eval 的全局对象（canon/agent-tools.md 的“eval 里的 canon 对象”）：只有声明，方法是服务端入口贡献的带 `global` 的工具。
        evalObject("nbook.canon.canon", {
            name: "canon",
            summary: "读写这部作品的设定与故事编排：设定条目（query/get/schema/history/edit/revert）、章序与卷分组（chapters）、剧情变更、因果与插件记录（changes/writeChanges/records）、轻决策（decisions/writeDecisions），以及剧情插件追加的伏笔/秘密/目标高阶方法",
            description: {"zh-CN": "在代码里批量读写设定、剧情编排、因果连线与决策。", "en-US": "Read and edit settings, plot orchestration, causality, and decisions in batches from code."},
            docs: CANON_OBJECT_DOCS,
            extensible: true,
        }),
    ],
};
