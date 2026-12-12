/**
 * 构建预设带上 bot 预设的文件并核对（docs/specs/bots/bots.md 输出 27–29，docs/specs/runtime/plugin-api.md 的“作者工具”）：
 * `bots.presets` 声明的人设、头像与记忆种子目录是插件包里的文件，清单里只有路径，不靠构建把它们复制进产物，装上之后预设就因
 * 找不到文件而不可用，作者只能在服务端日志里看到 `bots.preset-invalid`。这一步把声明核对到运行时的同一个程度，通过才复制。
 *
 * 核对的顺序（一条声明一条声明地做，问题逐条列出，不因前一条失败漏掉后一条）：
 * 1. 同一预设 id 两份声明、id 不以插件 id 加 `.` 开头：运行时两份都不接受、平台拒收，构建时先拦下；
 * 2. 声明的结构与名字、路径的写法：同一份结构与 `presetsPoint.validate`（平台接收时用的就是它们）；
 * 3. 文件：`checkPresetFiles`，与运行时接收预设是同一份，规则只改一处；
 * 4. 声明的三个路径与种子目录里每个文件的路径过上传的路径规则（Windows 保留名、冒号、只差大小写的两个名字），`nbooke pack` 本来会拒；
 * 5. 全部通过才复制到 `out` 的同一相对位置：目标已有同一路径的文件时按字节判，相同当作同一份，不同则冲突；
 * 6. 复制完按 `nbooke pack` 与安装带文件的同一套规则（`collectCopyRange`）数出会带的文件，声明的人设、头像与至少一个种子文件
 *    要在里面，否则说明是空目录还是路径含 `node_modules`、`.git` 段。
 *
 * 不做：核对 `profile` 指向的 Profile 存在，它由别的插件交出，构建时看不到（运行时 bot 记不可用，见 bots.md 输出 6）。
 *
 * 依赖：`bots/shared/preset` 与 `bots/backend/preset-files` 两个叶子，不经 `bots/shared/contracts`，所以 SDK 的构建产物
 * 不带 bot 的远程合同（闭包由 `bots-build.test.ts` 钉住）。只在作者工具里跑（Bun），随 SDK 包发出。
 */

import {copyFile, lstat, mkdir, readdir, readFile, realpath} from "node:fs/promises";
import {dirname, join, sep} from "node:path";

import {UploadPathSet} from "@notnotype/nb-plugin-format/package";
import type {ManifestProblem} from "@notnotype/nb-runtime/plugin-manifest";
import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";

import type {ContributionBuild} from "../src/plugin-platform/build/build-plugin";
import {collectCopyRange} from "../src/plugin-platform/backend/copy";
import {entryInside} from "../src/plugin-platform/backend/plugin-files";
import {checkPresetFiles, presetDeclarationProblem} from "../src/plugins/bots/backend/preset-files";
import type {PresetLocator} from "../src/plugins/bots/backend/preset-files";
import {PRESETS_POINT} from "../src/plugins/bots/shared/preset";
import type {BotPresetDeclaration} from "../src/plugins/bots/shared/preset";

/** 一份预设要带进产物的文件：`from` 是作者目录里的真实路径，`path` 是插件包里的相对路径。 */
interface Planned {
    readonly from: string;
    readonly path: string;
}

/** 声明与文件都过了核对的一条预设。 */
interface Accepted {
    readonly id: string;
    readonly files: ReadonlyArray<Planned>;
    readonly persona: string;
    readonly avatar: string;
    readonly seed: string | null;
    readonly seedFileCount: number;
}

const byCode = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** 作者目录里按插件包的查找：逐段核对、不跟随链接（与运行时按安装目录找文件同一个函数）。 */
function locateIn(realRoot: string): PresetLocator {
    return async (_plugin, path, kind) => {
        const found = await entryInside(realRoot, path.split("/"), kind);
        return typeof found === "object" && "path" in found ? found.path : null;
    };
}

/** 目录下的全部普通文件，相对 `base`，用 `/` 分段（链接与特殊文件已由文件核对拦下）。 */
async function filesUnder(directory: string, base: string): Promise<string[]> {
    const found: string[] = [];
    for (const item of await readdir(directory, {withFileTypes: true})) {
        const path = join(directory, item.name);
        if (item.isDirectory()) found.push(...await filesUnder(path, base));
        else if (item.isFile()) found.push(path.slice(base.length + 1).split(sep).join("/"));
    }
    return found.sort(byCode);
}

/** 声明的路径与种子里每个文件的路径过上传的路径规则：返回第一个不合的说明。 */
function uploadProblem(declaration: BotPresetDeclaration, seedFiles: ReadonlyArray<string>): {readonly field: string; readonly message: string} | null {
    const paths = new UploadPathSet();
    const items: Array<[string, string]> = [["persona", declaration.persona], ["avatar", declaration.avatar], ...seedFiles.map((file): [string, string] => ["memorySeed", `${declaration.memorySeed ?? ""}/${file}`])];
    for (const [field, path] of items) {
        try {
            paths.add(path);
        } catch (error) {
            return {field, message: error instanceof Error ? error.message : String(error)};
        }
    }
    return null;
}

async function sameBytes(left: string, right: string): Promise<boolean> {
    return Buffer.compare(await readFile(left), await readFile(right)) === 0;
}

async function buildBots(input: {readonly plugin: string; readonly root: string; readonly out: string; readonly contributions: ReadonlyArray<ContributionDeclaration>}): Promise<{readonly problems: ReadonlyArray<ManifestProblem>}> {
    const problems: ManifestProblem[] = [];
    const realRoot = await realpath(input.root);
    const locate = locateIn(realRoot);
    const sorted = [...input.contributions].sort((left, right) => byCode(left.id, right.id));
    const counts = new Map<string, number>();
    for (const contribution of sorted) counts.set(contribution.id, (counts.get(contribution.id) ?? 0) + 1);

    const accepted: Accepted[] = [];
    const reportedTwice = new Set<string>();
    for (const contribution of sorted) {
        const {id} = contribution;
        const at = `contributes.${id}`;
        const fail = (field: string, message: string): void => void problems.push({path: at, message: `预设 ${id} 的 ${field}：${message}`});
        if ((counts.get(id) ?? 0) > 1) {
            // 一个 id 只报一次；运行时两份声明都不接受，哪一份是对的没法选。
            if (!reportedTwice.has(id)) fail("id", "有两份声明，运行时两份都不接受，删掉一份");
            reportedTwice.add(id);
            continue;
        }
        const shape = !id.startsWith(`${input.plugin}.`) ? {field: "id", message: `id 要以插件 id 加 . 开头（${input.plugin}.）`} : presetDeclarationProblem(input.plugin, id, contribution.declaration);
        if (shape !== null) {
            fail(shape.field, shape.message);
            continue;
        }
        const declaration = contribution.declaration as BotPresetDeclaration;
        const checked = await checkPresetFiles(locate, input.plugin, declaration);
        if (!checked.ok) {
            fail(checked.field, checked.reason);
            continue;
        }
        const seedRelative = checked.files.memorySeed === null ? [] : await filesUnder(checked.files.memorySeed, checked.files.memorySeed);
        const names = uploadProblem(declaration, seedRelative);
        if (names !== null) {
            fail(names.field, `路径不能进插件包（nbooke pack 会拒）：${names.message}`);
            continue;
        }
        const files: Planned[] = [{from: checked.files.persona, path: declaration.persona}, {from: checked.files.avatar, path: declaration.avatar}];
        if (checked.files.memorySeed !== null) for (const file of seedRelative) files.push({from: join(checked.files.memorySeed, ...file.split("/")), path: `${declaration.memorySeed ?? ""}/${file}`});
        accepted.push({id, files, persona: declaration.persona, avatar: declaration.avatar, seed: declaration.memorySeed ?? null, seedFileCount: seedRelative.length});
    }
    // 有一条没过就不复制：产物不在时没有“带了一半”的状态要解释。
    if (problems.length > 0) return {problems};

    const copied = new Set<string>();
    for (const preset of accepted) {
        for (const file of preset.files) {
            if (copied.has(file.path)) continue;
            copied.add(file.path);
            const to = join(input.out, ...file.path.split("/"));
            const existing = await lstat(to).catch(() => null);
            if (existing !== null) {
                if (!existing.isFile() || !(await sameBytes(file.from, to))) problems.push({path: `contributes.${preset.id}`, message: `预设 ${preset.id}：${file.path} 在产物里已经有一份不同的内容（例如 Skill 的打包产物），换个路径`});
                continue;
            }
            await mkdir(dirname(to), {recursive: true});
            await copyFile(file.from, to);
        }
    }
    if (problems.length > 0) return {problems};

    // 复制之后数一遍 pack 与安装会带的文件：路径里有 node_modules、.git 段的它们不带，声明的文件会在装上后找不到。
    const range = await collectCopyRange(await realpath(input.out), null, {});
    if (!range.ok) return {problems: [{path: "", message: `核对预设文件会不会被打包带上失败：${range.detail}`}]};
    const shipped = new Set(range.files);
    for (const preset of accepted) {
        const fail = (field: string, message: string): void => void problems.push({path: `contributes.${preset.id}`, message: `预设 ${preset.id} 的 ${field}：${message}`});
        for (const [field, path] of [["persona", preset.persona], ["avatar", preset.avatar]] as const) {
            if (!shipped.has(path)) fail(field, `${path} 的路径里有 node_modules 或 .git 段，nbooke pack 与安装不会带上它`);
        }
        if (preset.seed !== null && !range.files.some((path) => path.startsWith(`${preset.seed ?? ""}/`))) {
            fail("memorySeed", preset.seedFileCount === 0 ? `${preset.seed} 是空目录，里面没有文件` : `${preset.seed} 里的文件路径都有 node_modules 或 .git 段，nbooke pack 与安装不会带上它们`);
        }
    }
    return {problems};
}

/** NeuroBook 构建预设的 bot 预设一步（`plugin-sdk/build.ts` 交给通用的构建预设）。 */
export const botsBuild: ContributionBuild = {capability: PRESETS_POINT, failure: "bot 预设打包失败", build: buildBots};
