/**
 * 作者用的经历（docs/specs/plot/knowledge.md 输出 17）：同输出 8 的在场变更，从新到旧；每条带这一拍的章（没讲过为 null）、文字、
 * 同时在场的人、是不是“记得原线上的”。旧的 `experience`（正序、整条变更）给 Agent 用，口径不变。
 *
 * 导出的读取按视图、模式、位置与参数缓存整张结果（`../view-cache.ts`，同知情索引）：同一份读取输入上的再读、下一页与几个分页读
 * 同一个人只做投影（plot/author-ui.md 输出 20 的“再读与下一页 100 毫秒”）。返回的对象共用，调用方不改它。
 */

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Mode, ReadPosition} from "@notnotype/nb-canon/schema";

import {beatChapters, isModeMember} from "../change-index";
import {experienceChanges} from "../knowledge";
import {perViewCache} from "../view-cache";
import {bodyOf} from "./knowing";

export interface AuthorExperienceItem {
    readonly change: string;
    readonly chapter: string | null;
    readonly at?: string;
    readonly line: string;
    readonly text: string;
    readonly description?: string;
    /**
     * 同时在场的人（只算 `present`，只被提到的不算，同输出 8）：有条目的给 id，这场里用的是马甲（`as`）时给马甲的 id；只有称呼的
     * 给 label；不含这个人自己。
     */
    readonly cast: readonly ({readonly who: string} | {readonly label: string})[];
    readonly remembered: boolean;
}

export function authorExperience(
    view: CanonReadView,
    mode: Mode,
    position: ReadPosition,
    person: string,
): {readonly items: readonly AuthorExperienceItem[]; readonly uncast: number} {
    return cache(view, JSON.stringify([mode, position, person]), () => buildAuthorExperience(view, mode, position, person));
}
const cache = perViewCache<{readonly items: readonly AuthorExperienceItem[]; readonly uncast: number}>();

/** 无章作品读 `initial` 时，若线上已有带先后的生效拍，推进到最晚那拍之后，让刚写下的暗线拍立即可见。 */
function effectivePosition(view: CanonReadView, mode: Mode, position: ReadPosition): ReadPosition {
    if (view.chapters.length > 0 || position.kind !== "initial") return position;
    let last: {id: string; key: NonNullable<ReturnType<CanonReadView["eventKey"]>>} | null = null;
    for (const change of view.changes({status: "active", inView: view.line, discarded: false})) {
        if (!isModeMember(change, mode)) continue;
        const key = view.eventKey(change.id, mode);
        if (key === null) continue;
        if (last === null || view.compareKeys(key, last.key) > 0) last = {id: change.id, key};
    }
    return last === null ? position : {kind: "after", change: last.id};
}

function buildAuthorExperience(
    view: CanonReadView,
    mode: Mode,
    position: ReadPosition,
    person: string,
): {readonly items: readonly AuthorExperienceItem[]; readonly uncast: number} {
    const body = bodyOf(view, person);
    const read = experienceChanges(view, mode, effectivePosition(view, mode, position), body);
    const chapters = beatChapters(view);
    const parentChapters = read.parent === null ? null : beatChapters(read.parent);
    const items = read.changes.map((change): AuthorExperienceItem => {
        const remembered = read.remembered.has(change.id);
        const chapter = (remembered && parentChapters !== null ? parentChapters.get(change.id) : chapters.get(change.id)) ?? null;
        return {
            change: change.id,
            chapter,
            ...(change.at === undefined ? {} : {at: change.at}),
            line: change.line ?? MAIN_LINE,
            text: change.text,
            ...(change.description === undefined ? {} : {description: change.description}),
            cast: (change.cast ?? [])
                .filter((member) => member.role === "present" && (member.who === undefined || bodyOf(view, member.who) !== body))
                .map((member) => (member.who !== undefined ? {who: member.as ?? member.who} : {label: member.label ?? ""})),
            remembered,
        };
    });
    return {items: items.reverse(), uncast: read.uncast};
}
