import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {AuthorOutputs, PlotAuthorClient} from "./author";

export function useRelationRows(reads: CanonReads, client: PlotAuthorClient, input: () => {parent?: string; query?: string} | null) {
    return reads.useExternalList<NonNullable<ReturnType<typeof input>>, AuthorOutputs["relationMap"]>(
        "relationMap", input, (args, cursor, limit) => client.call("relationMap", {...args, cursor, limit}), 50,
    );
}
