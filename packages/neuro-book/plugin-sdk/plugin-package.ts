/**
 * `nbooke pack`（docs/specs/runtime/plugin-sources.md 的“插件包”）：把构建好的插件目录打成插件包 `<id>-<版本>.nbook.zip`，
 * 并写出同时发布的包说明 `nbook-plugin.json`。
 *
 * 打包前按安装的同一套规则核对构建目录（清单、`files` 范围、入口与消息目录），再对复制范围跑解包时同一套路径与上限检查
 * （`checkPackageRange`）；打好之后把包解到临时目录、真的装一遍，装得上才写出文件。
 *
 * 同样的内容打两次字节相同，作者的 CI 与本机能对出同一个 sha256：条目按路径排序，时间戳固定为 1980-01-01（zip 能表示的
 * 最早日期）。时间戳按本地时间构造：fflate 用本地时间的各个分量写 DOS 时间，换时区会换字节。
 *
 * 开发版本（`--dev`，版本带 `+dev.`）与任何带 `+` 的版本都拒绝：开发构建不发布，而且 GitHub 会改写附件名里的 `+`，
 * 包说明里的文件名就对不上下载地址。
 */

import {createHash} from "node:crypto";
import {mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join, resolve} from "node:path";

import {PackageInvalidError, unpackPackage} from "@notnotype/nb-plugin-format/archive";
import {catalogProblemsIn, installedManifest, missingEntries} from "@notnotype/nb-plugin-format/manifest-file";
import {checkPackageRange, packageFileName, parsePackageInfo, readCatalogFields, summarizeContributions, UPLOAD_LIMITS} from "@notnotype/nb-plugin-format/package";
import type {PackageInfo, UploadLimits} from "@notnotype/nb-plugin-format/package";
import {zipSync} from "fflate";
import type {Zippable} from "fflate";

import {collectCopyRange} from "../src/plugin-platform/backend/copy";
import {filesOf, createPluginInventory} from "../src/plugin-platform/backend/inventory";
import {NO_INSTALLED_PLUGINS} from "../src/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "../src/plugin-platform-profile";

/** 只在本机试用与示例里用的发布者：发出去的插件要换成自己的。 */
const LOCAL_PUBLISHERS = ["my", "example", "local"];

/** zip 条目的固定时间戳；本地时间的 1980-01-01 零点（见文件头）。 */
const FIXED_MTIME = new Date(1980, 0, 1, 0, 0, 0);

/** 打包失败：`summary` 是一句话的原因，`problems` 逐条列出。 */
export class PluginPackError extends Error {
    readonly summary: string;
    readonly problems: ReadonlyArray<string>;

    constructor(summary: string, problems: ReadonlyArray<string> = []) {
        super(problems.length === 0 ? summary : `${summary}：${problems.join("；")}`);
        this.name = "PluginPackError";
        this.summary = summary;
        this.problems = problems;
    }
}

export interface PackPluginOptions {
    /** 构建目录：`nbooke build` 的产物，根上有 `package.json`。 */
    readonly directory: string;
    /** 写出包与包说明的目录，缺省由调用方给；不存在时创建，同名文件覆盖。 */
    readonly outDir: string;
    /** 上限，缺省与上传文件夹同一份；测试注入小的上限。 */
    readonly limits?: UploadLimits;
}

export interface PackPluginResult {
    /** 插件包的绝对路径。 */
    readonly file: string;
    /** 包说明的绝对路径。 */
    readonly infoFile: string;
    readonly info: PackageInfo;
    /** 不让打包失败、但作者该知道的事。 */
    readonly warnings: ReadonlyArray<string>;
}

export async function packPlugin(options: PackPluginOptions): Promise<PackPluginResult> {
    const profile = NEUROBOOK_PROFILE;
    const limits = options.limits ?? UPLOAD_LIMITS;
    let directory: string;
    try {
        directory = await realpath(resolve(options.directory));
        if (!(await stat(directory)).isDirectory()) throw new PluginPackError("构建目录不是文件夹", [options.directory]);
    } catch (error) {
        if (error instanceof PluginPackError) throw error;
        throw new PluginPackError("找不到构建目录", [options.directory]);
    }

    // 1. 与安装相同的核对：清单、`files`、消息目录。
    const read = await installedManifest(directory, profile.format);
    if (!read.ok) throw new PluginPackError("构建目录不合格", read.problems ?? [read.detail]);
    const {manifest, raw} = read;
    if (manifest.version.includes("+")) {
        throw new PluginPackError("版本号带构建元数据（+），不能打包", [`${manifest.id}@${manifest.version}：开发构建（nbooke build --dev）不发布，GitHub 也会改写附件名里的 +；用不带 --dev 的构建重新构建`]);
    }
    const files = filesOf(raw);
    if (files === undefined) throw new PluginPackError("构建目录不合格", ["package.json 的 files 必须是字符串数组"]);
    const catalogs = await catalogProblemsIn(directory, manifest);
    if (catalogs.length > 0) throw new PluginPackError("消息目录有错误", catalogs);

    // 2. 复制范围，以及清单要用的文件都在范围里：`files` 漏了目录时安装才发现，打包时就报。
    const range = await collectCopyRange(directory, files, raw);
    if (!range.ok) throw new PluginPackError("构建目录不合格", [range.detail]);
    const inRange = new Set(range.files);
    const required = [
        ...manifest.entries.map((entry) => entry.main),
        ...(manifest.style === null ? [] : [manifest.style]),
        ...(manifest.l10n?.locales ?? []).map((tag) => `locales/${tag}.json`),
    ];
    const missing = [...new Set([...required.filter((path) => !inRange.has(path)), ...(await missingEntries(directory, manifest))])];
    if (missing.length > 0) throw new PluginPackError("清单要用的文件不在要打包的范围里（检查 package.json 的 files）", missing);

    // 3. 与解包同一套路径与上限检查。
    const sized = await Promise.all(range.files.map(async (path) => ({path, size: (await stat(join(directory, path))).size})));
    const checked = checkPackageRange(sized, limits);
    if (!checked.ok) throw new PluginPackError(checked.code === "too-large" ? "插件超过上限" : "文件路径不合格", [checked.detail]);

    // 4. 打包：条目按写盘路径（NFC）排序。
    const contents = new Map<string, Uint8Array>();
    for (const [index, path] of range.files.entries()) contents.set(checked.written[index]!, new Uint8Array(await readFile(join(directory, path))));
    const zippable: Zippable = {};
    for (const name of [...contents.keys()].sort()) zippable[name] = [contents.get(name)!, {level: 6, mtime: FIXED_MTIME}];
    const bytes = zipSync(zippable);
    if (bytes.length > limits.maxTotalBytes) throw new PluginPackError("插件包超过上限", [`${String(bytes.length)} 字节，上限 ${String(limits.maxTotalBytes)}`]);

    // 5. 包说明。
    const file = packageFileName(profile, manifest.id, manifest.version);
    const licence = typeof raw === "object" && raw !== null && typeof (raw as {license?: unknown}).license === "string" ? (raw as {license: string}).license : undefined;
    const catalog = readCatalogFields(typeof raw === "object" && raw !== null ? (raw as {categories?: unknown; keywords?: unknown}) : {}, "清单");
    const info: PackageInfo = {
        schema: profile.packageSchema,
        id: manifest.id,
        version: manifest.version,
        engines: {[profile.format.platform.engine]: manifest.engine},
        ...(Object.keys(manifest.pluginVersions).length === 0 ? {} : {pluginVersions: manifest.pluginVersions}),
        ...(manifest.hostFeatures.length === 0 ? {} : {hostFeatures: manifest.hostFeatures}),
        ...(manifest.displayName === null ? {} : {displayName: manifest.displayName}),
        ...(manifest.description === null ? {} : {description: manifest.description}),
        ...(licence === undefined ? {} : {license: licence}),
        ...(manifest.repository === null ? {} : {repository: manifest.repository}),
        ...(catalog.categories.length === 0 ? {} : {categories: catalog.categories}),
        ...(catalog.keywords.length === 0 ? {} : {keywords: catalog.keywords}),
        contributes: summarizeContributions(manifest),
        file,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        extra: {},
    };
    const parsed = parsePackageInfo(profile, JSON.parse(JSON.stringify(info)) as unknown);
    if (!parsed.ok) throw new PluginPackError("生成的包说明不合格", parsed.problems);

    // 6. 自检：解开、逐个文件对得上、真的装一遍。
    await selfCheck(bytes, contents, limits);

    await mkdir(options.outDir, {recursive: true});
    const outDir = await realpath(resolve(options.outDir));
    const target = join(outDir, file);
    const infoTarget = join(outDir, profile.packageInfoFile);
    await writeAtomically(target, bytes);
    await writeAtomically(infoTarget, `${JSON.stringify(info, null, 4)}\n`);

    const warnings = [
        ...(LOCAL_PUBLISHERS.includes(manifest.publisher)
            ? [`发布者 ${manifest.publisher} 是留给本机试用与示例的，发出去的插件请在 package.json 里换成自己的发布者（发布后 id 不能再改）`]
            : []),
        ...catalog.warnings,
    ];
    return {file: target, infoFile: infoTarget, info, warnings};
}

/** 先写同目录的临时文件再改名：中途失败不留半个包。 */
async function writeAtomically(path: string, data: string | Uint8Array): Promise<void> {
    const temporary = join(dirname(path), `.${String(process.pid)}-${String(Date.now())}.tmp`);
    try {
        await writeFile(temporary, data);
        await rename(temporary, path);
    } finally {
        await rm(temporary, {force: true});
    }
}

/** 用安装时同一个 `unpackPackage` 解到临时目录：解出来的文件与打进去的逐个相同，并且 `inventory.install` 能装上。 */
async function selfCheck(bytes: Uint8Array, contents: ReadonlyMap<string, Uint8Array>, limits: UploadLimits): Promise<void> {
    const scratch = await mkdtemp(join(tmpdir(), "nbooke-pack-"));
    try {
        const source = join(scratch, "source");
        try {
            await unpackPackage(bytes, source, {limits});
        } catch (error) {
            if (error instanceof PackageInvalidError) throw new PluginPackError("插件包里的文件不合格", [error.message]);
            throw error;
        }
        const different: string[] = [];
        for (const [name, data] of contents) {
            const back = await readFile(join(source, ...name.split("/"))).catch(() => null);
            if (back === null || !back.equals(Buffer.from(data))) different.push(name);
        }
        if (different.length > 0) throw new PluginPackError("打好的包解出来与源文件不一致", different);

        const inventory = createPluginInventory({root: join(scratch, "plugins"), profile: NEUROBOOK_PROFILE, builtin: [], startup: NO_INSTALLED_PLUGINS, record: () => undefined});
        const installed = await inventory.install(source);
        if (!installed.ok) throw new PluginPackError("打好的包装不上", [`${installed.code}：${installed.detail}`, ...(installed.problems ?? [])]);
    } finally {
        await rm(scratch, {recursive: true, force: true});
    }
}
