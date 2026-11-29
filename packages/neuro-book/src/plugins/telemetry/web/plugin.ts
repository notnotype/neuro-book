/**
 * `nbook.telemetry` 的窗口定义：在场信号（`presence.ts`）、升级结果（`upgrade.ts`）、告知（`notice.ts`，交出向导用的窗口服务）与设置页
 * “隐私”（`privacy-page.ts`）各是一个入口。在场信号单独一个：它在每个窗口都要跑，不该随告知、设置页依赖的窗口服务缺席而不激活。
 */

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {descriptor} from "../plugin";
import {noticeEntry} from "./notice";
import {presenceEntry} from "./presence";
import {privacyPageEntry} from "./privacy-page";
import {upgradeEntry} from "./upgrade";

export const telemetryWindowPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [presenceEntry, upgradeEntry, noticeEntry, privacyPageEntry],
};
