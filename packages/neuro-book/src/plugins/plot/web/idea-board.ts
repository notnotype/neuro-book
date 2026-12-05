import {Type} from "typebox";
import type {Static} from "typebox";
import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";
import {createProjectDraft} from "./project-draft";

const card = Type.Object({
    id: Type.String({minLength: 1}), text: Type.String(), x: Type.Number(), y: Type.Number(),
    chapters: Type.Array(Type.String(), {uniqueItems: true}),
}, {additionalProperties: false});
const link = Type.Object({
    from: Type.String(), to: Type.String(), kind: Type.Union([Type.Literal("related"), Type.Literal("causes")]),
}, {additionalProperties: false});
const schema = Type.Object({cards: Type.Array(card), links: Type.Array(link)});
const record = defineRecord({key: "idea-board", scope: "project", locality: "shared", version: 1, maxBytes: 1024 * 1024, schema});
export type IdeaCard = Static<typeof card>;
export type IdeaLink = Static<typeof link>;
export type Board = Static<typeof schema>;
const empty = (): Board => ({cards: [], links: []});

function validGraph(board: Board): boolean {
    const ids = new Set(board.cards.map(item => item.id));
    const pairs = new Set(board.links.map(edge => JSON.stringify([edge.from, edge.to])));
    return ids.size === board.cards.length && pairs.size === board.links.length &&
        board.links.every(edge => edge.from !== edge.to && ids.has(edge.from) && ids.has(edge.to));
}

export function createIdeaBoard(storage: StorageService) {
    return createProjectDraft(storage, record, empty, validGraph);
}
export type IdeaBoard = ReturnType<typeof createIdeaBoard>;
