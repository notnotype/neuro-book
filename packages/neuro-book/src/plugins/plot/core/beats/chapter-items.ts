/**
 * “本章剧情”里改条目的写入组合（docs/specs/plot/author-ui.md 输出 35）。
 *
 * 一条是一拍，不是一次讲述：同一拍在一章里可以讲几次，界面只列一条、排在第一次讲到的地方。所以这里收拍的 id，由这里决定动哪几次讲述。
 */

import type {StoryChangeDraft} from "@notnotype/nb-canon/schema";

import {effectiveTellings} from "../change-index";
import {failCompose, getChange} from "./helpers";
import {chapterTellingsView} from "./read";
import {composeMoveTellings, composeUntellMany} from "./tellings";
import type {BeatComposeResult, BeatWriteContext} from "./types";

const NOOP: BeatComposeResult = {ok: true, puts: [], receipt: {noop: true}};

/** 这一拍有没有哪一次讲述已经写进这一章的正文。 */
function writtenIn(ctx: BeatWriteContext, chapter: string, beatId: string): boolean {
    return effectiveTellings(ctx.view).some((item) => item.owner.kind === "change" && item.owner.id === beatId && item.telling.source === "chapter" && item.telling.chapter === chapter && item.located.kind === "found");
}

/**
 * 换次序：把一条放到 `before` 那一条前面，`before` 为 null 是放到最后。移的是第一次讲述，连同它后面、落在新位置之前的几次：
 * 只移第一次的话，后面那几次会变成“第一次讲到”，这一条就弹回原处。
 */
export function composeReorderItem(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly beatId: string; readonly before: string | null}): BeatComposeResult {
    const list = chapterTellingsView(ctx.view, cmd.chapter);
    const target = cmd.before === null ? list.length : list.findIndex((item) => item.changeId === cmd.before);
    const first = list.findIndex((item) => item.changeId === cmd.beatId);
    if (first < 0 || target < 0) return failCompose("not-found", {change: first < 0 ? cmd.beatId : cmd.before});
    if (cmd.before === cmd.beatId) return NOOP;
    const moving = list.filter((item, at) => item.changeId === cmd.beatId && (at === first || at < target));
    const rest = list.filter((item) => !moving.includes(item));
    const insertIndex = cmd.before === null ? rest.length : rest.findIndex((item) => item.changeId === cmd.before);
    const next = [...rest.slice(0, insertIndex), ...moving, ...rest.slice(insertIndex)];
    if (next.every((item, at) => item === list[at])) return NOOP;
    return composeMoveTellings(ctx, {items: moving.map((item) => ({changeId: item.changeId, tellingId: item.telling.id})), toChapter: cmd.chapter, insertIndex});
}

/** 挪到另一章：这一拍在本章的讲述一起挪。已经写进正文的跟着正文走，不能挪。 */
export function composeMoveItemToChapter(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly beatId: string; readonly to: string; readonly at: "start" | "end"}): BeatComposeResult {
    if (cmd.to === cmd.chapter) return NOOP;
    const items = chapterTellingsView(ctx.view, cmd.chapter).filter((item) => item.changeId === cmd.beatId);
    if (items.length === 0) return failCompose("not-found", {change: cmd.beatId});
    if (writtenIn(ctx, cmd.chapter, cmd.beatId)) return failCompose("telling-written", {change: cmd.beatId, chapter: cmd.chapter});
    return composeMoveTellings(ctx, {items: items.map((item) => ({changeId: item.changeId, tellingId: item.telling.id})), toChapter: cmd.to, ...(cmd.at === "start" ? {insertIndex: 0} : {})});
}

/** 先收起会不会让这一拍不再算数：别的地方也没有讲到、没有记为已发生的，改成设想。 */
export function becomesIdea(change: {readonly booked?: boolean; readonly certainty?: string; readonly told: readonly {readonly chapter?: string}[]}, chapter: string): boolean {
    return change.booked !== true && change.certainty !== "idea" && change.told.every((telling) => telling.chapter === chapter);
}

/** 先收起：这一章不再讲它，没有别处讲到时同时改成设想，合成一次写入。 */
export function composeSetAsideItem(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly beatId: string}): BeatComposeResult {
    const change = getChange(ctx.view, cmd.beatId);
    const items = chapterTellingsView(ctx.view, cmd.chapter).filter((item) => item.changeId === cmd.beatId);
    if (change === null || items.length === 0) return failCompose("not-found", {change: cmd.beatId});
    const untold = composeUntellMany(ctx, items.map((item) => ({changeId: item.changeId, tellingId: item.telling.id})));
    if (!untold.ok || !becomesIdea(change, cmd.chapter)) return untold;
    return {...untold, puts: untold.puts.map((put) => (put.ref.kind === "change" && put.ref.id === change.id && put.after !== null ? {...put, after: {...(put.after as StoryChangeDraft), certainty: "idea" as const}} : put))};
}
