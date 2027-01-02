/**
 * 行下的小字各放在哪（docs/specs/workbench/prose-marks.md 的“行下的小字”；定稿 w00076 t21 marks-text-r1/a 的 `drawMarks`）。只算几何，
 * 坐标以正文那一栏的左上角为原点；量文字在 `components/annotations/AnnotationNoteLayer.vue`。
 *
 * 小字写在命中最后一行的下面，用的是行与行之间本来空着的地方，正文不为它让位：行距紧时小字先往上贴着细线放，还写不下才缩小。同一行有几条时：放不下就从后往前换成短的，再放不下
 * 从后往前只留线，至少留一条；然后从左到右推开，再从栏的右边收回来。下一行有注音时读音正伸在这个地方，小字横着让开它。
 */

/** 定稿的正文字号；离字的距离按字号折算，小字自己的大小不跟着变。 */
const REFERENCE_FONT = 17;
/** 小字的顶在行中线下面多少。 */
const TOP = 12;
/** 行距紧时最多抬到这里：小字的框顶刚好在字脚下面，字本身还在细线下面。 */
const TIGHT_TOP = 10;
/** 同一段里下面紧跟着一行字时往上贴这么多：小字离自己那一行近、离下一行远，看得出说的是谁。 */
const LIFT = 1.5;
const TEXT_SIZE = 11.5;
/** 比这更小就看不清，只留线。取 9 是为了 14 像素正文在缺省行距下仍写得出。 */
const MIN_TEXT_SIZE = 9;
/** 11.5 像素的小字从顶到字脚占多高。 */
const TEXT_ROOM = 12.4;
/** 抬到细线下面时字缩一点，和下一行的字顶之间多留这么多；已经最小时不留。 */
const CLEARANCE = 1;
/** 小字之间、小字与读音之间横着留多少。 */
const GAP = 8;
const READING_GAP = 3;
/** 小字的内边距让它的字和正文对齐，左右各可以出栏这么多。 */
const BLEED = 4;
/** 夹在读音中间时，窄到这个数就不写了。 */
const MIN_WIDTH = 46;
/** 行中线差这么点算同一行（注音会把行中线顶下去一点）。 */
const SAME_LINE = 3;

export interface NoteMetrics {
    /** 栏宽。 */
    readonly width: number;
    /** 正文的字号与一行的高。 */
    readonly fontSize: number;
    readonly lineHeight: number;
}

export interface NoteAsk {
    readonly key: string;
    /** 命中最后一行的左边与行中线。 */
    readonly left: number;
    readonly middle: number;
    readonly text: string;
    readonly short?: string;
    /** 同一段里下面还有一行。 */
    readonly followed?: boolean;
}

/** 下一行的一处读音占的地方。 */
export interface Reading {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

export interface NoteSpot {
    readonly key: string;
    readonly text: string;
    /** 写的不是整句：换成了短的，或截断了。 */
    readonly clipped: boolean;
    readonly x: number;
    readonly y: number;
    readonly width: number;
}

export interface NoteLayout {
    /** 小字的字号与行高；行距太小、写不下时为 null，一条也不写。 */
    readonly size: {readonly font: number; readonly line: number} | null;
    readonly spots: ReadonlyArray<NoteSpot>;
}

type Line = Pick<NoteMetrics, "fontSize" | "lineHeight">;

const scaled = (value: number, fontSize: number): number => (value * fontSize) / REFERENCE_FONT;

/** 小字的顶离行中线多远：字越大，字脚离行中线越远；下一行的字顶压过来时往上让。 */
export function noteTop({fontSize, lineHeight}: Line): number {
    return Math.min(scaled(TOP, fontSize), Math.max(scaled(TIGHT_TOP, fontSize), lineHeight - fontSize / 2 - TEXT_ROOM));
}

/** 一行里小字能用多高，决定它多大。 */
export function noteSize({fontSize, lineHeight}: Line): NoteLayout["size"] {
    const top = noteTop({fontSize, lineHeight});
    const room = lineHeight - fontSize / 2 - top;
    const sized = (height: number): number => Math.min(TEXT_SIZE, Math.floor((TEXT_SIZE * height * 4) / TEXT_ROOM) / 4);
    if (sized(room) < MIN_TEXT_SIZE) return null;
    const font = Math.max(MIN_TEXT_SIZE, sized(room - (top < scaled(TOP, fontSize) ? CLEARANCE : 0)));
    return {font, line: (15 * font) / TEXT_SIZE};
}

interface Item {
    readonly ask: NoteAsk;
    text: string;
    width: number;
    x: number;
}

/** `measure` 给一句小字按 11.5 像素画时连内边距的宽。 */
export function layoutNotes(metrics: NoteMetrics, asks: ReadonlyArray<NoteAsk>, readings: ReadonlyArray<Reading>, measure: (text: string) => number): NoteLayout {
    const size = noteSize(metrics);
    if (size === null) return {size, spots: []};
    // 字缩小时内边距不跟着缩，整个按比例折算会少几个像素、把末尾的字截掉。
    const widthOf = (text: string): number => Math.ceil(((measure(text) - BLEED * 2) * size.font) / TEXT_SIZE) + BLEED * 2;
    const rows: NoteAsk[][] = [];
    for (const ask of [...asks].sort((a, b) => a.middle - b.middle || a.left - b.left)) {
        const row = rows.at(-1);
        if (row !== undefined && Math.abs(row[0]!.middle - ask.middle) <= SAME_LINE) row.push(ask);
        else rows.push([ask]);
    }
    const spots = rows.flatMap((row) => {
        const top = noteTop(metrics);
        // 已经抬到细线下面时不再往上贴。
        const lift = row.some(({followed}) => followed === true) ? Math.min(LIFT, top - scaled(TIGHT_TOP, metrics.fontSize)) : 0;
        const y = Math.round(Math.max(...row.map(({middle}) => middle)) + top - lift);
        const blocked = readings.filter((reading) => reading.top < y + size.line && reading.bottom > y).map(({left, right}) => ({left: left - READING_GAP, right: right + READING_GAP}));
        const items = row.sort((a, b) => a.left - b.left).map((ask): Item => ({ask, text: ask.text, width: widthOf(ask.text), x: ask.left - BLEED}));
        const kept = fit(items, metrics.width + BLEED * 2, widthOf);
        const placed = blocked.length === 0 ? spread(kept, metrics.width) : between(kept, freeSpans(blocked, metrics.width), widthOf);
        return placed.map(({ask, text, width, x}): NoteSpot => ({key: ask.key, text, clipped: text !== ask.text || width < widthOf(text), x, y, width}));
    });
    return {size, spots};
}

/** 一行放不下：从后往前换短的，再从后往前去掉。最后剩的一条不去，写不下的截断。 */
function fit(items: ReadonlyArray<Item>, room: number, widthOf: (text: string) => number): Item[] {
    const kept = [...items];
    const total = (): number => kept.reduce((sum, item) => sum + item.width + GAP, -GAP);
    for (const item of [...kept].reverse()) {
        if (total() <= room) break;
        shorten(item, widthOf);
    }
    while (kept.length > 1 && total() > room) kept.pop();
    if (kept.length === 1) kept[0]!.width = Math.min(kept[0]!.width, room);
    return kept;
}

function shorten(item: Item, widthOf: (text: string) => number): void {
    if (item.ask.short === undefined) return;
    item.text = item.ask.short;
    item.width = widthOf(item.text);
}

/** 从左到右推开，再从右边收回来。 */
function spread(items: Item[], width: number): Item[] {
    let from = -BLEED;
    for (const item of items) {
        item.x = Math.max(item.x, from);
        from = item.x + item.width + GAP;
    }
    let to = width + BLEED;
    for (const item of [...items].reverse()) {
        item.x = Math.min(item.x, to - item.width);
        to = item.x - GAP;
    }
    return items;
}

interface Span {
    readonly left: number;
    readonly right: number;
}

/** 栏里没有读音的几截。 */
function freeSpans(blocked: ReadonlyArray<Span>, width: number): Span[] {
    const free: Span[] = [];
    let from = -BLEED;
    for (const {left, right} of [...blocked].sort((a, b) => a.left - b.left)) {
        if (left > from) free.push({left: from, right: left});
        from = Math.max(from, right);
    }
    if (from < width + BLEED) free.push({left: from, right: width + BLEED});
    return free;
}

/** 每条放进离它的字最近、放得下的一截；都放不下时换短的，再不行就截断，太窄就不写。 */
function between(items: Item[], spans: ReadonlyArray<Span>, widthOf: (text: string) => number): Item[] {
    let from = -Infinity;
    const placed: Item[] = [];
    for (const item of items) {
        const left = spans.map((span) => ({left: Math.max(span.left, from), right: span.right}));
        const nearest = (width: number): number | null => left.filter((span) => span.right - span.left >= width)
            .map((span) => Math.min(Math.max(item.x, span.left), span.right - width))
            .sort((a, b) => Math.abs(a - item.x) - Math.abs(b - item.x))[0] ?? null;
        let x = nearest(item.width);
        if (x === null && item.ask.short !== undefined && item.text !== item.ask.short) {
            shorten(item, widthOf);
            x = nearest(item.width);
        }
        if (x === null) {
            const widest = left.sort((a, b) => b.right - b.left - (a.right - a.left))[0];
            if (widest === undefined || widest.right - widest.left < MIN_WIDTH) continue;
            x = widest.left;
            item.width = widest.right - widest.left;
        }
        item.x = x;
        from = x + item.width + GAP;
        placed.push(item);
    }
    return placed;
}
