/**
 * `nbook.history` 的浏览器入口（docs/specs/workspace/history.md 输出 14、15）：提供撤回服务 `historyRevertKey`，先结算
 * 编辑器里开着的文档再请项目实例撤回。本片没有界面；收件箱与新手教学的撤回按钮用这个服务。
 *
 * 编辑器是可选依赖：没有编辑器的窗口（测试场地、只装了部分插件）里没有要结算的文档，直接撤回。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {documentCoordinatorKey} from "nbook/plugins/editor/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";

import {descriptor} from "../plugin";
import {historyProjectContract, historyRevertKey} from "../shared/contracts";
import {createHistoryRevert} from "./revert";

export const historyBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: documentCoordinatorKey, required: false}, {key: inlineAiKey, required: false}],
        provides: [historyRevertKey],
        remoteDelegates: [historyProjectContract],
        activate: async (context) => {
            const documents = await context.services.resolve(documentCoordinatorKey);
            const revert = createHistoryRevert({
                client: context.remote.use(historyProjectContract),
                documents: documents.status === "resolved" ? documents.instance : null,
            });
            // 稿纸的撤回标记经它用到撤回：编辑器依赖 markdown、这里依赖编辑器，markdown 直接依赖这里会成环。
            const inlineAi = await context.services.resolve(inlineAiKey);
            if (inlineAi.status === "resolved" && !context.signal.aborted) context.signal.addEventListener("abort", inlineAi.instance.registerHistory(revert), {once: true});
            return {services: [provideService(historyRevertKey, revert)]};
        },
    })],
};
