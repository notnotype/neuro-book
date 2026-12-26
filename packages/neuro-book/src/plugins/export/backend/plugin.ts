/**
 * `nbook.export` 服务端入口（docs/specs/export/export.md）：
 * - 定义并接收开放格式贡献点 `export.formats`，拥有按需激活事件前缀 `onExportFormats`；
 * - 通过同一个 `export.formats` 通道自举注册三种内置格式：EPUB 3（`nbook.export.epub`）、Markdown（`nbook.export.markdown`）与 TXT（`nbook.export.txt`）；
 * - 提供远程服务 `nbook.export/export`（`prepare`）与二进制下载流路由 `/api/nbook.export/download`。
 */

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {clockKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {
    EXPORT_FORMATS_POINT,
    EXPORT_FORMATS_PREFIX,
    exportRemoteContract,
    formatsPoint,
    ON_EXPORT_FORMATS,
} from "../shared/contracts";
import type {ExportFormatDeclaration} from "../shared/contracts";
import {EPUB_FORMAT_ID, epubFormatDeclaration, epubFormatImplementation} from "./formats/epub";
import {MARKDOWN_FORMAT_ID, markdownFormatDeclaration, markdownFormatImplementation} from "./formats/markdown";
import {TXT_FORMAT_ID, txtFormatDeclaration, txtFormatImplementation} from "./formats/txt";
import {prepareBookOutline} from "./manuscript";
import {ExportFormatRegistry} from "./registry";
import type {DeclaredExportFormat} from "./registry";
import {createExportRoutes} from "./routes";

export const exportBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [formatsPoint],
    activationEventPrefixes: [EXPORT_FORMATS_PREFIX],
    entries: [
        defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: projectsKey}, {key: clockKey}],
            remoteProvides: [exportRemoteContract],
            receives: [EXPORT_FORMATS_POINT],
            contributions: [
                {capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}},
                {capability: EXPORT_FORMATS_POINT, id: EPUB_FORMAT_ID, declaration: epubFormatDeclaration},
                {capability: EXPORT_FORMATS_POINT, id: MARKDOWN_FORMAT_ID, declaration: markdownFormatDeclaration},
                {capability: EXPORT_FORMATS_POINT, id: TXT_FORMAT_ID, declaration: txtFormatDeclaration},
            ],
            activate: (context) => {
                const diagnostics = context.services.require(diagnosticsKey);
                const projects = context.services.require(projectsKey);
                const clock = context.services.require(clockKey);
                const registry = new ExportFormatRegistry();

                const record = (input: Omit<Parameters<typeof diagnostics.record>[0], "source">): void => {
                    void diagnostics.record({...input, source: {plugin: descriptor.id}});
                };

                const activateFormats = () => context.activation.trigger(ON_EXPORT_FORMATS, {signal: context.signal});
                const declaredFormats = (): DeclaredExportFormat[] =>
                    context.declarations
                        .list<ExportFormatDeclaration>(EXPORT_FORMATS_POINT)
                        .map(({id, declaration}) => ({id, declaration}));

                const remote = provideRemote(exportRemoteContract, () => ({
                    methods: {
                        prepare: async ({projectId, locale}) => {
                            await activateFormats();
                            const outline = await prepareBookOutline({projects}, projectId, locale ?? "zh-CN");
                            if (!outline.ok) {
                                return {ok: false, code: outline.code, detail: {detail: outline.detail}};
                            }
                            return {
                                ok: true,
                                value: {
                                    book: outline.book,
                                    volumes: [...outline.volumes],
                                    formats: registry.available(declaredFormats()),
                                },
                            };
                        },
                    },
                }));

                const routes = createExportRoutes({
                    projects,
                    registry,
                    declaredFormats,
                    activateFormats,
                    nowIso: () => new Date(clock.now()).toISOString(),
                    pluginSignal: context.signal,
                    record,
                });

                return {
                    remote: [remote],
                    receivers: {[EXPORT_FORMATS_POINT]: registry.receiver},
                    contributions: {
                        [HTTP_ROUTES_POINT]: {[descriptor.id]: routes},
                        [EXPORT_FORMATS_POINT]: {
                            [EPUB_FORMAT_ID]: epubFormatImplementation,
                            [MARKDOWN_FORMAT_ID]: markdownFormatImplementation,
                            [TXT_FORMAT_ID]: txtFormatImplementation,
                        },
                    },
                };
            },
        }),
    ],
};
