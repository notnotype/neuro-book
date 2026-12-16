/**
 * 插件记录种类的登记（docs/specs/canon/components.md 输入的“插件记录种类的登记”表、输出 26）与记录的校验（model.md 输出 47、
 * revisions.md 输出 32）。
 *
 * 声明来自插件清单的 `canon.records` 贡献，规则同标注种类（`marks.ts`）：前缀与重复两步判定、schema 白名单关键字、`refs` 路径检查
 * 都复用那里的实现，区别只有三点：载荷在记录的 `data` 里（不与 `kind`、`version` 同层，所以没有保留键）、没有 `attachTo`、
 * 诊断是 `record-declaration-invalid`。
 */

import {admitDeclarations, sortedVersions, type PluginContribution} from "./declarations";
import {isRecord, keywordProblem, normalizedRefs, payloadChecker, refsProblem, type MarkRef, type RefDeclaration} from "./marks";
import {canonicalJson} from "../core/stable-json";
import {MAX_RECORD_BYTES} from "../core/limits";
import type {PluginRecord} from "../core/schema";

/** 贡献点 `canon.records` 的一条声明。 */
export interface RecordDeclaration {
    readonly id: string;
    readonly version: number;
    readonly label: string;
    /** 载荷 `data` 的 JSON Schema，关键字的限制同标注种类。 */
    readonly schema: Readonly<Record<string, unknown>>;
    readonly refs?: readonly RefDeclaration[];
}

/** 登记成功、可用的记录种类。 */
export interface RecordType {
    readonly id: string;
    readonly version: number;
    readonly label: string;
    readonly refs: readonly MarkRef[];
    /** 载荷不合 schema 时给出第一处问题，合格时为 null。 */
    readonly payloadProblem: (payload: unknown) => string | null;
}

export interface RecordRegistryDiagnostic {
    readonly code: "record-declaration-invalid";
    readonly kind: string;
    readonly plugin: string;
    readonly path: string;
    readonly message: string;
}

export interface RecordRegistry {
    readonly byKind: (kind: string) => RecordType | undefined;
    readonly diagnostics: readonly RecordRegistryDiagnostic[];
    /** 可用种类的 `[id, 版本]`，按 id 排；读取输入的摘要用（model.md 输出 36）。 */
    readonly versions: readonly (readonly [string, number])[];
}

export function buildRecordRegistry(contributions: readonly PluginContribution<RecordDeclaration>[]): RecordRegistry {
    const diagnostics: RecordRegistryDiagnostic[] = [];
    const {admitted, rejected} = admitDeclarations(contributions);
    for (const item of rejected) diagnostics.push({code: "record-declaration-invalid", kind: item.id, plugin: item.plugin, path: "id", message: item.message});
    const available = new Map<string, RecordType>();
    for (const {id, plugin, declaration} of admitted) {
        const problem = declarationProblem(declaration);
        if (problem !== null) {
            diagnostics.push({code: "record-declaration-invalid", kind: id, plugin, ...problem});
            continue;
        }
        available.set(id, {id, version: declaration.version, label: declaration.label, refs: normalizedRefs(declaration.refs), payloadProblem: payloadChecker(declaration.schema)});
    }
    return {byKind: (kind) => available.get(kind), diagnostics, versions: sortedVersions(available.values())};
}

export const EMPTY_RECORD_REGISTRY: RecordRegistry = buildRecordRegistry([]);

function declarationProblem(declaration: RecordDeclaration): {path: string; message: string} | null {
    const value = declaration as unknown as Record<string, unknown>;
    if (!Number.isInteger(value.version) || (value.version as number) < 1) return {path: "version", message: "version must be a positive integer"};
    if (typeof value.label !== "string" || value.label === "") return {path: "label", message: "label must be a non-empty string"};
    const schema = value.schema;
    if (!isRecord(schema)) return {path: "schema", message: "schema must be an object"};
    return keywordProblem(schema, "schema") ?? refsProblem(schema, value.refs);
}

/** 一条已存的记录现在是否只读（model.md 输出 47）：种类不在为 `record-kind-unknown`，版本对不上为 `record-version-unsupported`。 */
export function recordStatus(registry: RecordRegistry, record: {readonly kind: string; readonly version: number}): "record-kind-unknown" | "record-version-unsupported" | null {
    const type = registry.byKind(record.kind);
    if (type === undefined) return "record-kind-unknown";
    return type.version === record.version ? null : "record-version-unsupported";
}

export type RecordProblemCode = "record-kind-unknown" | "record-version-unsupported" | "record-invalid";

/**
 * 新写或改过的记录写入时的问题（revisions.md 输出 32）：种类已登记且可用、`version` 等于登记的版本、载荷过 schema 且按规范的 JSON
 * 不超过 64 KiB。载荷里的引用与 `mergedInto` 的目标由引用的统一校验与世界层的检查查。合格返回 null。
 */
export function recordProblem(registry: RecordRegistry, record: PluginRecord): {readonly code: RecordProblemCode; readonly message: string} | null {
    const type = registry.byKind(record.kind);
    if (type === undefined) return {code: "record-kind-unknown", message: `record kind "${record.kind}" is not registered`};
    if (type.version !== record.version) return {code: "record-version-unsupported", message: `record kind "${type.id}" is registered at version ${String(type.version)}, not ${String(record.version)}`};
    const problem = type.payloadProblem(record.data);
    if (problem !== null) return {code: "record-invalid", message: problem};
    let bytes: number;
    try {
        bytes = new TextEncoder().encode(canonicalJson(record.data)).length;
    } catch (error) {
        return {code: "record-invalid", message: error instanceof Error ? error.message : "payload is not canonical JSON"};
    }
    if (bytes > MAX_RECORD_BYTES) return {code: "record-invalid", message: `payload is ${String(bytes)} bytes, more than ${String(MAX_RECORD_BYTES)}`};
    return null;
}
