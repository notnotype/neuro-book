/** 统计视图的 Lab 场景共用：按场景 id 选界面语言（以 `english` 结尾的用英文），给场景提供登记了统计目录的翻译端口。 */

import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {STATS_TEXT_NAMESPACE} from "../../shared/text";
import {statsCatalogs} from "../text";

export function provideStatsLabText(scene: string): void {
    const engine = createHostTextEngine({locale: scene.endsWith("english") ? "en-US" : "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    provideHostText(engine.port);
}
