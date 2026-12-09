/**
 * 市场测试的包：真实的插件包（zip）与指向它的索引版本项。包放在假市场 `/<目录>/<id>-<版本>.zip`，版本项的下载地址写成
 * `https://pkg.example/<目录>/…`，测试经镜像表（`world.mirrorOf("pkg.example")`）把它指到假市场：这样不需要放宽“来自索引的
 * 地址只收 https”的规则。
 */

import {createHash} from "node:crypto";

import {zipSync} from "fflate";

import type {PlatformProfile} from "../shared/profile";
import {marketVersionItem} from "./fake-market";
import type {FakeMarket} from "./fake-market";

/** 包里只有清单；发布者与名字取自插件 id（`publisher.name`）。 */
export function pluginPackage(profile: PlatformProfile, id: string, version: string): Uint8Array {
    const [publisher, name] = id.split(".") as [string, string];
    const manifest = {publisher, name, version, engines: {[profile.format.platform.engine]: `>=${profile.productVersion}`}};
    return zipSync({"package.json": new TextEncoder().encode(JSON.stringify(manifest))});
}

export interface PublishOptions {
    /** 放进包里的版本（与版本项写的不同时造“索引与包对不上”）。 */
    readonly packagedVersion?: string;
    /** 版本项里的覆盖：`engines`、`sha256`、`url` 等。 */
    readonly item?: Record<string, unknown>;
}

/** 把一个版本的包放进假市场，交回写进索引的版本项。 */
export function publish(profile: PlatformProfile, market: FakeMarket, directory: string, id: string, version: string, options: PublishOptions = {}): Record<string, unknown> {
    const bytes = pluginPackage(profile, id, options.packagedVersion ?? version);
    const path = `/${directory}/${id}-${version}.zip`;
    market.put(path, {body: bytes});
    return marketVersionItem(profile, id, version, {
        url: `https://pkg.example${path}`,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        ...options.item,
    });
}
