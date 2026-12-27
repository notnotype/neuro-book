/**
 * 扫榜立项开书的双轨创作便签初始化段（docs/specs/radar/dashboard-ui.md 输出 10）：
 *
 * `nbook.radar` 自身绝不在浏览或采集期间直接读写任何已打开作品的 `.nbook/` 目录；
 * 仅当作者在立项开书交接确认后发起标准原子新建作品（`nbook.projects` 的 `create` 管线）时，
 * 由本 `projects.template-sections` 初始化段在新建目录事务中写出：
 * - `.nbook/writing/notes-private.json`（0 Token 物理隔离，保存对标母本书名、链接、热度基线与切片引用）；
 * - `.nbook/writing/notes-ai.json`（仅保存作者显式勾选且经服务端二次核验剥离全部对标竞品书名的纯创作原则）。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Type} from "typebox";
import {Value} from "typebox/value";

import {PROJECT_TEMPLATE_SECTIONS_POINT} from "nbook/plugins/projects/shared/contracts";
import type {SectionContext, SectionImplementation} from "nbook/plugins/projects/shared/contracts";

import {RADAR_GENESIS_NOTES_SECTION_ID} from "../shared/contracts";

const GenesisNotesPayloadSchema = Type.Object({
    privateNotes: Type.Array(Type.Object({
        scope: Type.Literal("book"),
        title: Type.String({maxLength: 240}),
        content: Type.String({maxLength: 8000}),
        sliceIds: Type.Array(Type.String({maxLength: 160}), {maxItems: 32}),
    }, {additionalProperties: false}), {maxItems: 16}),
    aiNotes: Type.Array(Type.Object({
        scope: Type.Literal("book"),
        principle: Type.String({maxLength: 500}),
    }, {additionalProperties: false}), {maxItems: 16}),
    forbiddenCompetitorTitles: Type.Optional(Type.Array(Type.String({maxLength: 240}), {maxItems: 32})),
}, {additionalProperties: false});

function scrubCompetitorNames(text: string, forbiddenTitles: readonly string[]): string {
    let cleaned = text.replace(/《[^》]+》/gu, "该类作品");
    for (const title of forbiddenTitles) {
        const trimmed = title.trim();
        if (trimmed !== "") {
            cleaned = cleaned.split(trimmed).join("对标作品");
        }
    }
    return cleaned.trim();
}

async function writeGenesisNotes(context: SectionContext): Promise<void> {
    context.signal?.throwIfAborted();
    const raw = context.options.payloadJson;
    if (typeof raw !== "string" || raw.trim() === "") {
        throw new Error("genesis-notes section requires non-empty string option 'payloadJson'");
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch (err) {
        throw new Error(`genesis-notes payloadJson is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!Value.Check(GenesisNotesPayloadSchema, parsed)) {
        throw new Error("genesis-notes payloadJson failed schema validation");
    }

    const forbidden = parsed.forbiddenCompetitorTitles ?? [];
    const writingDir = join(context.root, ".nbook", "writing");
    await mkdir(writingDir, {recursive: true});

    const nowIso = new Date().toISOString();
    const privateDoc = {
        schema: "nbook.writing-notes-private/v1",
        updatedAt: nowIso,
        items: parsed.privateNotes.map((item, idx) => ({
            id: `priv_${String(idx + 1)}`,
            scope: item.scope,
            title: item.title,
            content: item.content,
            sliceIds: item.sliceIds,
            createdAt: nowIso,
        })),
    };

    const sanitizedAiItems = parsed.aiNotes
        .map((item) => scrubCompetitorNames(item.principle, forbidden))
        .filter((p) => p.length > 0)
        .map((principle, idx) => ({
            id: `ai_${String(idx + 1)}`,
            scope: "book" as const,
            principle,
            createdAt: nowIso,
        }));

    const aiDoc = {
        schema: "nbook.writing-notes-ai/v1",
        updatedAt: nowIso,
        items: sanitizedAiItems,
    };

    context.signal?.throwIfAborted();
    await writeFile(join(writingDir, "notes-private.json"), `${JSON.stringify(privateDoc, null, 2)}\n`, "utf8");
    await writeFile(join(writingDir, "notes-ai.json"), `${JSON.stringify(aiDoc, null, 2)}\n`, "utf8");
}

export const RADAR_TEMPLATE_SECTION_CONTRIBUTIONS = [
    {
        capability: PROJECT_TEMPLATE_SECTIONS_POINT,
        id: RADAR_GENESIS_NOTES_SECTION_ID,
        declaration: {
            description: "Initialize isolated .nbook/writing/notes-private.json and competitor-free notes-ai.json from Rank Radar market handoff",
        },
    },
] as const;

export const radarTemplateSections: Readonly<Record<string, SectionImplementation>> = {
    [RADAR_GENESIS_NOTES_SECTION_ID]: {run: writeGenesisNotes},
};
