/** 一章里要对的节拍与提示词（docs/specs/writing/record.md 输出 1、2）。 */

import type {CanonReadView, StoryChange, Telling} from "@notnotype/nb-canon/schema";

import type {RecordPrompt} from "../../shared/record";
import {allTellings, isWrittenTelling} from "../change-index";
import {chapterTellingsView} from "../beats/read";
import {RECORD_SYSTEM} from "./prompt";
import {proseOf} from "./quotes";

/** 一条节拍与它在这一章里的几次讲述，按章里第几。 */
export interface ChapterBeat {
    readonly change: StoryChange;
    readonly open: readonly Telling[];
    readonly written: boolean;
}

/** 这一章按它讲的那几条线列出的节拍；设想的、待定的不算数。`open` 是还没落到正文的几次讲述。 */
export function chapterBeats(view: CanonReadView, chapter: string): readonly ChapterBeat[] {
    const beats = new Map<string, {change: StoryChange; open: Telling[]; written: boolean}>();
    for (const line of new Set(view.chapterLines(chapter).map((part) => view.readingLine(part.line)))) {
        const on = line === view.line ? view : view.onLine(line);
        if ("code" in on) continue;
        const written = new Set(allTellings(on).filter(isWrittenTelling).map((item) => item.telling.id));
        for (const {changeId, telling} of chapterTellingsView(on, chapter)) {
            const change = on.object({kind: "change", id: changeId}) as StoryChange;
            if (change.certainty === "idea" || change.status !== "active") continue;
            const beat = beats.get(changeId) ?? {change, open: [], written: false};
            if (written.has(telling.id)) beat.written = true;
            else if (!beat.open.some((item) => item.id === telling.id)) beat.open.push(telling);
            beats.set(changeId, beat);
        }
    }
    return [...beats.values()];
}

/** 会思考的模型先要用掉一截，再按每条节拍一行算。 */
const THINKING_TOKENS = 6_000;
const LINE_TOKENS = 200;
const DESCRIPTION_MAX = 300;

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function recordPrompt(view: CanonReadView, chapter: string): RecordPrompt | null {
    const {paragraphs, from} = proseOf(view.chapterText(chapter) ?? "");
    const body = paragraphs.slice(from);
    const beats = chapterBeats(view, chapter);
    const open = beats.filter((beat) => beat.open.length > 0);
    if (body.length === 0 || open.length === 0) return null;
    const about = ({change, open: tellings}: ChapterBeat): string => {
        const description = change.description?.trim() ?? "";
        const said = description === "" ? "" : `（${[...description.replace(/\s+/gu, " ")].slice(0, DESCRIPTION_MAX).join("")}）`;
        return `${change.text}${said}${tellings.length > 1 ? `（这一章分 ${String(tellings.length)} 处讲）` : ""}`;
    };
    const done = beats.filter((beat) => beat.open.length === 0).map((beat) => `- ${escaped(beat.change.text)}`);
    return {
        system: RECORD_SYSTEM,
        user: [
            `<prose>\n${body.map((paragraph, index) => `[${String(index + 1)}] ${escaped(paragraph)}`).join("\n")}\n</prose>`,
            ...(done.length === 0 ? [] : [`<done>\n${done.join("\n")}\n</done>`]),
            `<beats>\n${open.map((beat, index) => `B${String(index + 1)} ${escaped(about(beat))}`).join("\n")}\n</beats>`,
        ].join("\n\n"),
        maxTokens: THINKING_TOKENS + open.length * LINE_TOKENS,
        refs: open.map(({change}) => ({change: change.id, text: change.text})),
    };
}
