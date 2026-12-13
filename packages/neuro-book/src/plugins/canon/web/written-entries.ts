/**
 * 写设定结果行里“新建了哪些条目”：名字与种类取自调用的参数，条目 id 取自结果的 `details.ids`（新建的代号到 id，docs/specs/canon/agent-tools.md
 * 输出 11）；不向 canon 查（行要在世界变了之后仍然画得出来）。`details.project` 是被写的那本书的项目 id（输出 29），与窗口绑定的书比较，
 * 相同才可点。
 */

export interface WrittenEntry {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
}

export interface WrittenResult {
    /** 新建的条目，按参数里的先后；对不上 id 的（结果里没有）不列。 */
    readonly created: readonly WrittenEntry[];
    /** 修订 id；没有时为 `null`。 */
    readonly revision: string | null;
    /** 被写的书的项目 id；旧的记录里没有为 `null`。 */
    readonly project: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/**
 * 新建项的代号：模型写了 `key` 就是它，没写是“#第几项”（`agent-core.ts` 的 `translate`）；结果里的键是“tmp:代号”，也兼容不带前缀的。
 */
const idOf = (ids: Record<string, unknown>, key: string): string | null => text(ids[`tmp:${key}`]) ?? text(ids[key]);

export function writtenResult(args: unknown, details: unknown): WrittenResult {
    const record = isRecord(details) ? details : {};
    const ids = isRecord(record.ids) ? record.ids : {};
    const edits = isRecord(args) && Array.isArray(args.edits) ? args.edits : [];
    const created: WrittenEntry[] = [];
    edits.forEach((edit, index) => {
        if (!isRecord(edit) || edit.op !== "create") return;
        const name = text(edit.name);
        const kind = text(edit.kind);
        const id = idOf(ids, typeof edit.key === "string" ? edit.key : `#${String(index + 1)}`);
        if (name !== null && kind !== null && id !== null) created.push({id, name, kind});
    });
    return {created, revision: text(record.revision), project: text(record.project)};
}
