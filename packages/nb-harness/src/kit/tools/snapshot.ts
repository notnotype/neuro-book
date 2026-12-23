/**
 * 行锚快照的共用（docs/specs/agent/builtin-tools.md）：同一会话的 `read`、`write`、`edit` 与压缩后的放回认同一份快照。
 */

import {createHash} from "node:crypto";

import {EditStore} from "@oh-my-pi/pi-natives";

const digest = (content: Uint8Array | string): string => createHash("sha256").update(content).digest("hex");

/**
 * 这个会话上一次见到的各文件的全文（builtin-tools.md 输出 9），按真实路径记，只存摘要。不用 `EditStore` 的最新快照代替：`edit` 改了一个
 * 会话没见过全貌的文件之后，引擎也会登记改完的全文，照它判就会放行一次把别处的改动整份盖掉的 `write`。
 */
export class SeenFiles {
    readonly #byPath = new Map<string, string>();

    /** 会话见到了 `path` 此刻的内容。文字按 UTF-8 算，与它的字节得到同一个摘要。 */
    saw(path: string, content: Uint8Array | string): void {
        this.#byPath.set(path, digest(content));
    }

    has(path: string): boolean {
        return this.#byPath.has(path);
    }

    /** 上一次见到的就是 `content`；没见过为 false。 */
    matches(path: string, content: Uint8Array | string): boolean {
        return this.#byPath.get(path) === digest(content);
    }
}

/** 一个会话的 `read`、`write`、`edit` 共用的一份。 */
export interface SessionEdits {
    readonly store: EditStore;
    readonly seen: SeenFiles;
}

/**
 * 同一会话的 `read`、`write`、`edit` 共用一份快照：`read` 给的行锚 `edit` 要认得。每个工具的实现是分开建的（每个会话每个工具一个），
 * 所以按会话引用计数；工具都释放后清掉。
 */
export class SessionEditStores {
    readonly #held = new Map<string, SessionEdits & {holders: number}>();

    acquire(sessionId: string): SessionEdits & {release(): void} {
        let entry = this.#held.get(sessionId);
        if (entry === undefined) this.#held.set(sessionId, (entry = {store: new EditStore(), seen: new SeenFiles(), holders: 0}));
        entry.holders += 1;
        const held = entry;
        let released = false;
        return {
            store: held.store,
            seen: held.seen,
            release: () => {
                if (released) return;
                released = true;
                held.holders -= 1;
                if (held.holders === 0 && this.#held.get(sessionId) === held) this.#held.delete(sessionId);
            },
        };
    }
}
