/** 一句话在一段看得见的正文里的位置：后端定锚点、浏览器里画的时候用同一条规则，两边认的是同一处。 */

/** 一句话。它在这一章只出现一次时 `context` 为 null；不止一次时带前后的字（到段首、段尾为止），用来认出是哪一处。 */
export interface NoteAnchor {
    readonly quote: string;
    readonly context: {readonly before: string; readonly after: string} | null;
}

/** 前后各带几个字。 */
export const ANCHOR_CONTEXT = 8;

/** 这句话在这段里的每一处的下标。带前后文的，前后都对得上才算；作者正改着旁边的字时会暂时认不出，存盘重读以后回来。 */
export function placesOf(text: string, {quote, context}: NoteAnchor): number[] {
    const places: number[] = [];
    if (quote === "") return places;
    for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + quote.length)) {
        const end = at + quote.length;
        if (context === null || (text.slice(Math.max(0, at - ANCHOR_CONTEXT), at) === context.before && text.slice(end, end + ANCHOR_CONTEXT) === context.after)) places.push(at);
    }
    return places;
}
