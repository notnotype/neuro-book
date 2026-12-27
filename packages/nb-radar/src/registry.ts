/**
 * 开放式数据源注册表 `RadarSourceRegistry`（docs/specs/radar/data-layer.md 输出 1、2）。
 *
 * 支持记录每个活动平台绑定的 `ownerPluginId` 与 `ownerGeneration`，
 * 拒绝非法 `PlatformId`、不合法声明与重复活动 `platform` 冲突（`duplicate-platform`），
 * 并在撤回时发出事件以中止该平台所有在途采集（`source-revoked`）。
 */

import {isValidPlatformId, isValidRadarSourceDeclaration, toSourceDeclaration} from "./contracts";
import type {PlatformId, RadarSourceDeclaration, RadarSourceProvider} from "./contracts";
import {RadarError} from "./errors";

export interface RegisteredRadarSource {
    readonly provider: RadarSourceProvider;
    readonly ownerPluginId: string;
    readonly ownerGeneration: number;
}

export type RadarRegistryChangeListener = (
    entry: RegisteredRadarSource,
    action: "registered" | "unregistered",
) => void;

export class RadarSourceRegistry {
    private readonly entries = new Map<PlatformId, RegisteredRadarSource>();
    private readonly frozenConflicts = new Map<PlatformId, readonly string[]>();
    private readonly listeners = new Set<RadarRegistryChangeListener>();

    register(
        provider: RadarSourceProvider,
        ownership: {readonly ownerPluginId?: string; readonly ownerGeneration?: number} = {},
    ): () => void {
        if (!isValidPlatformId(provider.platform)) {
            throw new RadarError(
                "invalid-filter",
                `invalid platform identifier "${provider.platform}" (must match ^[a-z][a-z0-9_-]{1,31}$)`,
            );
        }
        const decl = toSourceDeclaration(provider);
        if (!isValidRadarSourceDeclaration(decl)) {
            throw new RadarError(
                "invalid-filter",
                `provider declaration for "${provider.platform}" failed schema or metric/board consistency validation`,
            );
        }
        // 榜单定义按 boardId 为主键落库：不带本平台前缀的 id 能改写别的平台的定义。
        const foreignBoard = provider.boards.find((board) => !board.boardId.startsWith(`${provider.platform}:`));
        if (foreignBoard !== undefined) {
            throw new RadarError(
                "invalid-filter",
                `board "${foreignBoard.boardId}" of "${provider.platform}" must be prefixed with "${provider.platform}:"`,
            );
        }
        if (this.frozenConflicts.has(provider.platform) || this.entries.has(provider.platform)) {
            throw new RadarError(
                "duplicate-platform",
                `radar source platform "${provider.platform}" is already registered or frozen due to conflict`,
            );
        }

        const record: RegisteredRadarSource = {
            provider,
            ownerPluginId: ownership.ownerPluginId ?? "nbook.radar",
            ownerGeneration: Math.max(1, Math.trunc(ownership.ownerGeneration ?? 1)),
        };

        this.entries.set(provider.platform, record);
        for (const listener of this.listeners) {
            listener(record, "registered");
        }

        let disposed = false;
        return () => {
            if (disposed) return;
            disposed = true;
            if (this.entries.get(provider.platform) === record) {
                this.entries.delete(provider.platform);
                for (const listener of this.listeners) {
                    listener(record, "unregistered");
                }
            }
        };
    }

    /** 运行期发现两插件撞同一 `platform` 时冻结该平台新采集并撤下已激活的一方（radar.data-layer 输出 1）。 */
    freezeConflict(platform: PlatformId, conflictingPluginIds: readonly string[]): void {
        this.frozenConflicts.set(platform, [...conflictingPluginIds]);
        const existing = this.entries.get(platform);
        if (existing !== undefined) {
            this.entries.delete(platform);
            for (const listener of this.listeners) {
                listener(existing, "unregistered");
            }
        }
    }

    clearConflict(platform: PlatformId): void {
        this.frozenConflicts.delete(platform);
    }

    getConflict(platform: PlatformId): readonly string[] | null {
        return this.frozenConflicts.get(platform) ?? null;
    }

    getEntry(platform: PlatformId): RegisteredRadarSource | null {
        return this.entries.get(platform) ?? null;
    }

    get(platform: PlatformId): RadarSourceProvider | null {
        return this.entries.get(platform)?.provider ?? null;
    }

    requireEntry(platform: PlatformId): RegisteredRadarSource {
        const conflict = this.frozenConflicts.get(platform);
        if (conflict !== undefined) {
            throw new RadarError(
                "duplicate-platform",
                `radar source platform "${platform}" is frozen due to conflicting plugins: ${conflict.join(", ")}`,
            );
        }
        const found = this.entries.get(platform);
        if (found === undefined) {
            throw new RadarError(
                "platform-unavailable",
                `radar source platform "${platform}" is not registered or currently deactivated`,
            );
        }
        return found;
    }

    require(platform: PlatformId): RadarSourceProvider {
        return this.requireEntry(platform).provider;
    }

    listEntries(): readonly RegisteredRadarSource[] {
        return [...this.entries.values()];
    }

    list(): readonly RadarSourceProvider[] {
        return [...this.entries.values()].map((e) => e.provider);
    }

    declarations(): readonly RadarSourceDeclaration[] {
        return this.list().map(toSourceDeclaration);
    }

    onChange(listener: RadarRegistryChangeListener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
}
