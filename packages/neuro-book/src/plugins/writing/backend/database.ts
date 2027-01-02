/** 写作插件在状态根下的小库：第一次写才建文件，读的时候文件还没有就当是空的。 */

import {Database} from "bun:sqlite";
import {existsSync, mkdirSync} from "node:fs";
import {dirname} from "node:path";

const BUSY_TIMEOUT_MS = 5000;

export class LazyDatabase {
    #db: Database | null = null;

    /** `path` 为 null 是没有状态根：两种都交回 null，调用方只记在内存里。 */
    constructor(private readonly path: string | null, private readonly tables: readonly string[]) {}

    toRead(): Database | null {
        return this.#db ?? (this.path !== null && existsSync(this.path) ? this.toWrite() : null);
    }

    toWrite(): Database | null {
        if (this.path === null) return null;
        if (this.#db !== null) return this.#db;
        mkdirSync(dirname(this.path), {recursive: true});
        const db = new Database(this.path, {create: true, strict: true});
        db.run(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
        db.run("PRAGMA journal_mode = WAL");
        for (const table of this.tables) db.run(table);
        this.#db = db;
        return db;
    }

    close(): void {
        this.#db?.close();
        this.#db = null;
    }
}
