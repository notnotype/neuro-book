/** `nbook.stats` 的项目入口：项目子进程里的送数端（`entry.ts`）。 */

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {descriptor} from "../plugin";
import {metricsPoint} from "../shared/contracts";
import {statsSenderEntry} from "./entry";

export const statsProjectPlugin: PluginDefinition = {
    id: descriptor.id,
    // 本位置有入口时 `definitionAt` 不并入描述里的贡献点，要自己带：别的插件的指标声明是顶层贡献，这里也要认得这个点。
    contributionPoints: [metricsPoint],
    entries: [statsSenderEntry("project")],
};
