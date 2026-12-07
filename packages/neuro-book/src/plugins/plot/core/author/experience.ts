/**
 * 作者用的经历（docs/specs/plot/knowledge.md 输出 17）：同输出 8 的在场变更，从新到旧；每条带安放的章（前史为 null）、文字、同时在场的人、
 * 是不是“记得原线上的”。旧的 `experience`（正序、整条变更）给 Agent 用，口径不变。
 *
 * 导出的读取按视图、模式、位置与参数缓存整张结果（`../view-cache.ts`，同知情索引）：同一份读取输入上的再读、下一页与几个分页读
 * 同一个人只做投影（plot/author-ui.md 输出 20 的“再读与下一页 100 毫秒”）。返回的对象共用，调用方不改它。
 */

import type {CanonReadView, Mode, ReadPosition} from "@notnotype/nb-canon/schema";

import {experienceChanges} from "../knowledge";
import {perViewCache} from "../view-cache";
import {bodyOf} from "./knowing";

export interface AuthorExperienceItem {
    readonly change: string;
    readonly chapter: string | null;
    readonly text: string;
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
    options: {readonly includePrehistoryWhenNoChapters?: boolean} = {},
): {readonly items: readonly AuthorExperienceItem[]; readonly uncast: number} {
    const includePre = options.includePrehistoryWhenNoChapters === true && view.chapters.length === 0 && position.kind === "initial";
    return cache(view, JSON.stringify([mode, position, person, includePre]), () => buildAuthorExperience(view, mode, position, person, includePre));
}
const cache = perViewCache<{readonly items: readonly AuthorExperienceItem[]; readonly uncast: number}>();

function buildAuthorExperience(
    view: CanonReadView,
    mode: Mode,
    position: ReadPosition,
    person: string,
    includePrehistory: boolean,
): {readonly items: readonly AuthorExperienceItem[]; readonly uncast: number} {
    const body = bodyOf(view, person);
    if (includePrehistory) {
        const pre = view.changes({status: "active"}).filter((change) => change.at.kind === "prehistory" && (mode === "planned" || change.kind === "written"));
        pre.sort((left, right) => {
            const lk = left.at.kind === "prehistory" ? left.at.order : 0;
            const rk = right.at.kind === "prehistory" ? right.at.order : 0;
            return lk - rk || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
        });
        const present = pre.filter((change) => (change.cast ?? []).some((member) => member.role === "present" && ((member.who !== undefined && bodyOf(view, member.who) === body) || member.as === body)));
        const items = present.map((change): AuthorExperienceItem => ({
            change: change.id,
            chapter: null,
            text: change.text,
            cast: (change.cast ?? [])
                .filter((member) => member.role === "present" && (member.who === undefined || bodyOf(view, member.who) !== body))
                .map((member) => (member.who !== undefined ? {who: member.as ?? member.who} : {label: member.label ?? ""})),
            remembered: false,
        }));
        return {items: items.reverse(), uncast: pre.filter((change) => change.cast === undefined).length};
    }
    const read = experienceChanges(view, mode, position, body);
    const items = read.changes.map((change): AuthorExperienceItem => ({
        change: change.id,
        chapter: change.at.kind === "chapter" ? change.at.chapter : null,
        text: change.text,
        cast: (change.cast ?? [])
            .filter((member) => member.role === "present" && (member.who === undefined || bodyOf(view, member.who) !== body))
            .map((member) => (member.who !== undefined ? {who: member.as ?? member.who} : {label: member.label ?? ""})),
        remembered: read.remembered.has(change.id),
    }));
    return {items: items.reverse(), uncast: read.uncast};
}
