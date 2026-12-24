import type {PluginDescriptor} from "nbook/manifest";
import {WORKBENCH_SCENES_POINT} from "nbook/plugins/workbench/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {ROLEPLAY_PLUGIN} from "./shared/contracts";
import {cardServicesPoint, contextPoint, dicePoint, hooksPoint, regexRulesPoint, rulesetsPoint, widgetsPoint} from "./shared/points";
import {BUILTIN_RULESETS} from "./shared/rulesets";
import {ROLEPLAY_SCENES} from "./shared/scenes";

/**
 * 扮演（实验版，docs/specs/roleplay/trial.md）：服务端持有卡库、局与正在生成的一轮，自己存在状态根下；浏览器入口是“扮演”场景的
 * 舞台、卡库与右侧两岛。只经模型端口请求回复，不碰对话与 Bot。另对别的插件开放七个贡献点（输出 31、32、41）。
 */
export const descriptor: PluginDescriptor = {
    id: ROLEPLAY_PLUGIN,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributionPoints: [cardServicesPoint, contextPoint, dicePoint, hooksPoint, regexRulesPoint, rulesetsPoint, widgetsPoint],
    contributions: [...Object.entries(ROLEPLAY_SCENES).map(([id, declaration]) => ({capability: WORKBENCH_SCENES_POINT, id, declaration})), ...BUILTIN_RULESETS],
};
