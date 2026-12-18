/**
 * 作者界面的组件测试里往真实世界写数据的几个小工具：发布一次、一个带人物与面板的条目、一条给存款加减的剧情变更。写入都经真实
 * 的世界客户端（`publish`），id 用临时 id，世界换成正式 id 后从返回的 `ids` 取。
 */

import type {Entry, Point, StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon";

import type {CanonClient} from "../shared/contracts";

let sequence = 0;
/** 测试里各处用的序号：临时 id、请求 id、顺序与排序键。 */
export const nextId = (): string => String(++sequence);
export const currentSequence = (): number => sequence;

/**
 * 发布一次；条目直接给，别的对象给写入项。返回临时 id 到正式 id 的对照、这次修订的 id 与发布后的版本。缺省是作者的一次编辑，
 * `request` 换写入者、种类或所在的章。
 */
export async function publishWith(canon: CanonClient, given: ReadonlyArray<Entry | WriteRequest["puts"][number]>, title = "写入", request: Partial<Pick<WriteRequest, "by" | "what" | "chapter">> = {}): Promise<{readonly ids: Record<string, string>; readonly revision: string; readonly version: number}> {
    const puts = given.map((item) => ("init" in item ? {ref: {kind: "entry" as const, id: item.id}, after: item} : item));
    const status = await canon.call("status", {});
    if (!status.ok) throw new Error(JSON.stringify(status.failure));
    const result = await canon.publish({requestId: `req-${nextId()}`, by: {kind: "author"}, what: "edit", title, baseVersion: status.value.version, puts, ...request});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return {ids: {...result.value.ids}, revision: result.value.revision, version: result.value.version};
}

export async function publish(canon: CanonClient, given: ReadonlyArray<Entry | WriteRequest["puts"][number]>): Promise<Record<string, string>> {
    return (await publishWith(canon, given)).ids;
}

/** 一个人物条目：性格“黑发”、存款 `money` 元（面板上条目自己声明的字段），主文字引用存款。 */
export function person(name: string, extra: Partial<Entry> = {}, money = 1000): Entry {
    return {
        id: `tmp:${nextId()}`, type: "nbook.canon.person", parent: null, folder: "人物", order: sequence,
        init: {
            name, aliases: [], summary: `${name}的简介`, text: [{id: "b1", source: "她有 <V of=\"panel.存款\" /> 元。"}],
            data: {
                character: {type: "nbook.canon.person", version: 1, enabled: true, fields: {性格: "黑发", 身份: null, 现在的状态: null}},
                panel: {type: "nbook.canon.panel", version: 1, enabled: true, fields: {存款: money}, declared: [{id: "存款", label: "存款", kind: "number", unit: "元"}]},
            },
        },
        ...extra,
    };
}

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/**
 * 全书先后键（第二版剧情变更存键，不存“章加章内序号”）：整数部分头一个字符是 `a`（长度 2），其后是章号；章内序号补成三位 62 进制作小数部分、
 * 去掉末尾的 0（键的合法写法）。同一个章号与序号在任何世界里是同一个键，章号大的键一定大。章 id 不是数字时按 0（排在所有章之前）。
 */
export function keyOf(chapter: string, order: number): string {
    let rest = order;
    let fraction = "";
    for (let width = 0; width < 3; width += 1) {
        fraction = DIGITS[rest % 62]! + fraction;
        rest = Math.floor(rest / 62);
    }
    const head = Number.parseInt(chapter, 10);
    return `a${DIGITS[Number.isFinite(head) && head >= 0 && head < 62 ? head : 0]!}${fraction.replace(/0+$/u, "")}`;
}

/** 一条安放在某章、给存款加减 `delta` 的剧情变更（已记账，有这一章的一条细纲讲述，章的开头与末尾才读得到它）。 */
export function change(entry: string, chapter: string, text: string, delta: number, basis?: StoryChangeDraft["patches"][number]["basis"]): WriteRequest["puts"][number] {
    const id = `tmp:${nextId()}`;
    const after: StoryChangeDraft = {
        id, booked: true, text, at: keyOf(chapter, sequence), told: [{source: "outline", chapter, anchor: "测试"}], involves: [entry], status: "active", by: {kind: "author"},
        patches: [{op: "add", at: {entry, path: "panel.存款"}, value: delta, ...(basis === undefined ? {} : {basis})}],
    };
    return {ref: {kind: "change", id}, after};
}

/**
 * 一个核对点：第 `chapter` 章里，正文写存款是 `value`（出处是这一章的细纲，不在正文里找原句）。`after` 给了就落在那条变更之后，
 * 没给时用缺省位置（这一章开头）。
 */
export function check(entry: string, chapter: string, value: number, quote = `余额 ${String(value)}`, after?: string): WriteRequest["puts"][number] {
    const id = `tmp:${nextId()}`;
    return {ref: {kind: "check", id}, after: {id, at: {entry, path: "panel.存款"}, value, told: {source: "outline", chapter, anchor: quote}, ...(after === undefined ? {} : {place: {kind: "after" as const, change: after}})}};
}

/** 同 `startOf`，返回那一条变更之后的点：放在这一章（最后一条）之后的东西，比这一章里新写的变更都晚。 */
export async function endOf(canon: CanonClient, chapter: string): Promise<Point> {
    const start = await startOf(canon, chapter);
    return {kind: "after", change: (start as {change: string}).change};
}

/**
 * 条目“第 `chapter` 章开头出场”要的先后上的点：出场存的是点，不存章。先发布一条没有补丁的变更，第 `chapter` 章的细纲讲到它，
 * 返回它之前的点（章开头在这一章第一拍之前）。变更与条目分两次发布，点才指得到正式 id。
 */
export async function startOf(canon: CanonClient, chapter: string): Promise<Point> {
    const id = `tmp:${nextId()}`;
    const draft: StoryChangeDraft = {id, text: `第 ${chapter} 章的开头`, at: keyOf(chapter, sequence), told: [{source: "outline", chapter, anchor: "测试"}], involves: [], status: "active", by: {kind: "author"}, patches: []};
    const ids = await publish(canon, [{ref: {kind: "change", id}, after: draft}]);
    return {kind: "before", change: ids[id]!};
}
