/**
 * 使用档的拥有者名单与应用自带的插件相等（`packages/nb-site-telemetry-contract/src/manifest/usage.ts` 文件头的“名单与码表的来源”）：
 * 产品清单 `productPlugins` 的插件 id，加上没有来源插件的错误码所记的 `runtime.diagnostics`（`shared/compose.ts`），等于最新版名单
 * 去掉表外的 `other`。两边都核：应用加了插件而名单没跟上，那个插件的错误码会被记成 `other`；名单里多出应用没有的插件，说明清单写错了 id。
 * 开发期才加载的插件（`development-manifest.ts`）不在 `productPlugins` 里，也不该在名单里。
 */

import {describe, expect, it} from "bun:test";

import {LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";

import {productPlugins} from "nbook/manifest";

function latestOwners(): string[] {
    const errors = LATEST_USAGE_MANIFEST.usage.fields.errors;
    if (errors?.kind !== "list") throw new Error("usage.errors is not a list field");
    const owner = errors.item.fields.owner;
    if (owner?.kind !== "value" || owner.values === undefined) throw new Error("errors.owner is not an enumerated field");
    return Object.keys(owner.values);
}

describe("使用档的拥有者名单", () => {
    it("等于产品清单的插件 id 加 runtime.diagnostics", () => {
        const app = new Set([...productPlugins.map((plugin) => plugin.id), "runtime.diagnostics"]);
        const listed = latestOwners().filter((owner) => owner !== "other");
        expect([...new Set(listed)].sort()).toEqual([...app].sort());
        expect(listed).toHaveLength(new Set(listed).size);
    });
});
