/**
 * 停在标记上的小卡片放哪（docs/specs/workbench/prose-marks.md 的“小卡片”）。只算几何，坐标都用视口像素；量东西在 `useAnnotationCard.ts`。
 */

export interface Box {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
}

/** `beside` 是挨着那个词；另两个是稿纸的一侧。 */
export type CardPlace = "beside" | "left" | "right";

export interface CardScene {
    /** 卡片可以待的范围：正文看得见的那一块。 */
    readonly area: Box;
    /** 正文那一栏的左右边。 */
    readonly column: Box;
    /** 那个词的第一行与最后一行，连同这一行的注音：卡片在上面时从注音顶上让开。 */
    readonly first: Box;
    readonly last: Box;
    /** 正在写的那一行；看不见时为 null。 */
    readonly caret: Box | null;
}

export interface PlacedCard {
    readonly x: number;
    readonly y: number;
    readonly side: "below" | "above" | "left" | "right";
}

/** 离范围边缘、离词、离稿纸各留多少。 */
const EDGE = 8;
const GAP = 7;
const SIDE_GAP = 14;
/** 稿纸一侧的空白刚够时，离稿纸与离边缘可以收到这么小：不盖正文比留白整齐要紧。 */
const TIGHT_GAP = 7;
const TIGHT_EDGE = 4;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(value, high));

/**
 * 一侧放不下就退回词旁边。词旁边先下后上，两处都压着正在写的那一行时越过那一行再试；都不行为 null，这一次不出卡片，
 * 不拿卡片去挡作者正在写的字。
 */
export function placeCard(scene: CardScene, card: {readonly width: number; readonly height: number}, place: CardPlace): PlacedCard | null {
    const {area, column, first, last, caret} = scene;
    if (card.height + EDGE * 2 > area.bottom - area.top || card.width + EDGE * 2 > area.right - area.left) return null;
    if (place !== "beside") {
        const room = (place === "right" ? area.right - column.right : column.left - area.left) - card.width - TIGHT_EDGE;
        const gap = Math.min(SIDE_GAP, room);
        const x = place === "right" ? column.right + gap : column.left - gap - card.width;
        if (gap >= TIGHT_GAP) return {x: Math.floor(x), y: Math.round(clamp(first.top - 10, area.top + EDGE, area.bottom - card.height - EDGE)), side: place};
    }
    const clear = (y: number): boolean => y >= area.top + EDGE && y + card.height <= area.bottom - EDGE && (caret === null || y >= caret.bottom || y + card.height <= caret.top);
    const tries = [
        {y: last.bottom + GAP, side: "below", line: last},
        {y: first.top - GAP - card.height, side: "above", line: first},
        ...(caret === null ? [] : [
            {y: caret.bottom + GAP, side: "below", line: last} as const,
            {y: caret.top - GAP - card.height, side: "above", line: first} as const,
        ].filter(({y, side}) => (side === "below" ? y > last.bottom : y + card.height < first.top))),
    ] as const;
    const found = tries.find(({y}) => clear(y));
    if (found === undefined) return null;
    return {x: Math.round(clamp(found.line.left - 10, area.left + EDGE, area.right - card.width - EDGE)), y: Math.round(found.y), side: found.side};
}

/** 指针在词与卡片之间的路上：放在稿纸一侧时要横着走一大段，路上不急着收。 */
export function onTheWay(point: {readonly x: number; readonly y: number}, word: Box, card: Box): boolean {
    const slack = 12;
    return point.x >= Math.min(word.left, card.left) - slack && point.x <= Math.max(word.right, card.right) + slack
        && point.y >= Math.min(word.top, card.top) - slack && point.y <= Math.max(word.bottom, card.bottom) + slack;
}
