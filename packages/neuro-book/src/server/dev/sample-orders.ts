/**
 * 样本条目的同层顺序：原型（`@notnotype/nb-canon/sample` 的星瑕）按分组各自从 0 编号，剧情样本的条目都写 0，同一层里大量重号。
 * 产品的写入不会重号（新建排在同层最后，移动取两者的中数），而内核“放在某项之后”在重号的两项之间落不进去（`order-exhausted`，
 * canon/revisions.md 的 `place`），设定树拖动（author-ui.md 输出 61）在样本上就放不下。所以样本的写入在发布前改成同层不重号：
 * 新建的条目按写入的先后排在同层已有的之后，改已有的条目沿用它存着的顺序（换了上级的照新建排）。
 */

import type {Entry, WriteRequest} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

type Puts = WriteRequest["puts"];

/** 同一层已有条目里最大的顺序；没有时 -1。上级是这次才建的（临时 id）时下面还没有条目。 */
function maxOrder(service: WorldService, parent: string | null): number {
    if (parent !== null && parent.startsWith("tmp:")) return -1;
    let max = -1;
    for (let cursor: string | undefined, first = true; first || cursor !== undefined; first = false) {
        const page = service.tree(parent, cursor, 500);
        if (page === "cursor-stale") throw new Error("条目树的游标过期");
        for (const item of page.items) max = Math.max(max, (service.object({kind: "entry", id: item.id}).object as Entry).order);
        cursor = page.cursor;
    }
    return max;
}

export function uniqueOrders(service: WorldService, puts: Puts): Puts {
    const next = new Map<string | null, number>();
    const take = (parent: string | null): number => {
        const order = next.get(parent) ?? maxOrder(service, parent) + 1;
        next.set(parent, order + 1);
        return order;
    };
    return puts.map((put) => {
        if (put.ref.kind !== "entry" || put.after === null) return put;
        const after = put.after as Entry;
        const existing = put.ref.id.startsWith("tmp:") ? null : (service.object(put.ref).object as Entry | null);
        const order = existing !== null && existing.parent === after.parent ? existing.order : take(after.parent);
        return {...put, after: {...after, order}};
    });
}
