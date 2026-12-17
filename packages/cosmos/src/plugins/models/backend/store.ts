/**
 * 把 `cosmos.settings` 与状态根文件目录适配为 `@notnotype/nb-models/core` 的存储依赖。
 */

import {randomBytes} from "node:crypto";
import {chmod, mkdir, readdir, readFile, rename, unlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {DEFAULT_COMPACTION, DEFAULT_ROLES} from "@notnotype/nb-models/config";
import type {CompactionSetting, RolesConfig, StoredProvider} from "@notnotype/nb-models/config";
import {ICON_NAME} from "@notnotype/nb-models/core";
import type {ConfigKey, ConfigSlot, IconStore, ModelsConfigStore, SourceStore} from "@notnotype/nb-models/core";

import {NETWORK_SETTING_KEYS} from "cosmos/plugins/network/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";

export const MODELS_SETTING_KEYS = {
    providers: "models.providers",
    roles: "models.roles",
    compaction: "models.compaction",
    firstEventTimeoutSeconds: "models.streamFirstEventTimeoutSeconds",
    idleTimeoutSeconds: "models.streamIdleTimeoutSeconds",
} as const;

const CHANGE_KEY_MAP: ReadonlyArray<readonly [string, ConfigKey]> = [
    [MODELS_SETTING_KEYS.providers, "providers"],
    [MODELS_SETTING_KEYS.roles, "roles"],
    [MODELS_SETTING_KEYS.compaction, "compaction"],
    [NETWORK_SETTING_KEYS.catalogAutoUpdate, "autoUpdate"],
];

function createConfigSlot<T>(settings: CosmosSettingsService, key: string, fallback: T): ConfigSlot<T> {
    return {
        read: () => settings.get<T>(key, fallback),
        editable: () => ({status: "ok", value: settings.raw(key) as T | undefined}),
        write: async (next, expect) => {
            const result = await settings.set(key, next, {expect: {value: expect.value}});
            if (result.ok) return {ok: true};
            return result.code === "conflict"
                ? {ok: false, code: "conflict", detail: result.detail}
                : {ok: false, code: "unavailable", detail: result.detail};
        },
    };
}

export function createCosmosModelsConfigStore(settings: CosmosSettingsService): ModelsConfigStore {
    return {
        providers: createConfigSlot<StoredProvider[]>(settings, MODELS_SETTING_KEYS.providers, []),
        roles: createConfigSlot<RolesConfig>(settings, MODELS_SETTING_KEYS.roles, {...DEFAULT_ROLES}),
        compaction: () => settings.get<CompactionSetting>(MODELS_SETTING_KEYS.compaction, {...DEFAULT_COMPACTION}),
        autoUpdate: () => settings.get<boolean>(NETWORK_SETTING_KEYS.catalogAutoUpdate, false),
        stream: () => ({
            firstEventTimeoutSeconds: settings.get<number>(MODELS_SETTING_KEYS.firstEventTimeoutSeconds, 60),
            idleTimeoutSeconds: settings.get<number>(MODELS_SETTING_KEYS.idleTimeoutSeconds, 120),
        }),
        onChange: (listener) => settings.onDidChange((keys) => {
            const changed = new Set<ConfigKey>();
            for (const [settingKey, configKey] of CHANGE_KEY_MAP) {
                if (keys.has(settingKey)) changed.add(configKey);
            }
            if (changed.size > 0) listener(changed);
        }),
    };
}

export async function loadInstallSecret(path: string): Promise<string> {
    let broken = false;
    try {
        const existing = (await readFile(path, "utf8")).trim();
        if (/^[a-f0-9]{64}$/u.test(existing)) {
            await chmod(path, 0o600);
            return existing;
        }
        broken = true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    const created = randomBytes(32).toString("hex");
    await mkdir(dirname(path), {recursive: true, mode: 0o700});
    if (broken) {
        const temp = `${path}.${String(process.pid)}.tmp`;
        await writeFile(temp, `${created}\n`, {mode: 0o600});
        try {
            await rename(temp, path);
        } catch (error) {
            await unlink(temp).catch(() => undefined);
            throw error;
        }
        return created;
    }
    try {
        await writeFile(path, `${created}\n`, {mode: 0o600, flag: "wx"});
        return created;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        return (await readFile(path, "utf8")).trim();
    }
}

export function createFileIconStore(stateRoot: string): IconStore {
    const dir = join(stateRoot, "agent", "provider-icons");
    return {
        async save(name, bytes) {
            if (!ICON_NAME.test(name)) throw new Error(`非法图标文件名：${name}`);
            await mkdir(dir, {recursive: true, mode: 0o700});
            const temp = join(dir, `.${name}.${String(process.pid)}.tmp`);
            await writeFile(temp, bytes, {mode: 0o600});
            try {
                await rename(temp, join(dir, name));
            } catch (error) {
                await unlink(temp).catch(() => undefined);
                throw error;
            }
        },
        async remove(name) {
            if (!ICON_NAME.test(name)) return;
            await unlink(join(dir, name)).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT") throw error;
            });
        },
        async list() {
            try {
                return (await readdir(dir)).filter((name) => ICON_NAME.test(name));
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
                throw error;
            }
        },
    };
}

const SOURCE_KEY = /^[0-9a-f]{32}$/u;
const SOURCE_FILE = /^[0-9a-f]{32}\.json$/u;

export function createFileSourceStore(stateRoot: string): SourceStore {
    const agentDir = join(stateRoot, "agent");
    const sourcesDir = join(agentDir, "model-sources");
    const catalogPath = join(agentDir, "model-catalog.json");

    const readJson = async (filePath: string): Promise<unknown> => {
        try {
            return JSON.parse(await readFile(filePath, "utf8")) as unknown;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
        }
    };

    const writeJson = async (filePath: string, value: unknown): Promise<void> => {
        await mkdir(dirname(filePath), {recursive: true, mode: 0o700});
        const temp = `${filePath}.${randomBytes(6).toString("hex")}.tmp`;
        await writeFile(temp, JSON.stringify(value), {mode: 0o600, flag: "wx"});
        try {
            await rename(temp, filePath);
        } catch (error) {
            await unlink(temp).catch(() => undefined);
            throw error;
        }
    };

    const keyFile = (key: string): string => {
        if (!SOURCE_KEY.test(key)) throw new Error("model source key must be 32 lowercase hex characters");
        return join(sourcesDir, `${key}.json`);
    };

    return {
        read: (key) => readJson(keyFile(key)),
        write: (key, value) => writeJson(keyFile(key), value),
        async remove(key) {
            await unlink(keyFile(key)).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT") throw error;
            });
        },
        async list() {
            try {
                return (await readdir(sourcesDir))
                    .filter((name) => SOURCE_FILE.test(name))
                    .map((name) => name.slice(0, -".json".length));
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
                throw error;
            }
        },
        readCatalog: () => readJson(catalogPath),
        writeCatalog: (value) => writeJson(catalogPath, value),
    };
}
