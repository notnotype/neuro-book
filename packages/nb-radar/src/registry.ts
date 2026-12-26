/**
 * 开放式数据源注册表 `RadarSourceRegistry`（radar.data-layer 输出 1、2）。
 *
 * 支持内置提供方与插件贡献点动态注册/撤回，拒绝非法 `PlatformId` 与重复 `platform` 冲突（`duplicate-platform`）。
 */

import {isValidPlatformId, isValidRadarSourceDeclaration} from "./contracts";
import type {PlatformId, RadarSourceDeclaration} from "./contracts";
import {RadarError} from "./errors";
import {toSourceDeclaration} from "./providers/types";
import type {RadarSourceProvider} from "./providers/types";

export class RadarSourceRegistry {
    private readonly providers = new Map<PlatformId, RadarSourceProvider>();
    private readonly listeners = new Set<(provider: RadarSourceProvider, action: "registered" | "unregistered") => void>();

    register(provider: RadarSourceProvider): () => void {
        if (!isValidPlatformId(provider.platform)) {
            throw new RadarError("invalid-filter", `invalid platform identifier "${provider.platform}" (must match ^[a-z][a-z0-9_-]{1,31}$)`);
        }
        const decl = toSourceDeclaration(provider);
        if (!isValidRadarSourceDeclaration(decl)) {
            throw new RadarError("invalid-filter", `provider declaration for "${provider.platform}" failed schema validation`);
        }
        if (this.providers.has(provider.platform)) {
            throw new RadarError("duplicate-platform", `radar source platform "${provider.platform}" is already registered`);
        }

        this.providers.set(provider.platform, provider);
        for (const listener of this.listeners) {
            listener(provider, "registered");
        }

        let disposed = false;
        return () => {
            if (disposed) return;
            disposed = true;
            if (this.providers.get(provider.platform) === provider) {
                this.providers.delete(provider.platform);
                for (const listener of this.listeners) {
                    listener(provider, "unregistered");
                }
            }
        };
    }

    get(platform: PlatformId): RadarSourceProvider | null {
        return this.providers.get(platform) ?? null;
    }

    require(platform: PlatformId): RadarSourceProvider {
        const found = this.providers.get(platform);
        if (found === undefined) {
            throw new RadarError("platform-unavailable", `radar source platform "${platform}" is not registered or unavailable`);
        }
        return found;
    }

    list(): readonly RadarSourceProvider[] {
        return [...this.providers.values()];
    }

    declarations(): readonly RadarSourceDeclaration[] {
        return this.list().map(toSourceDeclaration);
    }

    onChange(listener: (provider: RadarSourceProvider, action: "registered" | "unregistered") => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
}
