/**
 * `nbook.telemetry` 的窗口定义：在场信号（`presence.ts`）与升级结果（`upgrade.ts`）；告知与设置页“隐私”加进来时各是一个入口，在场
 * 信号仍单独一个：它在每个窗口都要跑，不该随告知、设置页依赖的窗口服务缺席而不激活。
 */

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {descriptor} from "../plugin";
import {presenceEntry} from "./presence";
import {upgradeEntry} from "./upgrade";

export const telemetryWindowPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [presenceEntry, upgradeEntry],
};
