/**
 * “本章剧情”与单独摆着的草稿共用的那一点窗口状态（docs/specs/plot/author-ui.md 输出 36 的“单独摆”）：两块跟着同一章走、互相指过去。
 * 跟着窗口的剧情客户端，同 `chapter-draft-store.ts`；草稿的字在那边，这里不存。
 */

import {ref, shallowRef} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {NoteTarget} from "../../core/outline/note-writes";
import type {PlotAuthorClient} from "../author";
import type {KnownName} from "./chapter-items";
import type {CheatPane} from "./chapter-pane";

/** 写到一半的一条作者注释（`use-outline-notes.ts`）。 */
export interface NoteDraft {
    readonly chapter: string;
    /** 新写的挂在哪；改已有的时用不着。 */
    readonly on: NoteTarget;
    /** 改的是哪一条、动手时看到的字；新写的为 null。 */
    readonly edit: {readonly id: string; readonly seen: string} | null;
    readonly text: string;
    /** 别处把它改成了这样，等作者选留哪一份。 */
    readonly theirs?: string;
    /** 已经存进作品，等细纲读回来。 */
    readonly stored?: {readonly id: string; readonly version: number};
}

export interface CheatSession {
    /** 编辑的不是章时留着的上一章，或跟着别处选中的那一拍。 */
    readonly pinned: Ref<string | null>;
    /** 从条目点“看原话”：草稿里要选中的一句。每次点都换一个对象，点同一句也再选一次。 */
    readonly quote: ShallowRef<{readonly chapter: string; readonly text: string} | null>;
    /** 点草稿下面的名字去哪：开着的“本章剧情”挂上自己的，没开着时为 null。 */
    readonly openName: ShallowRef<((name: KnownName) => void) | null>;
    /** “记一条”里写着还没记的字，按章；关掉面板、换到别处画时还在。 */
    readonly adding: Ref<Readonly<Record<string, {readonly text: string; readonly failure: string | null}>>>;
    /** 改到一半、还没存进作品的那几句，键是拍的 id：换章、关面板时存，没存上与刷新以后回到那一章再打开。 */
    readonly editing: Ref<Readonly<Record<string, {readonly chapter: string; readonly text: string}>>>;
    /** 别的几个框里写到一半的字，键是“哪个框:哪一章”。存下或作者自己放弃了才拿掉。 */
    readonly typing: Ref<Readonly<Record<string, string>>>;
    /** 正写着、正改着的作者注释，键由 `use-outline-notes.ts` 定。 */
    readonly notes: Ref<Readonly<Record<string, NoteDraft>>>;
    /** 刚新建、还没落过光标的那一章：打开它时光标直接进粗纲。 */
    readonly fresh: Ref<string | null>;
    /** 面板此刻停在哪一页；null 表示还没由作者或流程指定过，首次读完后按本章有没有节拍定。 */
    readonly pane: Ref<CheatPane | null>;
    /** 写完顺手润一遍：勾上以后一直照它，关掉窗口才忘。 */
    readonly polish: Ref<boolean>;
}

/** 改一格写到一半的字；`words` 为 null 是拿掉。 */
export function keepTyping(session: Pick<CheatSession, "typing">, key: string, words: string | null): void {
    const {[key]: _, ...rest} = session.typing.value;
    session.typing.value = words === null ? rest : {...rest, [key]: words};
}

const sessions = new WeakMap<PlotAuthorClient, CheatSession>();

/** 这个窗口的那一份；同一个客户端总是同一份。 */
export function cheatSessionOf(client: PlotAuthorClient): CheatSession {
    const known = sessions.get(client);
    if (known !== undefined) return known;
    const made: CheatSession = {pinned: ref(null), quote: shallowRef(null), openName: shallowRef(null), adding: shallowRef({}), editing: shallowRef({}), typing: shallowRef({}), notes: shallowRef({}), fresh: ref(null), pane: ref(null), polish: ref(false)};
    sessions.set(client, made);
    return made;
}
