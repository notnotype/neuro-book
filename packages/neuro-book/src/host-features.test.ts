/**
 * 宿主特性表（docs/specs/runtime/plugin-manifest.md 的术语“宿主特性”）与内置插件实际提供的贡献点一致：构建按这张表给插件补
 * `hostFeatures`，安装按它判断兼容；表里漏了一个内置贡献点，用到它的插件构建时不会写进要求，表里多了一个已经删掉的，
 * 要它的插件会被当成兼容。
 */

import {expect, it} from "bun:test";

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {productPlugins} from "./manifest";
import {HOST_FEATURES} from "./plugin-platform-profile";
import {projectPluginDefinitions} from "./project/plugins";
import {serverPluginDefinitions} from "./server/plugins";
import {browserPluginDefinitions} from "./web/plugins";

it("宿主特性表就是三处内置插件定义与产品清单里的全部贡献点", () => {
    const points = new Set<string>();
    for (const descriptor of productPlugins) for (const point of descriptor.contributionPoints ?? []) points.add(point.id);
    const definitions: ReadonlyArray<PluginDefinition> = [serverPluginDefinitions, projectPluginDefinitions, browserPluginDefinitions].flatMap((record) => Object.values(record));
    for (const definition of definitions) for (const point of definition.contributionPoints ?? []) points.add(point.id);
    const fieldFeatures = HOST_FEATURES.filter((feature) => feature.includes("/"));
    expect([...HOST_FEATURES].filter((feature) => !feature.includes("/")).sort()).toEqual([...points].sort());
    // 字段级的特性要落在表里已有的贡献点上。
    for (const feature of fieldFeatures) expect(points.has(feature.slice(0, feature.indexOf("/")))).toBe(true);
});
