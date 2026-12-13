import type {Database} from "bun:sqlite";

/** 别的连接每提交一次就变；本连接自己的提交不动它。 */
export const dataVersion = (db: Database): number => db.query<{data_version: number}, []>(`PRAGMA data_version`).get()!.data_version;

/** 别的连接提交过（`others`）或本连接改过行（`total_changes`）就变。 */
export function changeToken(db: Database, others: number): string {
    const changes = db.query<{changes: number}, []>(`SELECT total_changes() AS changes`).get()!.changes;
    return `${String(others)}:${String(changes)}`;
}
