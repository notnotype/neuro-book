/**
 * 问卷已经不在了（`not_found`）时回列表要带的导航状态（计划 3.4“路由与状态对不上”）。出题页与结果页换到列表时把它放进
 * `router.replace` 的 `state`，列表页读当前历史项的 `state`，在页脚写“这份问卷已经不在了”。放在历史项里而不是地址里：
 * 地址照常是列表的地址，复制出去不带这句话。列表页读到之后马上把它从这一条历史记录里清掉（`clearSurveyMissing`）：
 * 这句话只说刚才那一次，刷新、后退再回到这一条时不再出现。
 */

import type {HistoryState, RouterHistory} from "vue-router";

const KEY = "surveyMissing";

export const SURVEY_MISSING_STATE: HistoryState = {[KEY]: true};

export function surveyMissingIn(state: HistoryState | null | undefined): boolean {
    return state?.[KEY] === true;
}

/**
 * 把这个键从当前历史记录的状态里清掉，别的键照留。直接改历史记录而不经路由导航：地址没变，导航到同一个地址会被路由当成重复而不写状态。
 * 浏览器的历史（`createWebHistory`）在 `replace` 里把传入的键合进原有状态，内存里的（测试用）整份换掉，所以两种都先带上原有的状态。
 */
export function clearSurveyMissing(history: RouterHistory): void {
    if (!surveyMissingIn(history.state)) return;
    history.replace(history.location, {...history.state, [KEY]: null});
}
