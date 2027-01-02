/** 一个条目此刻最容易写错的一条（`entryCautionsKey`）的登记处：只认最后登记的一个来源，没有来源时不写。 */

import type {EntryCautions, EntryCautionSource} from "../shared/contracts";

export interface EntryCautionRegistry extends EntryCautions, EntryCautionSource {}

export function createEntryCautions(): EntryCautionRegistry {
    let source: EntryCautionSource | null = null;
    return {
        caution: async (entry, position) => (await source?.caution(entry, position)) ?? null,
        register: (next) => {
            source = next;
            return () => {
                if (source === next) source = null;
            };
        },
    };
}
