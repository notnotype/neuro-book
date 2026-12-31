/**
 * 每一章对过几次、对出了什么（`<stateRoot>/writing/matches.sqlite`，docs/specs/writing/record.md 输出 6）。写进世界之前先记下打算写的，写成了
 * 再补上修订：正好断电时，重跑认得出那次写入写的是什么。
 */

import type {Matched} from "nbook/plugins/plot/shared/contracts";

import type {ChapterMatch, MatchResult} from "../shared/match";
import {LazyDatabase} from "./database";

/** 一章留这么多次：够认出“作者退掉过的同一句”。 */
const KEPT = 20;
const TABLES = [
    `CREATE TABLE IF NOT EXISTS writing_matches (
        run_id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        chapter TEXT NOT NULL,
        at_ms INTEGER NOT NULL,
        match_json TEXT NOT NULL
    )`,
    "CREATE INDEX IF NOT EXISTS writing_matches_chapter ON writing_matches (project, chapter, at_ms)",
];

export interface StoredMatch extends ChapterMatch, Omit<MatchResult, "matched" | "undone"> {
    readonly project: string;
    readonly matched: readonly Matched[];
    /** 假：打算写，还不知道写没写成。 */
    readonly landed: boolean;
}

interface Row {
    readonly match_json: string;
}
const parse = (row: Row): StoredMatch => JSON.parse(row.match_json) as StoredMatch;

export class MatchStore {
    /** 没有状态根时只存在内存里。 */
    readonly #memory: StoredMatch[] = [];
    readonly #db: LazyDatabase;

    constructor(path: string | null) {
        this.#db = new LazyDatabase(path, TABLES);
    }

    save(match: StoredMatch): void {
        const db = this.#db.toWrite();
        if (db === null) {
            const at = this.#memory.findIndex((item) => item.run === match.run);
            if (at < 0) this.#memory.push(match);
            else this.#memory[at] = match;
            return;
        }
        db.transaction(() => {
            db.run("INSERT OR REPLACE INTO writing_matches (run_id, project, chapter, at_ms, match_json) VALUES (?, ?, ?, ?, ?)", [match.run, match.project, match.chapter, match.at, JSON.stringify(match)]);
            db.run("DELETE FROM writing_matches WHERE project = ? AND chapter = ? AND run_id NOT IN (SELECT run_id FROM writing_matches WHERE project = ? AND chapter = ? ORDER BY at_ms DESC, rowid DESC LIMIT ?)", [match.project, match.chapter, match.project, match.chapter, KEPT]);
        }).immediate();
    }

    get(run: string): StoredMatch | null {
        const db = this.#db.toRead();
        if (db === null) return this.#memory.find((item) => item.run === run) ?? null;
        const row = db.query<Row, [string]>("SELECT match_json FROM writing_matches WHERE run_id = ?").get(run);
        return row === null ? null : parse(row);
    }

    /** 这一章对完了的几次，早的在前。 */
    of(project: string, chapter: string): readonly StoredMatch[] {
        const db = this.#db.toRead();
        const all = db === null
            ? this.#memory.filter((item) => item.project === project && item.chapter === chapter)
            : db.query<Row, [string, string]>("SELECT match_json FROM writing_matches WHERE project = ? AND chapter = ? ORDER BY at_ms, rowid").all(project, chapter).map(parse);
        return all.filter((item) => item.landed);
    }

    /** 哪几次写成了这些修订。 */
    byRevision(project: string, chapter: string, revisions: readonly string[]): readonly StoredMatch[] {
        return this.of(project, chapter).filter((item) => item.revision !== null && revisions.includes(item.revision));
    }

    close(): void {
        this.#db.close();
    }
}
