/**
 * 星瑕样本的因果与分卷（`xingxia.ts` 的 `story`，w00039 t54）：在剧情数据（`xingxia-plot.ts`）之上，给已有的剧情变更连上前因
 * （`causedBy`），再加两章还没写的计划章与两卷分组，让故事编排的承载树与因果树在开发服务上有东西可看。只给开发样例带：e2e 按
 * 条目数、拍数与待收编的数定位，不带这一层。
 *
 * 有意留下的几种样子（docs/specs/canon/model.md 的因果边与 plot/author-ui.md 的待收编）：
 * - 前史一条主链，中间两处多因汇合（被安排到亲戚家、回家接星瑾）；
 * - 没有时序倒置：因只能早于果（revisions.md 输出 28），原先“第 1 章的银行提醒以第 2 章办的那张卡为前因”的边写不进去（不带
 *   `adjust` 会被拒收 `causal-inverted`），样本里不连这条边，银行提醒是一条没有前因的已写拍；
 * - 一条独立日常（工资到账）；
 * - 未排章里一条无根拍（适度示弱，后面接着“给面子”）与一条未接因（说心里话）；第 4 章一条没发生的情节也是未接因（便利店）；
 * - 已写、有前因、没有后果的几拍（悬尾未接）。
 *
 * 第 4、5 章的三拍是“定了、没记账”（还没发生）的情节，讲述是细纲，先后由第一次讲到时排；前因里的 `tmp:` 是同一次写入里新建的拍。
 */

import type {StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

import {uniqueOrders} from "./sample-orders";

type Puts = WriteRequest["puts"];

/** 加的两章（还没写，正文为空）；id 接在样本三章之后。 */
export const STORY_CHAPTERS = [
    {id: "4", title: "第 4 章 家长会与旧账"},
    {id: "5", title: "第 5 章 暗流初动"},
] as const;

/** 带两卷分组的活页夹清单：样本三章是第一卷，加的两章是第二卷。 */
export function storyBinderManifest(sampleChapters: readonly string[], nextId: number): string {
    const chapters = (ids: readonly string[]) => ids.map((id) => `<chapter id="${id}"/>`).join("");
    return `<binder nextId="${String(nextId)}"><group title="第一卷 伪装日常">${chapters(sampleChapters)}</group><group title="第二卷 穹顶之下">${chapters(STORY_CHAPTERS.map((chapter) => chapter.id))}</group></binder>\n`;
}

/**
 * 写因果与新计划；`changeOf` 按文字找剧情变更的 id（设定样本与剧情数据里每条的文字不同）。要在 `writePlotSample` 之后调用：
 * 有几条前因是剧情数据写的。
 */
export async function writeStorySample(service: WorldService, changeOf: (text: string) => string): Promise<void> {
    type Stored = StoryChangeDraft & Record<string, unknown>;
    const link = (text: string, causes: readonly string[]): Puts[number] => {
        const id = changeOf(text);
        const before = service.object({kind: "change", id}).object as Stored;
        return {ref: {kind: "change", id}, after: {...before, causedBy: causes.map((cause) => ({change: changeOf(cause)}))}};
    };
    const mark = (text: string): Puts[number] => {
        const id = changeOf(text);
        const before = service.object({kind: "change", id}).object as Stored;
        return {ref: {kind: "change", id}, after: {...before, standalone: true}};
    };
    /** 还没发生的情节：定了、没记账，讲述是那一章的细纲。 */
    const plan = (id: string, chapter: string, anchor: string, text: string, causedBy: readonly string[]): Puts[number] => {
        const draft: StoryChangeDraft = {id, text, told: [{source: "outline", chapter, anchor}], involves: [], patches: [], status: "active", by: {kind: "author"}, causedBy: causedBy.map((cause) => ({change: cause.startsWith("tmp:") ? cause : changeOf(cause)}))};
        return {ref: {kind: "change", id}, after: draft};
    };

    const disaster = "星瑕 6 岁那年，城市大灾难；父母“死亡”";
    const estranged = "兄妹关系变差";
    const awakened = "星瑕觉醒，性转成女生、变成魔法少女；第一次用时间回溯救下星瑾";
    const takenAway = "被官方带走，进入对策委员会的魔法少女部；官方承诺安置星瑾";
    const relatives = "官方把星瑾安排到刻薄的亲戚家，兄妹更疏远";
    const rising = "从基础做起，迅速晋升，建立人脉，成为蓝星最强";
    const betrayed = "灾难暂时平息；官方安了莫须有的罪名，打算卸磨杀驴";
    const escaped = "被软禁，靠彗做的魔偶逃脱";
    const retired = "顺势隐退；官方对外仍维持她的魔法少女身份";
    const home = "以哥哥的样子回到家，把星瑾接回来同住；钱大多花在研究上，剩下的够用";
    const breakfast = "早餐，星瑾还在生气，不吃煎蛋，出门上学";
    const filterOff = "回房松开认知滤镜，变回原身";
    const reading = "在阳台读《如何做个好哥哥》";
    const askHui = "问彗怎么做一个好姐姐，得到五条建议，划掉了第五条";
    const card = "办了一张卡，存进两万给星瑾当零花钱";
    const cake = "订了星瑾小时候最喜欢的那家店的草莓蛋糕，写了“给星瑾”";
    const disguise = "回家前变回哥哥的样子";
    const refused = "星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间";

    const puts: Puts = [
        link(disaster, ["星家是联邦的上流家庭，一家四口"]),
        link(estranged, [disaster]),
        link(awakened, [disaster]),
        link(takenAway, [awakened]),
        link(relatives, [takenAway, estranged]),
        link(rising, [takenAway]),
        link(betrayed, [rising]),
        link(escaped, [betrayed]),
        link(retired, [escaped]),
        link(home, [retired, relatives]),
        link(breakfast, [home]),
        link("星瑾说过不吃煎蛋", [breakfast]),
        link(filterOff, [home]),
        link("滤镜散开，镜子里是银白长发的女孩", [filterOff]),
        link(reading, [breakfast]),
        link(askHui, [reading]),
        link(card, [askHui]),
        link(cake, [askHui]),
        link(disguise, [cake]),
        link("回家前把淡金色的长发拢进帽子", [disguise]),
        link(refused, [card, estranged]),
        link("星瑾以为哥哥那几年是不想回家", [refused]),
        link("星瑾问不出来，回了房间", [refused]),
        link("星瑕把那个晚上倒回去重来", [refused]),
        link("星瑾把卡推回来", [refused]),
        link("揭开父母的下落", [disaster]),
        link("星瑾在自己房间发现那只魔偶", [escaped]),
        link("给面子，但别惯", ["适度示弱，搞砸"]),
        mark("工资到账，三千左右"),
        plan("tmp:p4a", "4", "家长会", "星瑕替星瑾开家长会，走廊撞见当年经手档案的旧部下", ["星瑾把卡推回来"]),
        plan("tmp:p4b", "4", "便利店", "放学顺路在便利店帮星瑾挑创可贴与暖贴", []),
        plan("tmp:p5a", "5", "巡检组", "魔法少女部巡检组突然下令重查旧址魔偶", ["tmp:p4a", "星瑾在自己房间发现那只魔偶"]),
    ];
    const result = await service.publish({requestId: "xingxia-story-因果", by: {kind: "author"}, what: "edit", title: "因果与分卷", baseVersion: service.status().version, puts: uniqueOrders(service, puts)});
    if (!result.ok) throw new Error(`因果样本发布失败：${JSON.stringify(result.failure)}`);
}
