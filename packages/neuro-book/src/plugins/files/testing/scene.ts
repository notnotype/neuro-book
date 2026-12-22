/**
 * `nbook.files` 的多实例测试场景：服务端、项目实例 `P#1` 与绑定它的窗口都是真实的内核实例，各装真实的
 * `nbook.files` 与一个测试插件（`x.hub`、`x.project`、`x.explorer`），场地借用配置的多实例场地（它同时装了
 * `nbook.settings`）。文件在真实临时目录里：项目目录 `<根>/Book`，用户资产根 `<根>/state/user`。只由测试使用。
 */

import {createHash} from "node:crypto";
import {mkdir, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {Application} from "@notnotype/nb-runtime/application";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteLink} from "@notnotype/nb-runtime/remote";

import {definitionAt} from "nbook/manifest";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {SettingsWorld, WorldWindow} from "nbook/plugins/settings/testing/world";

import {filesBackendPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {filesKey, SCHEMES_POINT} from "../shared/contracts";
import type {FilesService, MountedSchemeSpec} from "../shared/contracts";
import {filesBrowserPlugin} from "../web/plugin";

export interface Probe {
    files: FilesService | null;
    remote: ActivationContext["remote"] | null;
}

/** 测试插件：启动即激活；浏览器里取文件客户端，服务端与项目实例里留下 `context.remote` 直接用合同。 */
export function probePlugin(id: string, location: "server" | "project" | "browser", probe: Probe): PluginDefinition {
    return {
        id,
        entries: [defineEntry({
            id: location,
            location,
            activationEvents: ["onStartup"],
            dependencies: location === "browser" ? [{key: filesKey}] : [],
            activate: (context) => {
                if (location === "browser") probe.files = context.services.require(filesKey);
                probe.remote = context.remote;
                return {};
            },
        })],
    };
}

export const probe = (): Probe => ({files: null, remote: null});

export const hash = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

export function files(of: Probe): FilesService {
    if (of.files === null) throw new Error("测试插件还没激活");
    return of.files;
}

export function remote(of: Probe): ActivationContext["remote"] {
    if (of.remote === null) throw new Error("测试插件还没激活");
    return of.remote;
}

export interface Scene {
    readonly world: SettingsWorld;
    /** 场景的根目录：用例结束时由调用方删除。 */
    readonly root: string;
    readonly project: string;
    readonly user: string;
    readonly hub: Probe;
    readonly inProject: Probe;
    /** 项目实例 `P#1`：停止它即提供入口停止。 */
    readonly projectApp: Application;
    readonly window: Probe;
    /** 窗口 `w1` 的链路：断线与重连。 */
    readonly windowLink: WorldWindow;
}

export type Layout = Readonly<Record<string, string | Uint8Array>>;

export interface SceneOptions {
    /** 服务端的额外插件（例如注册挂载方案的，见 `mountedSchemePlugin`）。 */
    readonly serverPlugins?: ReadonlyArray<PluginDefinition>;
    /** 项目实例 `P#1` 的额外插件（例如接在 Files 记账槽上的）。 */
    readonly projectPlugins?: ReadonlyArray<PluginDefinition>;
    /** 窗口 `w1` 的额外插件（例如要测的界面插件）。 */
    readonly windowPlugins?: ReadonlyArray<PluginDefinition>;
    /** 包住窗口 `w1` 的链路（见 `tap.ts`）。 */
    readonly wrapLink?: (link: RemoteLink) => RemoteLink;
}

/** 在 `root` 下写好文件（相对项目目录或用户资产根）后起三个实例；场地由调用方在用例结束时 `close()`。 */
export async function filesScene(root: string, layout: {readonly project?: Layout; readonly user?: Layout} = {}, options: SceneOptions = {}): Promise<Scene> {
    const project = join(root, "Book");
    const user = join(root, "state", "user");
    await mkdir(project, {recursive: true});
    for (const [base, entries] of [[project, layout.project ?? {}], [user, layout.user ?? {}]] as const) {
        for (const [path, content] of Object.entries(entries)) {
            await mkdir(dirname(join(base, path)), {recursive: true});
            await writeFile(join(base, path), content);
        }
    }
    const hub = probe();
    const world = await settingsWorld(root, [definitionAt("server", descriptor, filesBackendPlugin), probePlugin("x.hub", "server", hub), ...(options.serverPlugins ?? [])]);
    try {
        const inProject = probe();
        const projectApp = await world.project(1, [definitionAt("project", descriptor, filesBackendPlugin), probePlugin("x.project", "project", inProject), ...(options.projectPlugins ?? [])]);
        const window = probe();
        const windowLink = await world.window("w1", [definitionAt("browser", descriptor, filesBrowserPlugin), probePlugin("x.explorer", "browser", window), ...(options.windowPlugins ?? [])], options.wrapLink === undefined ? {} : {wrapLink: options.wrapLink});
        return {world, root, project, user, hub, inProject, projectApp, window, windowLink};
    } catch (error) {
        await world.close();
        throw error;
    }
}

/**
 * 注册一个挂载方案的测试插件：容器下每个已有的目录是一个挂载点，读写都放行（结构性保护照常由 Files 做）。给要在浏览器一侧
 * 打开挂载方案文件的用例用。`id` 要用 `nbook.` 开头的内置插件 id：第三方插件的方案贡献不被接受。`overrides` 换掉声明里的
 * 某几项（虚拟根的条目、挂载声明、展示与能力）。
 */
export function mountedSchemePlugin(id: string, scheme: string, container: string, overrides: Partial<Omit<MountedSchemeSpec, "container">> = {}): PluginDefinition {
    const spec: MountedSchemeSpec = {
        capabilities: ["read", "write", "list", "realPath"],
        container,
        root: () => ({description: "测试用的挂载方案", entries: []}),
        mount: () => ({create: false}),
        authorize: () => true,
        ...overrides,
    };
    return {id, entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        contributions: [{capability: SCHEMES_POINT, id: scheme, declaration: {}}],
        activate: () => ({contributions: {[SCHEMES_POINT]: {[scheme]: spec}}}),
    })]};
}

/** 在场景里再起一个绑定同一项目的窗口，测试插件为 `id`。 */
export async function extraWindow(scene: Scene, id: string, options: {readonly bound?: boolean; readonly plugins?: ReadonlyArray<PluginDefinition>} = {}): Promise<Probe> {
    const extra = probe();
    const {plugins = [], ...windowOptions} = options;
    await scene.world.window(id, [definitionAt("browser", descriptor, filesBrowserPlugin), probePlugin(`x.${id}`, "browser", extra), ...plugins], windowOptions);
    return extra;
}
