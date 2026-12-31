/**
 * 每一章对过几次、对出了什么，与跟着正文走要的来历（`<stateRoot>/writing/matches.sqlite`，docs/specs/writing/record.md 输出 5、6）。写进世界
 * 之前先记下打算写的，写成了再补上修订：正好断电时，重跑认得出那次写入写的是什么。
 */

import type {Known, Matched, PastText} from "nbook/plugins/plot/shared/contracts";

import type {ChapterMatch, MatchResult} from "../shared/match";
import {LazyDatabase} from "./database";

/** 一章留这么多次。 */
const KEPT = 20;
/** 一章的来历最多留这么多份、合计这么多字：随每次跟随整份交给作品那边，一条消息装得下。 */
const PAST_KEPT = 8;
const PAST_CHARS = 200_000;
const TABLES = [
    `CREATE TABLE IF NOT EXISTS writing_matches (
        run_id TEXT PRIMARY KEY,
        project TEXT NOT NULL,
        chapter TEXT NOT NULL,
        at_ms INTEGER NOT NULL,
        match_json TEXT NOT NULL
    )`,
    "CREATE INDEX IF NOT EXISTS writing_matches_chapter ON writing_matches (project, chapter, at_ms)",
    "CREATE TABLE IF NOT EXISTS writing_match_trails (project TEXT NOT NULL, chapter TEXT NOT NULL, trail_json TEXT NOT NULL, PRIMARY KEY (project, chapter))",
];

export interface StoredMatch extends ChapterMatch, Omit<MatchResult, "matched" | "undone"> {
    readonly project: string;
    readonly matched: readonly Matched[];
    /** 假：打算写，还不知道写没写成。 */
    readonly landed: boolean;
}

/** 一章跟到了哪：早先几份全文（早的在前）、记着的每一句，与这一章的文件最近一次在哪。 */
export interface ChapterTrail {
    /** `passing`：记着的原句在下一份里要是都没变，下一份顶掉它就行；变过的留着，撤回以后从它接着认。 */
    readonly past: readonly (PastText & {readonly passing: boolean})[];
    readonly known: readonly Known[];
    readonly path: string | null;
}
const NO_TRAIL: ChapterTrail = {past: [], known: [], path: null};

/** 又跟到了一份全文；`changed` 是记着的原句跟着它变了。 */
export function withText(trail: ChapterTrail, text: string, at: number, changed: boolean): ChapterTrail {
    const last = trail.past.at(-1);
    if (last?.text === text) return trail;
    const before = last?.passing !== true ? trail.past : changed ? [...trail.past.slice(0, -1), {...last, passing: false}] : trail.past.slice(0, -1);
    const past = [...before, {at, text, passing: true}].slice(-PAST_KEPT);
    while (past.length > 1 && past.reduce((sum, item) => sum + item.text.length, 0) > PAST_CHARS) past.shift();
    return {...trail, past};
}

interface Row {
    readonly match_json: string;
}
const parse = (row: Row): StoredMatch => JSON.parse(row.match_json) as StoredMatch;

export class MatchStore {
    /** 没有状态根时只存在内存里。 */
    readonly #memory: StoredMatch[] = [];
    readonly #trails = new Map<string, ChapterTrail>();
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

    trail(project: string, chapter: string): ChapterTrail {
        const db = this.#db.toRead();
        if (db === null) return this.#trails.get(`${project}\n${chapter}`) ?? NO_TRAIL;
        const row = db.query<{readonly trail_json: string}, [string, string]>("SELECT trail_json FROM writing_match_trails WHERE project = ? AND chapter = ?").get(project, chapter);
        return row === null ? NO_TRAIL : JSON.parse(row.trail_json) as ChapterTrail;
    }

    saveTrail(project: string, chapter: string, trail: ChapterTrail): void {
        const db = this.#db.toWrite();
        if (db === null) this.#trails.set(`${project}\n${chapter}`, trail);
        else db.run("INSERT OR REPLACE INTO writing_match_trails (project, chapter, trail_json) VALUES (?, ?, ?)", [project, chapter, JSON.stringify(trail)]);
    }

    /** 有作者退掉的句子的几章。 */
    refusedChapters(project: string): readonly string[] {
        const db = this.#db.toRead();
        const all: readonly (readonly [string, ChapterTrail])[] = db === null
            ? [...this.#trails].flatMap(([key, trail]) => (key.startsWith(`${project}\n`) ? [[key.slice(project.length + 1), trail] as const] : []))
            : db.query<{readonly chapter: string; readonly trail_json: string}, [string]>("SELECT chapter, trail_json FROM writing_match_trails WHERE project = ?").all(project).map((row) => [row.chapter, JSON.parse(row.trail_json) as ChapterTrail] as const);
        return all.filter(([, trail]) => trail.known.some((item) => item.refused)).map(([chapter]) => chapter);
    }

    close(): void {
        this.#db.close();
    }
}
