/**
 * `stage({source})`（docs/specs/runtime/plugin-sources.md 输出 10）：服务端按来源写法取得插件，交回可以预览与安装的暂存项。
 *
 * - GitHub：解析写法、选版本、下载、核 sha256、解包进安装源暂存区（与上传共用名额与淘汰），交回 `{upload, origin}`；
 * - 本地（文件夹或插件包路径）：不暂存，原样交回 `{path, origin}`，之后照旧用 `inspect({path})`、`install({path})`
 *   （路径是插件包时它们自己解包）；
 * - git：本机 `git` 克隆到系统临时目录，构建产物复制进暂存区（`acquireRemote` 的 git 分支）；
 * - 市场：按 id 或 `<市场>:<id>` 在市场缓存里选版本、下载与核对（`sources/market.ts`），之后同 GitHub。
 *
 * `stageUpdate` 是同一条路上的一键更新。
 *
 * 来源记录与“是否固定”都由这里（服务端）得出并记在暂存项上，之后的预览与安装读它们，页面传来的不算。
 */

import {existsSync} from "node:fs";

import {UploadServerError} from "nbook/plugin-platform/backend/uploads";
import type {PluginUploads} from "nbook/plugin-platform/backend/uploads";
import {acquireRemote, failureOfThrown} from "nbook/plugin-platform/backend/sources/acquire";
import type {AcquireOptions, Acquisition} from "nbook/plugin-platform/backend/sources/acquire";
import type {SourceFailure} from "nbook/plugin-platform/backend/sources/failure";
import {failure} from "nbook/plugin-platform/backend/sources/failure";
import {parseSourceSpec} from "nbook/plugin-platform/backend/sources/spec";
import {prepareUpdate} from "nbook/plugin-platform/backend/sources/updates";
import type {UpdateTarget} from "nbook/plugin-platform/backend/sources/updates";
import type {Origin} from "nbook/plugin-platform/shared/origin";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

/** 暂存区自己的失败（名额满了、写盘失败、服务端在停止），码与上传路由一致。 */
export interface StagingFailure {
    readonly ok: false;
    readonly code: "upload-busy" | "upload-failed";
    readonly detail: string;
}

export type StageOutcome =
    | {readonly ok: true; readonly upload?: string; readonly path?: string; readonly origin: Origin; readonly hint?: string}
    | SourceFailure
    | StagingFailure;

export interface StageSourceOptions extends Omit<AcquireOptions, "signal" | "profile"> {
    readonly uploads: PluginUploads;
    /** 取消：页面取消了获取，或服务端在停止。 */
    readonly signal: AbortSignal;
    /** 本机有没有这个路径；缺省读真实文件系统（测试注入）。 */
    readonly exists?: (path: string) => boolean;
}

export async function stageSource(text: string, options: StageSourceOptions): Promise<StageOutcome> {
    const parsed = parseSourceSpec(text, {exists: options.exists ?? existsSync, packageExtension: NEUROBOOK_PROFILE.packageExtension});
    if (!parsed.ok) return parsed;
    const spec = parsed.spec;
    if (spec.kind === "local") return {ok: true, path: spec.path, origin: {kind: "local", path: spec.path, file: spec.file}, ...(parsed.hint === undefined ? {} : {hint: parsed.hint})};

    const acquired = await acquireRemote(spec, {...options, profile: NEUROBOOK_PROFILE, signal: options.signal});
    if (!acquired.ok) return acquired;
    return adoptAcquired(acquired, options);
}

/** 一键更新的取得结果：没有更新，或已暂存、可以预览与安装的更新（来源记录与暂存项同 `stageSource`）。 */
export type StageUpdateOutcome =
    | {readonly ok: true; readonly upToDate: true}
    | {readonly ok: true; readonly upToDate: false; readonly upload: string; readonly origin: Origin}
    | SourceFailure
    | StagingFailure;

/**
 * 一键更新（plugin-sources 输出 18）：重新求这个插件最新的兼容版本，比已装的新才暂存。固定的或来源不是 GitHub 与 git 的插件
 * 回 `source-invalid`。暂存之后照安装走：预览只会是升级，页面据它决定要不要确认框。
 */
export async function stageUpdate(target: UpdateTarget, options: StageSourceOptions): Promise<StageUpdateOutcome> {
    const prepared = await prepareUpdate(target, {...options, profile: NEUROBOOK_PROFILE, signal: options.signal});
    if (!prepared.ok) return prepared;
    if (prepared.upToDate) return prepared;
    const staged = await adoptAcquired(prepared.acquisition, options);
    return staged.ok ? {ok: true, upToDate: false, upload: staged.upload, origin: staged.origin} : staged;
}

/** 把取得结果收进暂存区：失败映射成来源失败或暂存失败，取消映射成“获取已取消”；临时目录在结束时释放。 */
async function adoptAcquired(acquired: Acquisition, options: StageSourceOptions): Promise<{readonly ok: true; readonly upload: string; readonly origin: Origin} | SourceFailure | StagingFailure> {
    try {
        const staged = await options.uploads.adopt(acquired.origin, acquired.fill, {pinned: acquired.pinned, signal: options.signal});
        return {ok: true, upload: staged.id, origin: acquired.origin};
    } catch (error) {
        const known = failureOfThrown(error);
        if (known !== null) return known;
        if (error instanceof UploadServerError && !options.signal.aborted) return {ok: false, code: error.code, detail: error.message};
        // 取消：页面离开或服务端在停止；暂存区已删掉目录。
        if (options.signal.aborted) return failure("source-unreachable", "获取已取消", {cause: "cancelled"});
        throw error;
    } finally {
        // git 来源的克隆在系统临时目录里；`fill` 没跑到（名额满了、服务端在停止）时在这里释放。
        await acquired.release?.();
    }
}
