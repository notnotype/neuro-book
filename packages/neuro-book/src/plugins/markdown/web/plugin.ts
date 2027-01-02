/**
 * `nbook.markdown` 浏览器入口（docs/specs/workspace/markdown-syntaxes.md）：拥有方言的两个贡献点，接收外来方言的实现，提供服务
 * `markdownKey` 交出用 Markdown 的组件。
 *
 * 组件按需加载：nb-markdown 的组件、语法模块、Markdown 解析器与编辑内核只从这些 `.vue` 组件引用，入口本身不引它们，所以
 * 首屏不含它们；后端的类型检查装配浏览器插件时也不展开它们（`src/types/vue-sfc.d.ts`）。方言目录、图片地址服务、诊断出口与
 * 上次用过的颜色（`colors.ts`）经组件的包装交下去：Markdown 控件直接用，nb-markdown 的组件经 `components/MarkdownHosted.vue`
 * 换成 nbook 的宿主。
 */

import {defineAsyncComponent, defineComponent, h, markRaw, provide as provideToChildren, ref, shallowRef} from "vue";
import type {Component, ShallowRef} from "vue";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {StickerResolver} from "@notnotype/nb-markdown";

import {agentSessionsContract} from "nbook/plugins/agent/shared/contracts";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {IMAGE_FOLDER_DEFAULT, imageFolderSetting, imageLocationSetting} from "nbook/plugins/editor/shared/contracts";
import {inlineAiKey} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineAiService} from "nbook/plugins/inline-ai/shared/contracts";
import {filesKey, projectFilesContract} from "nbook/plugins/files/shared/contracts";
import {displayLocale, OPEN_SETTINGS_COMMAND, SETTINGS_PAGES_POINT, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {stickerPickerKey, stickerResolverKey} from "nbook/plugins/stickers/shared/contracts";
import type {StickerPicker} from "nbook/plugins/stickers/shared/contracts";
import {windowProjectKey} from "nbook/shared/projects";
import type {SettingDefinition} from "nbook/shared/settings";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {descriptor} from "../plugin";
import {ANNOTATIONS_SECTION, completeAnnotationDeclaration, MARKDOWN_ANNOTATIONS_POINT, turnOffAnnotation, turnOnAnnotation, validateAnnotation} from "../shared/annotations";
import {markdownKey, MARKDOWN_SYNTAXES_POINT, validateSyntaxContribution} from "../shared/contracts";
import type {MarkdownService} from "../shared/contracts";
import {dialectsPoint} from "../shared/plugin";
import {propertiesPoint} from "../shared/properties";
import {annotationSettings, dialogueKind, PALETTE_SECTION, PALETTE_SECTION_DECLARATION} from "../shared/settings";
import {colorsPort, markdownColorsKey, markdownColorsStore, memoryColors} from "./colors";
import type {MarkdownColors} from "./colors";
import {createMarkdownMedia, markdownMediaKey} from "./media";
import type {MarkdownMedia} from "./media";
import {createPropertyDescriptions, markdownPropertiesDescribeKey} from "./properties-catalog";
import type {DescribeProperty} from "./properties-catalog";
import {markdownPropertiesOpenKey, memoryPropertiesOpen, propertiesOpenPort, propertiesOpenStore} from "./properties-open";
import type {PropertiesOpen} from "./properties-open";
import {AnnotationCatalog, annotationHostKey} from "./parts/annotations/catalog";
import type {AnnotationHost} from "./parts/annotations/catalog";
import {createDialogueProvider} from "./parts/annotations/dialogue";
import {createMarkLookPort} from "./parts/annotations/look-port";
import {installMarkStyle} from "./parts/annotations/mark-style";
import {createAssetUrls, markdownAssetsKey} from "./parts/asset-urls";
import type {AssetUrls} from "./parts/asset-urls";
import {forwardExpose, PROMPT_EDITOR_METHODS} from "./parts/forward-expose";
import {markdownInlineAiKey} from "./parts/inline-ai";
import {markdownReferencesKey} from "./parts/references";
import type {MarkdownReferencesHost, MarkdownSkillCandidate} from "./parts/references";
import {markdownReportKey} from "./parts/report";
import type {MarkdownReport} from "./parts/report";
import {markdownStickerPickerKey, markdownStickersKey} from "./parts/stickers";
import {SyntaxCatalog, syntaxCatalogKey} from "./syntax-catalog";

interface Host {
    readonly catalog: SyntaxCatalog;
    readonly assets: AssetUrls;
    readonly report: MarkdownReport;
    readonly colors: MarkdownColors;
    readonly propertiesOpen: PropertiesOpen;
    readonly media: MarkdownMedia;
    readonly describeProperty: DescribeProperty;
    /** 表情目录（`nbook.stickers` 没装时为 null，表情写法显示原文）。 */
    readonly stickers: StickerResolver | null;
    /** 表情选择器（`nbook.stickers` 没装时为 null：没有表情按钮与补全，提示词里的写法是文字）。 */
    readonly picker: StickerPicker | null;
    /** 正文里的 AI（`nbook.inline-ai` 没装时为 null：没有任何 AI 入口）。 */
    readonly inlineAi: InlineAiService | null;
    /** 行内轻舱的 `@` 引用检索与 `$` 技能读取端口。 */
    readonly references: MarkdownReferencesHost;
    /** 正文标记：交来的种类与设置（没有设置服务时按缺省，改不了）。 */
    readonly annotations: AnnotationHost;
}

/**
 * 包一层：给组件交方言目录、图片地址服务、诊断出口与上次用过的颜色；属性、事件与插槽原样转给它。组件的代码加载失败（部署换了
 * 版本、网络断了）时记诊断，有 `fallback` 的按它显示（展示器按纯文字显示原文）。
 */
function withHost(host: Host, name: string, load: () => Promise<Component>, fallback?: (attrs: Record<string, unknown>) => ReturnType<typeof h>, props: Record<string, unknown> = {}, deferred: readonly string[] = []): Component {
    const failed = ref(false);
    const inner = defineAsyncComponent(() => load().catch((error: unknown) => {
        host.report("markdown.component.load-failed", `${name} 的代码加载失败`, error);
        failed.value = true;
        throw error;
    }));
    return defineComponent({
        name,
        inheritAttrs: false,
        setup: (_props, {attrs, slots, expose}) => {
            provideToChildren(syntaxCatalogKey, host.catalog);
            provideToChildren(markdownAssetsKey, host.assets);
            provideToChildren(markdownReportKey, host.report);
            provideToChildren(markdownColorsKey, host.colors);
            provideToChildren(markdownPropertiesOpenKey, host.propertiesOpen);
            provideToChildren(markdownMediaKey, host.media);
            provideToChildren(markdownPropertiesDescribeKey, host.describeProperty);
            provideToChildren(annotationHostKey, host.annotations);
            if (host.stickers !== null) provideToChildren(markdownStickersKey, host.stickers);
            if (host.picker !== null) provideToChildren(markdownStickerPickerKey, host.picker);
            if (host.inlineAi !== null) provideToChildren(markdownInlineAiKey, host.inlineAi);
            provideToChildren(markdownReferencesKey, host.references);
            const exposed = forwardExpose(expose, deferred);
            return () => (failed.value && fallback !== undefined ? fallback(attrs) : h(inner, {...attrs, ...props, ref: exposed}, slots));
        },
    });
}

export const markdownBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [dialectsPoint, propertiesPoint, {id: MARKDOWN_SYNTAXES_POINT, implementation: "required", validate: validateSyntaxContribution}, {id: MARKDOWN_ANNOTATIONS_POINT, implementation: "required", complete: completeAnnotationDeclaration, validate: validateAnnotation, idPrefix: "plugin"}],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: filesKey}, {key: storageKey, required: false}, {key: windowProjectKey, required: false}, {key: settingsKey, required: false}, {key: windowTextKey, required: false}, {key: stickerResolverKey, required: false}, {key: stickerPickerKey, required: false}, {key: inlineAiKey, required: false}, {key: commandServiceKey, required: false}],
        provides: [markdownKey],
        receives: [MARKDOWN_SYNTAXES_POINT, MARKDOWN_ANNOTATIONS_POINT],
        contributions: [dialogueKind.contribution, {capability: SETTINGS_PAGES_POINT, id: PALETTE_SECTION, declaration: PALETTE_SECTION_DECLARATION}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const catalog = new SyntaxCatalog(context.declarations, (id, code, message, error) => {
                diagnostics.record({level: "warn", event: "markdown.dialect.inactive", message, ...(error === undefined ? {} : {error}), data: {dialect: id, code}, source: {plugin: descriptor.id}});
            });
            const assets = createAssetUrls(context.services.require(filesKey));
            // 在等存储服务之前登记：等的时候入口就可能被停止，之后登记的监听等不到这次 abort。
            context.signal.addEventListener("abort", () => assets.dispose(), {once: true});
            const report: MarkdownReport = (event, message, error) => diagnostics.record({level: "warn", event, message, error, source: {plugin: descriptor.id}});
            const storage = await context.services.resolve(storageKey);
            const colors = storage.status === "resolved" ? colorsPort(markdownColorsStore.create(context, {storage: storage.instance, diagnostics})) : memoryColors();
            // 属性面板的展开状态按作品记（项目分区）：没有绑定作品、或没有存储服务时只在这次运行里记着。
            const project = await context.services.resolve(windowProjectKey);
            const bound = project.status === "resolved" && project.instance.project !== null;
            const propertiesOpen = bound && storage.status === "resolved" ? propertiesOpenPort(propertiesOpenStore.create(context, {storage: storage.instance, diagnostics})) : memoryPropertiesOpen();
            // 插图的存放与列出（`media.ts`）：设置服务没有装时用缺省的存放位置；没有绑定作品时能力在，但上传不可用、列表为空。
            const settings = await context.services.resolve(settingsKey);
            const projectFiles = bound ? context.remote.use(projectFilesContract) : null;
            const files = context.services.require(filesKey);
            const media = createMarkdownMedia({
                files,
                find: projectFiles === null ? null : async (input, options) => {
                    const found = await projectFiles.find({query: input.query, limit: input.limit, extensions: [...input.extensions]}, options);
                    // 远程失败的 `detail` 是任意结构：不是字符串时没有原文可记。
                    return found.ok ? {ok: true, value: found.value} : {ok: false, code: found.code, detail: typeof found.detail === "string" ? found.detail : ""};
                },
                report: (message) => diagnostics.record({level: "warn", event: "markdown.media.list-failed", message, source: {plugin: descriptor.id}}),
                bound,
                settings: settings.status === "resolved"
                    ? {location: () => settings.instance.get(imageLocationSetting), folder: () => settings.instance.get(imageFolderSetting)}
                    : {location: () => "folder", folder: () => IMAGE_FOLDER_DEFAULT},
            });
            const agentRemote = context.remote.use(agentSessionsContract);
            let skillsCache: readonly MarkdownSkillCandidate[] | null = null;
            const references: MarkdownReferencesHost = {
                bound,
                find: async (query, limit = 20) => {
                    if (projectFiles === null) return [];
                    const found = await projectFiles.find({query, limit});
                    return found.ok ? found.value.items : [];
                },
                read: async (address) => {
                    const readResult = await files.read(address);
                    return readResult.ok ? readResult.value.text : null;
                },
                skills: async () => {
                    if (skillsCache !== null && skillsCache.length > 0) return skillsCache;
                    try {
                        const listed = await agentRemote.skills({});
                        if (!listed.ok) return [];
                        const next: MarkdownSkillCandidate[] = [];
                        for (const entry of listed.value) {
                            if (entry.status === "invalid") continue;
                            next.push({
                                id: entry.id,
                                name: entry.name,
                                description: entry.description,
                                address: entry.source === "user" ? `user://skills/${entry.name}/SKILL.md` : entry.location,
                            });
                        }
                        if (next.length > 0) skillsCache = next;
                        return next;
                    } catch {
                        return [];
                    }
                },
            };
            // 属性的图标、显示名与类型（`properties-catalog.ts`）：声明现查，显示名经窗口的翻译端口解析。
            const text = await windowTextPort(context.services, () => (settings.status === "resolved" ? displayLocale(settings.instance) : "zh-CN"));
            const describeProperty = createPropertyDescriptions({
                declarations: context.declarations,
                text: (display) => text.t(display),
                conflict: (name, kept, ignored) => diagnostics.record({level: "warn", event: "markdown.properties.conflict", message: `属性 ${name} 的声明 ${ignored} 与 ${kept} 同名，${kept} 生效、${ignored} 被忽略`, data: {name, kept, ignored}, source: {plugin: descriptor.id}}),
            });
            const stickers = await context.services.resolve(stickerResolverKey);
            const picker = await context.services.resolve(stickerPickerKey);
            const inlineAi = await context.services.resolve(inlineAiKey);
            const commands = await context.services.resolve(commandServiceKey);
            const execute = (command: string, args: Record<string, unknown> = {}): void => {
                if (commands.status === "resolved") void commands.instance.execute(command, args);
            };
            const annotationCatalog = new AnnotationCatalog(context.declarations, (kind, code, message, error) => {
                diagnostics.record({level: "warn", event: "markdown.annotations.failed", message, ...(error === undefined ? {} : {error}), data: {kind, code}, source: {plugin: descriptor.id}});
            });
            const read = <T,>(setting: SettingDefinition<T>): T => (settings.status === "resolved" ? settings.instance.get(setting) : setting.declaration.default) as T;
            const look = createMarkLookPort(settings.status === "resolved" ? settings.instance : null);
            context.signal.addEventListener("abort", installMarkStyle(look.current), {once: true});
            const annotations: AnnotationHost = {
                kinds: annotationCatalog.kinds,
                enabled: () => read(annotationSettings.settings["marks.enabled"]),
                kindEnabled: (kind) => read(kind.setting),
                enableKind: async (kind) => {
                    if (settings.status !== "resolved") return false;
                    const master = annotationSettings.settings["marks.enabled"];
                    if (!read(master) && !(await settings.instance.update(master, true)).ok) return false;
                    if (kind === null || read(kind.setting)) return true;
                    try {
                        const provider = kind.provider();
                        if (provider.enable !== undefined) return await provider.enable();
                    } catch (error) {
                        annotations.report(kind.id, "threw", `正文标记 ${kind.id} 打开开关时抛错`, error);
                        return false;
                    }
                    annotations.openSettings();
                    return true;
                },
                disableKind: async (kind) => {
                    try {
                        const provider = kind.provider();
                        return provider.disable === undefined ? null : await provider.disable();
                    } catch (error) {
                        annotations.report(kind.id, "threw", `正文标记 ${kind.id} 关掉开关时抛错`, error);
                        return false;
                    }
                },
                comments: () => read(annotationSettings.settings["marks.comments"]),
                showComments: async (shown) => settings.status === "resolved" && (await settings.instance.update(annotationSettings.settings["marks.comments"], shown)).ok,
                look,
                cardPlace: () => read(annotationSettings.settings["marks.cardPlace"]),
                openSettings: () => execute(OPEN_SETTINGS_COMMAND, {section: ANNOTATIONS_SECTION}),
                openPalette: () => execute(OPEN_SETTINGS_COMMAND, {section: PALETTE_SECTION, layer: "user"}),
                execute,
                report: (kind, code, message, error) => diagnostics.record({level: "warn", event: "markdown.annotations.failed", message, ...(error === undefined ? {} : {error}), data: {kind, code}, source: {plugin: descriptor.id}}),
            };
            const straight = annotationSettings.settings["marks.straightQuotes"];
            const dialogue = createDialogueProvider({
                enable: async () => settings.status === "resolved" && turnOnAnnotation(settings.instance, dialogueKind.setting),
                disable: async () => settings.status === "resolved" && turnOffAnnotation(settings.instance, dialogueKind.setting),
                straightQuotes: () => read(straight),
                onDidChange: (listener) => (settings.status !== "resolved" ? () => undefined : settings.instance.onDidChange((keys) => {
                    if (keys.has(straight.key)) listener();
                })),
            });
            const host: Host = {annotations, catalog, assets, report, colors, propertiesOpen, media, describeProperty, stickers: stickers.status === "resolved" ? stickers.instance : null, picker: picker.status === "resolved" ? picker.instance : null, inlineAi: inlineAi.status === "resolved" ? inlineAi.instance : null, references};
            // nb-markdown 的组件都经 `MarkdownHosted.vue` 挂上，拿到 nbook 的宿主（目标分类、文件图标、语言与诊断）。
            const hosted = (component: string, fallback?: (attrs: Record<string, unknown>) => ReturnType<typeof h>, deferred: readonly string[] = []): Component =>
                withHost(host, `${component}Host`, async () => (await import("./components/MarkdownHosted.vue")).default, fallback, {component}, deferred);
            const service: MarkdownService = {
                components: {
                    MarkdownControl: withHost(host, "MarkdownControlHost", async () => (await import("./components/MarkdownControl.vue")).default),
                    MarkdownDisplay: hosted("MarkdownDisplay", (attrs) => h("div", {class: "nb-markdown-display", style: {whiteSpace: "pre-wrap"}}, String(attrs.text ?? ""))),
                    InlineChip: hosted("InlineChip"),
                    MarkdownImage: hosted("MarkdownImage"),
                    // 这几层都是异步加载的：输入框一拿到引用就可能调这几个方法，代码到之前先记下（见 parts/forward-expose.ts）。
                    PromptEditor: hosted("PromptEditor", undefined, PROMPT_EDITOR_METHODS),
                    PromptTextView: hosted("PromptTextView"),
                },
            };
            return {
                services: [provideService(markdownKey, service)],
                receivers: {[MARKDOWN_SYNTAXES_POINT]: catalog.receiver(), [MARKDOWN_ANNOTATIONS_POINT]: annotationCatalog.receiver()},
                contributions: {
                    [MARKDOWN_ANNOTATIONS_POINT]: {[dialogueKind.id]: dialogue},
                    [SETTINGS_PAGES_POINT]: {[PALETTE_SECTION]: settingsPage(() => import("./components/annotations/MarkPalettePage.vue"), () => ({look, settings: settings.status === "resolved" ? settings.instance : undefined, openMarks: () => execute(OPEN_SETTINGS_COMMAND, {section: ANNOTATIONS_SECTION})}))},
                },
            };
        },
    })],
};
