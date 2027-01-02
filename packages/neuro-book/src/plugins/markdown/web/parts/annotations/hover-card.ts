/**
 * 停在标记上出小卡片的时机（docs/specs/workbench/prose-marks.md 的“小卡片”）：停住一会儿才出，移开稍等再收，一打字就收。
 *
 * 只管“此刻该给哪一处出卡片、内容读到了没有”，不碰 DOM 的摆放；摆放在 `components/annotations/AnnotationCardLayer.vue`。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {Editor} from "@tiptap/core";
import {Value} from "typebox/value";

import {inlineDrafts} from "@notnotype/nb-markdown/editor";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {AnnotationCardSchema} from "../../../shared/annotations";
import type {AnnotationCard, AnnotationTone} from "../../../shared/annotations";
import type {ActiveAnnotation, AnnotationReport} from "./catalog";
import {annotationsAt} from "./paint";
import type {PaintedNote} from "./paint";

export const CARD_DELAY_MS = 500;
/** 小字本来就是给人点的，停得短一些就出。 */
export const NOTE_CARD_DELAY_MS = 320;
/** 读得快就直接出内容；超过这么久先出骨架。 */
export const CARD_GRACE_MS = 120;
export const CARD_TIMEOUT_MS = 5000;
/** 指针离开后等多久收；正往卡片去的路上宽一些。 */
const CLOSE_MS = 140;
const CLOSE_ON_WAY_MS = 300;
/** 打完字以后指针要真的动过才算，手碰到桌子不算。 */
const MOVED_PX = 4;

export interface CardTarget {
    readonly kind: ActiveAnnotation;
    readonly from: number;
    readonly to: number;
    readonly detail: string;
    readonly tone: AnnotationTone;
    /** 正文里写的那几个字。 */
    readonly text: string;
    /** 是从行下的小字上来的，不是正文里的字。 */
    readonly note: boolean;
}

export interface ShownCard {
    readonly target: CardTarget;
    readonly state: "loading" | "ready" | "failed";
    readonly card: AnnotationCard | null;
}

export interface HoverCardOptions {
    readonly clock: RuntimeClock;
    readonly report: AnnotationReport;
    /** 此刻画着的几类。 */
    readonly kinds: () => ReadonlyArray<ActiveAnnotation>;
    /** 指针在去卡片的路上；没有摆出来时为假。 */
    readonly onTheWay: (point: {readonly x: number; readonly y: number}) => boolean;
    /** 这个元素是不是行下的一条小字。 */
    readonly noteAt: (node: Element) => PaintedNote | null;
    /** 行下的小字正写着哪几件事：正文字上的卡片不重复它们。 */
    readonly noted: () => ReadonlySet<string>;
}

const sameTarget = (a: CardTarget | null, b: CardTarget | null): boolean => a !== null && b !== null && a.kind === b.kind && a.note === b.note && a.from === b.from && a.to === b.to && a.detail === b.detail;

/** 选着字、开着改写框时不出：那里浮着选中菜单或改写框，两块会叠在一起。 */
const occupied = (editor: Editor): boolean => !editor.state.selection.empty || inlineDrafts(editor.state).length > 0;

/** 停得住的几种画法；行下的小字另有自己的一层。 */
const MARKS = ".nb-mark-name, .nb-mark-speech, .nb-mark-wash, .nb-mark-ink";

export class HoverCard {
    readonly shown: ShallowRef<ShownCard | null> = shallowRef(null);
    readonly #options: HoverCardOptions;
    #doc: {readonly editor: Editor; readonly binding: string; readonly address: string} | null = null;
    #over: CardTarget | null = null;
    #cancelOpen: (() => void) | null = null;
    #cancelClose: (() => void) | null = null;
    #request: AbortController | null = null;
    #point = {x: 0, y: 0};
    /** 打过字、点过正文之后，指针动过才重新算停留。 */
    #mutedAt: {readonly x: number; readonly y: number} | null = null;

    constructor(options: HoverCardOptions) {
        this.#options = options;
    }

    attach(editor: Editor, binding: string, address: string): void {
        this.detach();
        this.#doc = {editor, binding, address};
    }

    detach(): void {
        this.close();
        this.#doc = null;
        this.#mutedAt = null;
    }

    move(event: PointerEvent): void {
        // 触屏没有“停在上面”。
        if (event.pointerType === "touch") return;
        this.#point = {x: event.clientX, y: event.clientY};
        if (this.#mutedAt !== null) {
            if (Math.hypot(this.#point.x - this.#mutedAt.x, this.#point.y - this.#mutedAt.y) < MOVED_PX) return;
            this.#mutedAt = null;
        }
        const over = event.buttons === 0 ? this.#targetAt(event.target) : null;
        if (over !== null && sameTarget(over, this.shown.value?.target ?? null)) this.stay();
        else if (this.shown.value !== null) this.leave();
        if (sameTarget(over, this.#over)) return;
        this.#over = over;
        this.#cancelOpen?.();
        this.#cancelOpen = over === null || sameTarget(over, this.shown.value?.target ?? null) ? null : this.#options.clock.schedule(() => {
            this.#cancelOpen = null;
            this.#open(over);
        }, over.note ? NOTE_CARD_DELAY_MS : CARD_DELAY_MS);
    }

    /** 点了行下的一条小字：当场出。 */
    pick(note: PaintedNote): void {
        const target = this.#noteTarget(note);
        if (target === null) return;
        this.#cancelOpen?.();
        this.#cancelOpen = null;
        this.#over = target;
        this.#open(target);
    }

    /** 指针离开了正文或卡片。 */
    leave(): void {
        if (this.shown.value === null) return;
        this.#cancelClose?.();
        this.#cancelClose = this.#options.clock.schedule(() => this.close(), this.#options.onTheWay(this.#point) ? CLOSE_ON_WAY_MS : CLOSE_MS);
    }

    /** 指针出了正文：还没出的不出了。 */
    out(): void {
        this.#over = null;
        this.#cancelOpen?.();
        this.#cancelOpen = null;
        this.leave();
    }

    /** 指针或焦点进了卡片。 */
    stay(): void {
        this.#cancelClose?.();
        this.#cancelClose = null;
    }

    /** 作者在写或点了正文：当场收，指针再动才重新算。 */
    mute(): void {
        this.close();
        this.#mutedAt = this.#point;
    }

    /** 正文或选区变了：改了字，或用键盘选上了字、打开了改写框，都当场收。 */
    changed(docChanged: boolean): void {
        const editor = this.#doc?.editor;
        if (editor !== undefined && (docChanged || occupied(editor))) this.mute();
    }

    close(): void {
        this.#cancelOpen?.();
        this.stay();
        this.#request?.abort();
        this.#cancelOpen = this.#request = this.#over = null;
        this.shown.value = null;
    }

    retry(): void {
        const shown = this.shown.value;
        if (shown !== null) this.#open(shown.target);
    }

    #targetAt(node: EventTarget | null): CardTarget | null {
        const editor = this.#doc?.editor;
        if (editor === undefined || !(node instanceof Element)) return null;
        const note = this.#options.noteAt(node);
        if (note !== null) return this.#noteTarget(note);
        // 停在注音的小字上时，标记在它旁边的正文字上。
        const mark = node.closest(MARKS) ?? node.closest(".nb-ruby")?.querySelector(MARKS) ?? null;
        if (mark === null || !editor.view.dom.contains(mark) || occupied(editor)) return null;
        const kinds = this.#options.kinds();
        for (const hit of annotationsAt(editor, editor.view.posAtDOM(mark, 0))) {
            const kind = kinds.find((item) => item.id === hit.kind);
            if (kind !== undefined && kind.declaration.channel !== "note" && hit.detail !== undefined && this.#describer(kind) !== null) return {kind, from: hit.from, to: hit.to, tone: hit.tone, detail: hit.detail, text: editor.state.doc.textBetween(hit.from, hit.to), note: false};
        }
        return null;
    }

    #noteTarget(note: PaintedNote): CardTarget | null {
        const editor = this.#doc?.editor;
        const kind = this.#options.kinds().find((item) => item.id === note.kind);
        if (editor === undefined || kind === undefined || note.detail === undefined || occupied(editor) || this.#describer(kind) === null) return null;
        return {kind, from: note.from, to: note.to, tone: note.tone, detail: note.detail, text: editor.state.doc.textBetween(note.from, note.to), note: true};
    }

    /** 小字上已经写着的不在卡片里再写一遍；从那条小字打开的卡片本来就是说它的，照写。 */
    #without(card: AnnotationCard, target: CardTarget): AnnotationCard {
        if (target.note) return card;
        const noted = this.#options.noted();
        return {items: card.items.map((item) => ({...item, rows: item.rows.filter((row) => row.topic === undefined || !noted.has(row.topic))}))};
    }

    #describer(kind: ActiveAnnotation) {
        try {
            const provider = kind.provider();
            return provider.describe === undefined ? null : provider.describe.bind(provider);
        } catch {
            // 刚撤回的，等目录更新时就不在 `kinds` 里了。
            return null;
        }
    }

    #open(target: CardTarget): void {
        const doc = this.#doc;
        const describe = this.#describer(target.kind);
        // 停留的这半秒里这一类可能刚被藏起或停用。
        if (doc === null || describe === null || !this.#options.kinds().includes(target.kind)) return this.close();
        this.#request?.abort();
        this.stay();
        const request = this.#request = new AbortController();
        const {clock, report} = this.#options;
        const finish = (state: "ready" | "failed", card: AnnotationCard | null): void => {
            if (request.signal.aborted || this.#request !== request) return;
            this.#request = null;
            cancelGrace();
            cancelTimeout();
            this.shown.value = {target, state, card};
        };
        const fail = (code: string, message: string, error?: unknown): void => {
            if (request.signal.aborted || this.#request !== request) return;
            report(target.kind.id, code, message, error);
            finish("failed", null);
        };
        // 换到另一处时旧卡片先收掉，不让它顶着新名字的位置。
        if (!sameTarget(this.shown.value?.target ?? null, target)) this.shown.value = null;
        const cancelGrace = clock.schedule(() => {
            this.shown.value = {target, state: "loading", card: null};
        }, this.shown.value === null ? CARD_GRACE_MS : 0);
        const cancelTimeout = clock.schedule(() => {
            fail("card-timeout", `正文标记 ${target.kind.id} 的小卡片超过 ${CARD_TIMEOUT_MS} 毫秒没有读到`);
            request.abort();
        }, CARD_TIMEOUT_MS);
        request.signal.addEventListener("abort", () => {
            cancelGrace();
            cancelTimeout();
        }, {once: true});
        void (async () => describe({binding: doc.binding, address: doc.address, text: target.text, detail: target.detail}, request.signal))().then((result) => {
            if (!result.ok) fail(result.code, `正文标记 ${target.kind.id} 的小卡片没有读到`);
            else if (!Value.Check(AnnotationCardSchema, result.value)) fail("bad-card", `正文标记 ${target.kind.id} 的小卡片不合格`);
            else finish("ready", this.#without(result.value, target));
        }, (error: unknown) => fail("threw", `正文标记 ${target.kind.id} 的小卡片读取时抛错`, error));
    }
}
