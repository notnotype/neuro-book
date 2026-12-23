/**
 * `nbook.history` 的项目入口（docs/specs/workspace/history.md）：接管这本书的账本，向 `nbook.files` 的记账槽贡献记账者，
 * 提供远程服务 `nbook.history/project`（列出改动、撤回）。
 *
 * 没接管账本（另一个 NeuroBook 持有锁、格式比本程序新、打不开）时照样激活：记账者什么也不记，远程服务交回“不可用”，文件
 * 写入不受影响（输出 12）。记账者总是贡献，是因为记账槽的贡献在入口上静态声明，激活时必须交出实现。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {LEDGER_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {currentProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {historyProjectContract} from "../shared/contracts";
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
                    remote: [provideRemote(historyProjectContract, () => ({
                        methods: {
                            changes: (_input, call) => call.ok({available: false, groups: []}),
                            latest: (_input, call) => call.ok({available: false, groups: []}),
                            revert: (_input, call) => call.fail("history-unavailable", {detail: opened.detail}),
                        },
                    }))],
                };
            }
            const reverter = new Reverter(opened.history, files);
            // 停止时先等在途的撤回结束（它们还要登记撤回），再关账本、放锁。
            context.scope.register({kind: "history-ledger", label: `${descriptor.id} ledger`, value: opened, release: async (value) => {
                await reverter.drain();
                await value.close();
            }});
            return {
                contributions: {[LEDGER_POINT]: {[descriptor.id]: ledgerFor(opened.history)}},
                remote: [provideRemote(historyProjectContract, () => ({
                    methods: {
                        changes: async ({selector}, call) => call.ok(await reverter.changes(selector)),
                        latest: async ({path}, call) => call.ok(await reverter.latest(path)),
                        revert: async ({entries}, call) => {
                            const reverted = await reverter.revert(entries);
                            return reverted.ok ? call.ok(reverted.value) : call.fail("not-found", {ids: reverted.ids});
                        },
                    },
                }))],
            };
        },
    })],
};
