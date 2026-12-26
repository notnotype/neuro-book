/**
 * 导入的暂存（docs/specs/roleplay/trial.md 输出 1、“状态与转换”）：读完、清洗完的卡只在内存里等确认，10 分钟、至多 3 份，确认才写盘。
 */

import {randomUUID} from "node:crypto";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {readCard} from "@notnotype/nb-tavern-card";
import type {CardFrontendManifest, CardReport, CardResult, TavernCard} from "@notnotype/nb-tavern-card";

import type {CardFrontendPreview, ImportAnswer, ImportPreview} from "../shared/contracts";
import {usableScripts} from "./rules";
import {excerptOf} from "./tree";

export const IMPORT_TTL_MS = 10 * 60_000;
export const IMPORTS_MAX = 3;
const ENTRY_NAMES_MAX = 200;
const SAMPLE_MAX = 400;

export interface PendingImport {
    readonly bytes: Uint8Array;
    readonly fileName: string;
    readonly card: TavernCard;
    readonly removed: number;
    readonly expires: number;
}

/** 读一张卡，再把这里的引擎跑不了的正则归到“没有带进来”里。 */
export function readChecked(bytes: Uint8Array, fileName: string): CardResult {
    const result = readCard(bytes, fileName);
    if (!result.ok || result.card.regexScripts === undefined) return result;
    const {regexScripts, ...card} = result.card;
    const {usable, failed} = usableScripts(regexScripts);
    return {ok: true, card: usable.length === 0 ? card : {...card, regexScripts: usable}, report: {...result.report, regexSkipped: [...result.report.regexSkipped, ...failed]}};
}

/** 报告里的原文样例截短：它们只给人认，整段可能有几十万字。 */
export const trimmed = (report: CardReport): CardReport => ({
    ...report,
    removed: report.removed.map((group) => ({...group, samples: group.samples.map((sample) => sample.slice(0, SAMPLE_MAX))})),
    sample: report.sample === null ? null : {removed: report.sample.removed.slice(0, SAMPLE_MAX), kept: report.sample.kept.slice(0, SAMPLE_MAX)},
});

const previewOf = ({title, capabilities, stCompatDetected, strippedLinks, strippedScripts, remoteInScripts, assets}: CardFrontendManifest): CardFrontendPreview => ({title, capabilities, stCompatDetected, strippedLinks, strippedScripts, remoteInScripts, assets: assets.length});

export class PendingImports {
    readonly #items = new Map<string, PendingImport>();

    constructor(readonly clock: RuntimeClock) {}

    read(bytes: Uint8Array, fileName: string): ImportAnswer {
        const result = readChecked(bytes, fileName);
        if (!result.ok) return result;
        const {card, report} = result;
        this.#sweep();
        // 满了去掉最早的一份：它多半是用户放弃了的。
        while (this.#items.size >= IMPORTS_MAX) this.#items.delete(this.#items.keys().next().value!);
        const token = randomUUID();
        this.#items.set(token, {bytes, fileName, card, removed: report.removed.reduce((sum, group) => sum + group.count, 0), expires: this.clock.now() + IMPORT_TTL_MS});
        const preview: ImportPreview = {
            token,
            fileName,
            spec: card.spec,
            cover: card.format === "png",
            name: card.name,
            creator: card.creator,
            version: card.version,
            tags: card.tags,
            chars: {description: card.description.length, personality: card.personality.length, scenario: card.scenario.length, examples: card.examples.length, instructions: card.instructions.length},
            openings: card.openings.map((opening) => ({title: opening.title, excerpt: excerptOf(opening.text, 80)})),
            entries: card.entries.length,
            entryNames: card.entries.slice(0, ENTRY_NAMES_MAX).map((entry) => entry.name),
            variables: (card.variables ?? []).map(({label, initial}) => ({label, initial: String(initial)})),
            frontend: card.frontend === undefined ? null : previewOf(card.frontend),
            regexRules: [...new Set((card.regexScripts ?? []).map((script) => script.name))],
            report: trimmed(report),
        };
        return {ok: true, preview};
    }

    take(token: string): PendingImport | null {
        this.#sweep();
        const item = this.#items.get(token) ?? null;
        this.#items.delete(token);
        return item;
    }

    /** 写盘失败时放回去，用户能再确认一次。 */
    putBack(token: string, item: PendingImport): void {
        this.#items.set(token, item);
    }

    #sweep(): void {
        const now = this.clock.now();
        for (const [token, item] of this.#items) if (item.expires <= now) this.#items.delete(token);
    }
}
