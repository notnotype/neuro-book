/**
 * 一局的段树：当前走向、并列的几段、各走向的末尾（docs/specs/roleplay/trial.md 的“术语与参与者”“状态与转换”）。纯函数。
 */

import type {Game, GameNode} from "./store";

const byId = (game: Game): Map<string, GameNode> => new Map(game.nodes.map((node) => [node.id, node]));

/** 从最早一段到 `id` 的一条路；`id` 为 null 时是空的。 */
export function pathTo(game: Game, id: string | null): GameNode[] {
    const nodes = byId(game);
    const path: GameNode[] = [];
    for (let at = id === null ? undefined : nodes.get(id); at !== undefined; at = at.parent === null ? undefined : nodes.get(at.parent)) path.push(at);
    return path.reverse();
}

export function siblingsOf(game: Game, node: GameNode): GameNode[] {
    return game.nodes.filter((other) => other.parent === node.parent);
}

/** 那一支最近演到的末尾：`nodes` 按生成的先后，所以最后一个后代就是最近的，而最近生成的一段没有后代。 */
export function latestLeaf(game: Game, id: string): string {
    const inside = new Set([id]);
    let last = id;
    for (const node of game.nodes) {
        if (node.parent !== null && inside.has(node.parent)) {
            inside.add(node.id);
            last = node.id;
        }
    }
    return last;
}

/** 各走向的末尾，新的在前。 */
export function leaves(game: Game): GameNode[] {
    const parents = new Set(game.nodes.map((node) => node.parent));
    return game.nodes.filter((node) => !parents.has(node.id)).reverse();
}

export const roundsOf = (path: readonly GameNode[]): number => path.filter((node) => node.kind === "host").length;

export function excerptOf(text: string, max = 48): string {
    const line = text.replace(/\s+/gu, " ").trim();
    const letters = [...line.slice(0, max * 2 + 2)];
    return letters.length <= max ? letters.join("") : `${letters.slice(0, max).join("")}…`;
}
