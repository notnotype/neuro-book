/**
 * 问卷已经不在了（`not_found`）时回列表要带的导航状态（计划 3.4“路由与状态对不上”）。出题页与结果页换到列表时把它放进
 * `router.replace` 的 `state`，列表页读当前历史项的 `state`，在页脚写“这份问卷已经不在了”。放在历史项里而不是地址里：
 * 地址照常是列表的地址，复制出去不带这句话。
 */

import type {HistoryState} from "vue-router";

const KEY = "surveyMissing";

export const SURVEY_MISSING_STATE: HistoryState = {[KEY]: true};

export function surveyMissingIn(state: HistoryState | null | undefined): boolean {
    return state?.[KEY] === true;
}
