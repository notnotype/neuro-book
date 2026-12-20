/** 旧格式世界的样本（`fixtures/`，由 v0.20.1 的代码真实写出）与打开转换结果的场地。 */

import {cp, mkdir, readdir, readFile} from "node:fs/promises";
import {join} from "node:path";

import type {World} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

import {createWorldHost} from "nbook/plugins/canon/backend/world-host";
import {BUILTIN_COMPONENTS} from "nbook/plugins/canon/shared/components";
import {BUILTIN_TAG_DECLARATIONS} from "nbook/plugins/canon/shared/tags";
import {PLOT_COMPONENTS, PLOT_DIAGNOSTICS, PLOT_MARKS, PLOT_PLUGIN_ID, PLOT_RECORDS} from "nbook/plugins/plot/shared/declarations";

const FIXTURES = join(import.meta.dir, "fixtures");
export type SampleName = "xingxia" | "chains" | "in-place" | "forks" | "rework" | "corners" | "lineage" | "reversed" | "undo" | "together";

export interface OldView {
    readonly deleted: boolean;
    readonly appeared: boolean;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly summary: string;
    readonly text: readonly string[];
    readonly fields: Readonly<Record<string, unknown>>;
}

/** 旧引擎读出的值：`ends` 的键是 `<线>/<章>/<模式>`，只记与初值不同的条目。 */
export interface OldReadings {
    readonly chapters: readonly string[];
    readonly lines: readonly string[];
    readonly initial: Readonly<Record<string, OldView>>;
    readonly ends: Readonly<Record<string, Readonly<Record<string, OldView | string>>>>;
}

/** 把一份样本摆成作品目录，返回它的路径。 */
export async function placeSample(tmp: string, name: SampleName): Promise<string> {
    const root = join(tmp, `${name}-${crypto.randomUUID().slice(0, 8)}`);
    await mkdir(join(root, ".nbook", "world"), {recursive: true});
    await cp(join(FIXTURES, name, "manuscripts.binder"), join(root, "manuscripts.binder"), {recursive: true});
    await cp(join(FIXTURES, name, "log"), join(root, ".nbook", "world", "log"), {recursive: true});
    await cp(join(FIXTURES, name, "project.json"), join(root, ".nbook", "project.json"));
    return root;
}

export async function oldReadings(name: SampleName): Promise<OldReadings> {
    return JSON.parse(await readFile(join(FIXTURES, name, "readings.json"), "utf8")) as OldReadings;
}

export const logDir = (root: string): string => join(root, ".nbook", "world", "log");

/** 日志目录里每个文件的内容，比字节用。 */
export async function logBytes(root: string): Promise<Readonly<Record<string, string>>> {
    const found: Record<string, string> = {};
    for (const name of (await readdir(logDir(root))).sort()) found[name] = await readFile(join(logDir(root), name), "latin1");
    return found;
}

/** 用产品的世界宿主打开作品，交给 `use`，用完停掉。 */
export async function withWorld<T>(root: string, use: (service: WorldService, world: () => World) => Promise<T> | T): Promise<T> {
    const host = createWorldHost(root, () => undefined);
    host.setComponents([...BUILTIN_COMPONENTS, ...PLOT_COMPONENTS]);
    host.setTags(BUILTIN_TAG_DECLARATIONS.map(({id, declaration}) => ({plugin: "nbook.canon", declaration: {...declaration, id}})));
    host.setMarks(PLOT_MARKS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
    host.setRecords(PLOT_RECORDS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
    host.setDiagnostics(PLOT_DIAGNOSTICS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
    try {
        const service = await host.ready();
        if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
        return await use(service, () => service.world as unknown as World);
    } finally {
        await host.stop();
    }
}

/** 应用打开这部作品时的状态。 */
export function openState(root: string): Promise<string> {
    return withWorld(root, (service) => service.status().state);
}
