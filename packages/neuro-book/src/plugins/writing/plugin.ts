import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

/**
 * 敏捷章节写作管线（docs/specs/writing/pipeline.md）：基于 `nbook.workflow` 提供 Level 0 单写手流式直出与 Level 1 有界双尺审修闭环。
 * 服务端入口拥有领域合同、确定性硬门、邻段聚类逆序 Span 补丁、窄投影私密零出站与单一写者定稿协调；
 * 浏览器入口把“这一章的稿”交给稿纸与细纲页，并给出运行视图里的原文对照与采用动作。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.writing",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
};
