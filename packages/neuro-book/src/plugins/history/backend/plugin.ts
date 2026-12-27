/**
 * `nbook.history` 的项目入口（docs/specs/workspace/history.md）：接管这本书的账本，向 `nbook.files` 的记账槽贡献记账者，
 * 提供远程服务 `nbook.history/project`（列出改动、撤回）。
 *
 * 没接管账本（另一个 NeuroBook 持有锁、格式比本程序新、打不开）时照样激活：记账者什么也不记，远程服务交回“不可用”，文件
 * 写入不受影响（输出 12）。记账者总是贡献，是因为记账槽的贡献在入口上静态声明，激活时必须交出实现。
 */

import {operationPath} from "@notnotype/nb-history";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {LEDGER_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {dialectTable, MARKDOWN_DIALECTS_POINT} from "nbook/plugins/markdown/shared/contracts";
import type {DialectDeclaration} from "nbook/plugins/markdown/shared/contracts";
import {currentProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {historyInspectionKey, historyProjectContract} from "../shared/contracts";
import {ledgerFor, openLedger} from "./ledger";
import {Reverter} from "./revert";

export const historyProjectPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "project",
        location: "project",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: currentProjectKey}, {key: workspaceFilesKey}],
        contributions: [{capability: LEDGER_POINT, id: descriptor.id, declaration: {}}],
        provides: [historyInspectionKey],
        remoteProvides: [historyProjectContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const project = context.services.require(currentProjectKey);
            const files = context.services.require(workspaceFilesKey);
            const opened = await openLedger(project.root);
            if (!opened.ok) {
                diagnostics.record({level: "warn", event: `history.ledger.${opened.reason}`, message: "这本书的改动不记账，AI 的改动不能撤回", data: {detail: opened.detail}, source: {plugin: descriptor.id}});
                return {
                    contributions: {[LEDGER_POINT]: {[descriptor.id]: {record: async () => undefined}}},
                    services: [provideService(historyInspectionKey, {available: () => false, recordedPathsInGroup: async () => new Set()})],
                    remote: [provideRemote(historyProjectContract, () => ({
                        methods: {
                            status: (_input, call) => call.ok({available: false, reason: opened.reason}),
                            changes: (_input, call) => call.ok({available: false, groups: []}),
                            latest: (_input, call) => call.ok({available: false, groups: []}),
                            versions: (_input, call) => call.ok({available: false, versions: []}),
                            version: (_input, call) => call.fail("history-unavailable", {detail: opened.detail}),
                            restore: (_input, call) => call.fail("history-unavailable", {detail: opened.detail}),
                            revert: (_input, call) => call.fail("history-unavailable", {detail: opened.detail}),
                        },
                    }))],
                };
            }
            // 字数的口径同状态栏与书架：插件声明的方言标签也算进去。
            const dialects = dialectTable(context.declarations.list<DialectDeclaration>(MARKDOWN_DIALECTS_POINT));
            const reverter = new Reverter(opened.history, files);
            // 停止时先等在途的撤回结束（它们还要登记撤回），再关账本、放锁。
            context.scope.register({kind: "history-ledger", label: `${descriptor.id} ledger`, value: opened, release: async (value) => {
                await reverter.drain();
                await value.close();
            }});
            return {
                contributions: {[LEDGER_POINT]: {[descriptor.id]: ledgerFor(opened.history)}},
                services: [provideService(historyInspectionKey, {
                    available: () => true,
                    recordedPathsInGroup: async (groupId) => {
                        const entries = await opened.history.changes({groupIds: [groupId]});
                        return new Set(entries.map((entry) => operationPath(entry.operation)));
                    },
                })],
                remote: [provideRemote(historyProjectContract, () => ({
                    methods: {
                        status: (_input, call) => call.ok({available: true}),
                        changes: async ({selector}, call) => call.ok(await reverter.changes(selector)),
                        latest: async ({path}, call) => call.ok(await reverter.latest(path)),
                        versions: async ({path}, call) => call.ok(await reverter.versions(path, dialects)),
                        version: async ({path, ref}, call) => {
                            const found = ref === null ? await reverter.current(path) : await reverter.version(path, ref);
                            if (found.ok) return call.ok({text: found.text});
                            return found.code === "not-found" ? call.fail("not-found", {}) : call.fail("content-missing", {});
                        },
                        restore: async ({path, ref}, call) => {
                            const restored = await reverter.restore(path, ref);
                            if (restored.ok) return call.ok({status: restored.status});
                            switch (restored.code) {
                                case "failed": return call.fail("failed", {code: restored.reason});
                                case "conflict": return call.fail("conflict", {});
                                case "content-missing": return call.fail("content-missing", {});
                                case "not-found": return call.fail("not-found", {});
                            }
                        },
                        revert: async (input, call) => {
                            const reverted = await reverter.revert(input);
                            if (reverted.ok) return call.ok(reverted.value);
                            return reverted.code === "bad-selector"
                                ? call.fail("bad-selector", {detail: reverted.detail})
                                : call.fail("not-found", {ids: reverted.ids});
                        },
                    },
                }))],
            };
        },
    })],
};
