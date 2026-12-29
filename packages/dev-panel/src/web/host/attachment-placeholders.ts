import {ATTACHMENT_KEY_PATTERN, ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_ANSWER} from "../../core/attachments.js";

/**
 * 评审板作答附图的顺序编号与文本占位符纯函数（Item 206）：
 * - 草稿期为每张有效附图分配单调递增的稳定序号（`seq = 1, 2, 3…`），在输入框光标处立刻插入 `[图 N]`，
 *   并在缩略图卡片上显示对应的 `图 N` 徽标；删除某张图时同步把文本里对应的 `[图 N]` 干净移除，其余未删图的序号
 *   保持稳定避免编辑中途错指；
 * - 提交打包前（`buildAnswerSubmission`）将剩余附件与文本中的 `[图 N]` 一次性连续重排为 `1..k`，确保提交后的
 *   `[图 k]` 与后端按 `1..k` 落盘的 `<answerId>/<k>.<ext>`、只读/历史展示及 `nbdev answers --json` 严格一一对应。
 *
 * 本模块仅依赖无 `node:` 的 `core/attachments.ts`，供前端宿主、零件与评审板页内桥接共用。
 */

const PLACEHOLDER_RE = /\[图 ([1-9][0-9]*)\]/gu;
const TRAILING_PLACEHOLDER_RE = /\[图 [1-9][0-9]*\]$/u;
const LEADING_PLACEHOLDER_RE = /^\[图 [1-9][0-9]*\]/u;
const FALLBACK_KEY_SEQ_RE = /\/([1-9][0-9]*)\.[^/]+$/u;

/** 紧跟在占位符前不需要额外补空格的开括号/引号/中文冒号。 */
const NO_SPACE_AFTER_RE = /[(\[（【「『《“‘：:]$/u;
/** 紧跟在占位符后不需要额外补空格的闭括号/引号/标点。 */
const NO_SPACE_BEFORE_RE = /^[)\]）】」』》”’，。、；！？,.;:!?]/u;
const CLOSING_PUNCT_RE = /^[)\]）】」』》”’，。、；！？,.;:!?]/u;
const OPENING_PUNCT_RE = /[(\[（【「『《“‘：:]$/u;

export function imagePlaceholder(seq: number): string {
    return `[图 ${seq}]`;
}

export function imageBadgeLabel(seq: number): string {
    return `图 ${seq}`;
}

/**
 * 从已提交附件的 `key`（`<answerId>/<序号>.<扩展名>`）解析出 1 基序号；
 * 兼容测试里的简写 key，实在解析不出时才回落到 `fallbackIndex`。
 */
export function attachmentKeySeq(key: string, fallbackIndex?: number): number | null {
    const strict = ATTACHMENT_KEY_PATTERN.exec(key);
    if (strict?.[2]) return Number.parseInt(strict[2], 10);
    const loose = FALLBACK_KEY_SEQ_RE.exec(key);
    if (loose?.[1]) return Number.parseInt(loose[1], 10);
    return fallbackIndex !== undefined && Number.isInteger(fallbackIndex) && fallbackIndex >= 1 ? fallbackIndex : null;
}

/** 上传前在本地挡掉的：不是白名单里的图片、空文件、超过上限。服务端还会按文件头再认一遍。 */
export function localImageProblem(file: Pick<File, "type" | "size">): string | null {
    if (file.type !== "" && !Object.hasOwn(ATTACHMENT_TYPES, file.type)) return "不是 PNG、JPEG、WebP 或 GIF 图片";
    if (file.size === 0) return "是空文件";
    if (file.size > MAX_ATTACHMENT_BYTES) return `超过 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`;
    return null;
}

/** 剪贴板与拖放里的图片文件：有的浏览器粘贴截图时 `files` 为空、只在 `items` 里给文件。 */
export function extractImageFiles(transfer: DataTransfer | null): File[] {
    if (!transfer) return [];
    const files = [...transfer.files];
    if (files.length > 0) return files.filter((file) => file.type.startsWith("image/"));
    return [...transfer.items].flatMap((item) => {
        if (item.kind !== "file" || !item.type.startsWith("image/")) return [];
        const file = item.getAsFile();
        return file ? [file] : [];
    });
}

function isValidSeq(value: unknown): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/**
 * 为草稿里全部附件解析稳定序号：带合法 `seq` 的直接采用；旧版本地草稿没有 `seq` 时按数组顺序分配最小未占正整数。
 */
export function resolveDraftAttachmentSeqs<T extends {seq?: number}>(attachments: readonly T[]): Map<T, number> {
    const result = new Map<T, number>();
    const used = new Set<number>();
    for (const item of attachments) {
        if (isValidSeq(item.seq)) {
            result.set(item, item.seq);
            used.add(item.seq);
        }
    }
    let next = 1;
    for (const item of attachments) {
        if (result.has(item)) continue;
        while (used.has(next)) next += 1;
        result.set(item, next);
        used.add(next);
        next += 1;
    }
    return result;
}

/** 取草稿里某一张附件的稳定序号（1 起）。 */
export function draftAttachmentSeq<T extends {seq?: number}>(attachment: T, all: readonly T[]): number {
    if (isValidSeq(attachment.seq)) return attachment.seq;
    return resolveDraftAttachmentSeqs(all).get(attachment) ?? 1;
}

/**
 * 计算下一张新贴图片应获得的序号：取当前草稿已有附件与正在上传任务中的最大序号 + 1；
 * 两者均为空时归 1，避免删空重贴后从 `图 2` 起跳，同时确保删掉中间某张后新贴不倒退插到旧号之前。
 */
export function nextDraftAttachmentSeq(
    attachments: readonly {seq?: number}[],
    jobs: readonly {state: "uploading" | "failed"; seq?: number | null}[],
): number {
    let maxSeq = 0;
    for (const seq of resolveDraftAttachmentSeqs(attachments).values()) {
        if (seq > maxSeq) maxSeq = seq;
    }
    for (const job of jobs) {
        if (job.state === "uploading" && isValidSeq(job.seq) && job.seq > maxSeq) {
            maxSeq = job.seq;
        }
    }
    return maxSeq + 1;
}

/**
 * 按与 `useAnswerUploads.add` 完全一致的本地规则（种类、空文件、大小、20 张上限）为一批文件预先分配草稿序号：
 * 通过本地校验的文件依次拿到单调递增的 `seq`，本地拦截的返回 `null`（不插入占位符，仅由上传列表报错）。
 */
export function planAttachmentSeqs(
    attachments: readonly {seq?: number}[],
    jobs: readonly {state: "uploading" | "failed"; seq?: number | null}[],
    files: readonly Pick<File, "type" | "size">[],
): Array<number | null> {
    let room = MAX_ATTACHMENTS_PER_ANSWER - attachments.length - jobs.filter((job) => job.state === "uploading").length;
    let nextSeq = nextDraftAttachmentSeq(attachments, jobs);
    return files.map((file) => {
        const problem = localImageProblem(file) ?? (room <= 0 ? `一份答复最多 ${MAX_ATTACHMENTS_PER_ANSWER} 张图片` : null);
        if (problem !== null) return null;
        room -= 1;
        const allocated = nextSeq;
        nextSeq += 1;
        return allocated;
    });
}

/** 按序号升序稳定排序，将无序号条目（例如失败任务）留在末尾。 */
export function sortByAttachmentSeq<T extends {seq?: number | null}>(items: readonly T[]): T[] {
    return items
        .map((item, index) => ({item, index, seq: isValidSeq(item.seq) ? item.seq : Number.POSITIVE_INFINITY}))
        .sort((left, right) => (left.seq !== right.seq ? left.seq - right.seq : left.index - right.index))
        .map((entry) => entry.item);
}

/**
 * 在文本指定光标选区（`selectionStart..selectionEnd`，默认末尾）插入一个或多个 `[图 N]` 占位符：
 * - 连贴多张（`[图 1][图 2]`）紧邻拼接，不插多余空格；
 * - 与前后紧邻的普通非空白文字之间按需补单空格（邻接开/闭标点或空白时不补），
 * - 返回更新后的文本与紧贴占位符末尾的新光标位置 `caret`，便于保持焦点继续打字或连贴。
 */
export function insertImagePlaceholders(
    text: string,
    seqs: readonly number[],
    selectionStart?: number | null,
    selectionEnd?: number | null,
): {text: string; caret: number} {
    const valid = seqs.filter(isValidSeq);
    if (valid.length === 0) {
        const pos = selectionEnd ?? selectionStart ?? text.length;
        const clamped = Math.max(0, Math.min(text.length, pos));
        return {text, caret: clamped};
    }
    const rawStart = selectionStart ?? text.length;
    const rawEnd = selectionEnd ?? rawStart;
    const start = Math.max(0, Math.min(text.length, Math.min(rawStart, rawEnd)));
    const end = Math.max(start, Math.min(text.length, Math.max(rawStart, rawEnd)));

    const before = text.slice(0, start);
    const after = text.slice(end);
    const tokens = valid.map(imagePlaceholder).join("");

    const needLeadingSpace = before.length > 0
        && !/\s$/u.test(before)
        && !TRAILING_PLACEHOLDER_RE.test(before)
        && !NO_SPACE_AFTER_RE.test(before);
    const needTrailingSpace = after.length > 0
        && !/^\s/u.test(after)
        && !LEADING_PLACEHOLDER_RE.test(after)
        && !NO_SPACE_BEFORE_RE.test(after);

    const lead = needLeadingSpace ? " " : "";
    const trail = needTrailingSpace ? " " : "";
    const nextText = `${before}${lead}${tokens}${trail}${after}`;
    // 光标落在占位符本体之后（不越过给后文补出的分隔空格），方便紧接着连贴形成 `[图 1][图 2]` 或继续打字。
    const caret = before.length + lead.length + tokens.length;
    return {text: nextText, caret};
}

/**
 * 从文本里干净移除所有 `[图 <seq>]` 占位符：
 * - 单独成行时连同该行换行一并移除，不留多余空行；
 * - 行首/行尾时移除紧邻多余空格；
 * - 夹在行内文字之间时将两侧空格合并为单空格（邻接标点或相邻 `[图 M]` 时不破坏格式）。
 */
export function removeImagePlaceholder(text: string, seq: number): string {
    if (!isValidSeq(seq)) return text;
    const token = imagePlaceholder(seq);
    if (!text.includes(token)) return text;

    let result = text;
    // 从右往左逐处移除，避免前一次切片改动后续索引。
    let searchFrom = result.length;
    while (true) {
        const mStart = result.lastIndexOf(token, searchFrom);
        if (mStart < 0) break;
        const mEnd = mStart + token.length;

        let ls = mStart;
        while (ls > 0 && (result[ls - 1] === " " || result[ls - 1] === "\t")) ls -= 1;
        let re = mEnd;
        while (re < result.length && (result[re] === " " || result[re] === "\t")) re += 1;

        const chBefore = ls > 0 ? result[ls - 1] : undefined;
        const chAfter = re < result.length ? result[re] : undefined;
        const atLineStart = chBefore === undefined || chBefore === "\n";
        const atLineEnd = chAfter === undefined || chAfter === "\n";

        if (atLineStart && atLineEnd) {
            // 整行只有这个占位符（含可能的空白）。
            if (chBefore === "\n" && chAfter === "\n") {
                if (ls >= 2 && result[ls - 2] === "\n" && result[re + 1] === "\n") {
                    result = result.slice(0, ls) + result.slice(re + 2);
                } else {
                    result = result.slice(0, ls) + result.slice(re + 1);
                }
                searchFrom = ls - 1;
            } else if (chBefore === "\n" && chAfter === undefined) {
                result = result.slice(0, ls - 1);
                searchFrom = ls - 2;
            } else if (chBefore === undefined && chAfter === "\n") {
                result = result.slice(re + 1);
                searchFrom = -1;
            } else {
                result = "";
                searchFrom = -1;
            }
        } else if (atLineStart) {
            result = result.slice(0, ls) + result.slice(re);
            searchFrom = ls - 1;
        } else if (atLineEnd) {
            result = result.slice(0, ls) + result.slice(re);
            searchFrom = ls - 1;
        } else {
            const leftSpaces = mStart - ls;
            const rightSpaces = re - mEnd;
            if (leftSpaces > 0 && rightSpaces > 0) {
                const replacement = chAfter !== undefined && CLOSING_PUNCT_RE.test(chAfter) ? "" : " ";
                result = result.slice(0, ls) + replacement + result.slice(re);
                searchFrom = ls - 1;
            } else if (leftSpaces > 0) {
                if (chAfter === "[") {
                    // 例如 `请看 [图 1][图 2]` 删去图 1 -> 保留图 2 前的空格：`请看 [图 2]`。
                    result = result.slice(0, mStart) + result.slice(mEnd);
                    searchFrom = mStart - 1;
                } else if (chAfter !== undefined && CLOSING_PUNCT_RE.test(chAfter)) {
                    // 例如 `请看 [图 1]，继续` 删去图 1 -> `请看，继续`。
                    result = result.slice(0, ls) + result.slice(mEnd);
                    searchFrom = ls - 1;
                } else {
                    result = result.slice(0, ls) + " " + result.slice(mEnd);
                    searchFrom = ls - 1;
                }
            } else if (rightSpaces > 0) {
                if (chBefore === "]") {
                    // 例如 `[图 1][图 2] 问题` 删去图 2 -> 保留后面的空格：`[图 1] 问题`。
                    result = result.slice(0, mStart) + result.slice(mEnd);
                    searchFrom = mStart - 1;
                } else if (chBefore !== undefined && OPENING_PUNCT_RE.test(chBefore)) {
                    result = result.slice(0, mStart) + result.slice(re);
                    searchFrom = mStart - 1;
                } else {
                    result = result.slice(0, mStart) + result.slice(mEnd);
                    searchFrom = mStart - 1;
                }
            } else {
                result = result.slice(0, mStart) + result.slice(mEnd);
                searchFrom = mStart - 1;
            }
        }
        if (searchFrom < 0) break;
    }
    return result;
}

/**
 * 提交打包前一次性将文本里的 `[图 oldSeq]` 重排映射为 `[图 newSeq]`；
 * 单遍正则替换，避免 `2 -> 1` 与 `3 -> 2` 串改；不在映射表中的手写文本保持原样。
 */
export function remapImagePlaceholders(text: string, seqMap: ReadonlyMap<number, number>): string {
    if (seqMap.size === 0 || !text.includes("[图 ")) return text;
    return text.replace(PLACEHOLDER_RE, (match, rawSeq: string) => {
        const oldSeq = Number.parseInt(rawSeq, 10);
        const nextSeq = seqMap.get(oldSeq);
        return nextSeq === undefined ? match : imagePlaceholder(nextSeq);
    });
}
