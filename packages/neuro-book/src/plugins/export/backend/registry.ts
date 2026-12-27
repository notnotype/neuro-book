/**
 * 开放贡献点 `export.formats` 的接收者与目录解析（docs/specs/export/export.md 输出 1、4）。
 *
 * 只向界面与下载端点暴露已完成激活发布（`published`）且尚未撤回（`revoke`）的格式实现；
 * 格式按声明的 `order`（缺省 100）升序排列，同权重按贡献 `id` 码元序排列，与插件登记先后无关。
 */

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import {resolveExportOptions} from "../shared/contracts";
import type {
    ExportFormatDeclaration,
    ExportFormatImplementation,
    ExportFormatInfo,
    ExportOptionProblem,
    ExportOptionValues,
} from "../shared/contracts";

type Handle = ContributionHandle<ExportFormatDeclaration, ExportFormatImplementation>;

export interface DeclaredExportFormat {
    readonly id: string;
    readonly declaration: ExportFormatDeclaration;
}

export type ResolvedFormatOutcome =
    | {
        readonly ok: true;
        readonly id: string;
        readonly declaration: ExportFormatDeclaration;
        readonly implementation: ExportFormatImplementation;
        readonly options: ExportOptionValues;
    }
    | {readonly ok: false; readonly reason: "unknown-format"}
    | {readonly ok: false; readonly reason: "invalid-options"; readonly problems: readonly ExportOptionProblem[]};

const DEFAULT_ORDER = 100;

export class ExportFormatRegistry {
    readonly #active = new Map<Handle, ExportFormatImplementation>();

    readonly receiver: ContributionReceiver<ExportFormatDeclaration, ExportFormatImplementation, undefined> = {
        published: (handle) => {
            this.#active.set(handle, handle.implementation());
        },
        revoke: (handle) => {
            this.#active.delete(handle);
        },
    };

    #implementationsById(): Map<string, ExportFormatImplementation> {
        const map = new Map<string, ExportFormatImplementation>();
        for (const [handle, implementation] of this.#active) {
            map.set(handle.id, implementation);
        }
        return map;
    }

    /** 当前已激活且有实现的全部格式，按 `order` 与 `id` 稳定排序。 */
    available(declared: ReadonlyArray<DeclaredExportFormat>): ExportFormatInfo[] {
        const known = this.#implementationsById();
        return declared
            .filter((entry) => known.has(entry.id))
            .sort((a, b) => (a.declaration.order ?? DEFAULT_ORDER) - (b.declaration.order ?? DEFAULT_ORDER) || a.id.localeCompare(b.id))
            .map(({id, declaration}) => ({id, ...declaration}));
    }

    /** 查找一个格式并校验选项；格式不存在、未激活或已被撤回时返回 `unknown-format`。 */
    resolve(
        declared: ReadonlyArray<DeclaredExportFormat>,
        formatId: string,
        givenOptions: Readonly<Record<string, unknown>> | undefined,
    ): ResolvedFormatOutcome {
        const known = this.#implementationsById();
        const entry = declared.find((candidate) => candidate.id === formatId);
        const implementation = known.get(formatId);
        if (entry === undefined || implementation === undefined) {
            return {ok: false, reason: "unknown-format"};
        }
        const checked = resolveExportOptions(entry.declaration, givenOptions);
        if (!checked.ok) {
            return {ok: false, reason: "invalid-options", problems: checked.problems};
        }
        return {
            ok: true,
            id: entry.id,
            declaration: entry.declaration,
            implementation,
            options: checked.values,
        };
    }
}
