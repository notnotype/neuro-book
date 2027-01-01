/** `nbook.book-opening` 的服务端入口：把共创合同接到模型服务上。模型服务是可选依赖，没有它时一切照“没配模型”回答。 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {modelsKey} from "nbook/plugins/models/shared/contracts";

import {descriptor} from "../plugin";
import {bookOpeningRemoteContract} from "../shared/contracts";
import {cocreateMethods} from "./cocreate";

export const bookOpeningBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [{key: diagnosticsKey}, {key: modelsKey, required: false}],
        remoteProvides: [bookOpeningRemoteContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const models = await context.services.resolve(modelsKey, {signal: context.signal});
            const methods = cocreateMethods(
                models.status === "resolved" ? models.instance.port() : null,
                (kind, detail) => void diagnostics.record({level: "warn", event: "book-opening.model-failed", message: "The model did not give a usable answer", data: {kind, ...detail}, source: {plugin: descriptor.id}}),
            );
            return {remote: [provideRemote(bookOpeningRemoteContract, () => ({methods, events: {}}))]};
        },
    })],
};
