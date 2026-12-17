/**
 * 非敏感设置文件存储：基于 `@notnotype/nb-file-lock` 的 `replaceLocked` 做跨进程原子替换，
 * 支持键级 CAS（`expect.value`，按规范 JSON 比较）与变更订阅。
 */

import {mkdir, readFile} from "node:fs/promises";
import {dirname} from "node:path";

import {replaceLocked} from "@notnotype/nb-file-lock";

import type {CosmosSettingsService, SettingWriteResult} from "../shared/contracts";

function canonicalValue(value: unknown): string {
    if (value === undefined) return "__undefined__";
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalValue(item)).join(",")}]`;
    }
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, entryVal]) => entryVal !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalValue(v)}`).join(",")}}`;
}

function parseSettingsJson(raw: string): Record<string, unknown> {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("settings.json 必须是 JSON 对象");
    }
    return {...(parsed as Record<string, unknown>)};
}

export interface FileSettingsStoreOptions {
    readonly filePath: string;
    readonly report?: (event: string, error: unknown) => void;
}

export async function openFileSettingsStore(options: FileSettingsStoreOptions): Promise<CosmosSettingsService> {
    const filePath = options.filePath;
    const lockPath = `${filePath}.lock`;
    const report = options.report ?? (() => undefined);

    await mkdir(dirname(filePath), {recursive: true});

    let current: Record<string, unknown> = {};
    try {
        const text = await readFile(filePath, "utf8");
        current = parseSettingsJson(text);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            report("settings.load-failed", error);
        }
    }

    const listeners = new Set<(changedKeys: ReadonlySet<string>) => void>();

    const notify = (changedKeys: ReadonlySet<string>): void => {
        if (changedKeys.size === 0) return;
        for (const listener of [...listeners]) {
            try {
                listener(changedKeys);
            } catch (error) {
                report("settings.listener-failed", error);
            }
        }
    };

    const mutateKey = async (
        key: string,
        nextValue: unknown,
        removeKey: boolean,
        expect?: {readonly value: unknown},
    ): Promise<SettingWriteResult> => {
        let updated: Record<string, unknown> | null = null;
        let conflicted = false;

        const result = await replaceLocked<null, string>(filePath, {
            lockPath,
            report,
            decide: (file) => {
                let base: Record<string, unknown> = {};
                if (file !== null) {
                    base = parseSettingsJson(new TextDecoder().decode(file.bytes));
                }
                const actual = Object.hasOwn(base, key) ? base[key] : undefined;
                if (expect !== undefined && canonicalValue(actual) !== canonicalValue(expect.value)) {
                    conflicted = true;
                    current = base;
                    return {done: null};
                }
                const next = {...base};
                if (removeKey || nextValue === undefined) {
                    delete next[key];
                } else {
                    next[key] = structuredClone(nextValue);
                }
                updated = next;
                return {write: `${JSON.stringify(next, null, 2)}\n`};
            },
        });

        if (!result.ok) {
            return {ok: false, code: "failed", detail: result.detail};
        }
        if (conflicted) {
            notify(new Set([key]));
            return {ok: false, code: "conflict", detail: `设置项 ${key} 已被其他写入更新`};
        }
        if (updated !== null) {
            current = updated;
            notify(new Set([key]));
        }
        return {ok: true};
    };

    return {
        filePath,
        snapshot: () => structuredClone(current),
        get<T = unknown>(key: string, fallback: T): T {
            if (!Object.hasOwn(current, key) || current[key] === undefined) return fallback;
            return structuredClone(current[key]) as T;
        },
        raw: (key: string) => (Object.hasOwn(current, key) ? structuredClone(current[key]) : undefined),
        set: (key, value, opts) => mutateKey(key, value, false, opts?.expect),
        remove: (key, opts) => mutateKey(key, undefined, true, opts?.expect),
        onDidChange(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}
