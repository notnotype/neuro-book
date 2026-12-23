/**
 * 每个条目牵着几条伏笔（canon 的 `entryForeshadowsKey`）：图鉴墙与设定筛选读它。数据是作者账本的全表，经窗口的读取层读，世界变了
 * 自己重读；第一次有人要时才开始。
 */

import {computed, effectScope, shallowRef, watch} from "vue";

import type {EntryForeshadowSource} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorLedgerRow} from "../core/author/ledger";
import type {PlotAuthorClient} from "./author";

const PAGE = 200;

/** 一条伏笔牵着的条目：敏感物件、一般关联的设定、写在条目上的节点；同一条伏笔只算一次。放弃了的不算。 */
export function countForeshadows(rows: readonly Pick<AuthorLedgerRow, "id" | "dropped" | "objects" | "related" | "nodes">[]): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const row of rows) {
        if (row.dropped) continue;
        const linked = new Set([...row.objects, ...row.related.map((item) => item.id), ...row.nodes.filter((node) => node.ownerKind === "entry").map((node) => node.ownerId)]);
        // 伏笔自己也是条目，揭晓节点写在它身上：不算牵着自己。
        linked.delete(row.id);
        for (const id of linked) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
}

export function entryForeshadowSource(reads: CanonReads, client: Pick<PlotAuthorClient, "call">): EntryForeshadowSource & {dispose(): void} {
    const scope = effectScope(true);
    const wanted = shallowRef(false);
    const counts = scope.run(() => {
        const position = reads.usePosition(() => "");
        const list = reads.useExternalList("entryForeshadows", () => (wanted.value && position.value !== null ? {position: position.value.position} : null), (input, cursor, limit) => client.call("ledger", {...input, mode: "planned", segment: "all", limit, ...(cursor === undefined ? {} : {cursor})}), PAGE);
        watch(() => list.state.value, (state) => {
            if (state !== null && state.more && !state.loading && state.error === null) list.more();
        }, {immediate: true});
        let last: ReadonlyMap<string, number> | null = null;
        return computed(() => {
            const state = list.state.value;
            if (state !== null && state.data !== undefined && !state.more) last = countForeshadows(state.items);
            return last;
        });
    })!;
    return {
        counts: () => counts.value,
        want: () => {
            wanted.value = true;
        },
        dispose: () => scope.stop(),
    };
}
