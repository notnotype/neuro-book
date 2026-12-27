/**
 * 跨 chunk 状态机 `<think>...</think>` 实时流式剥离器（docs/specs/writing/pipeline.md 输出 4）。
 *
 * 有的兼容网关或推理模型不走协议的 `thinking` 块，而是直接把 `<think>...</think>` 嵌在 `text_delta` 里、且标签可能从任意字符中间劈成两块。
 * 本状态机在流式接收侧实时剥离闭合的 `<think>...</think>`，扣住末尾可能构成标签前缀的至多 8 个字符；
 * 流结束时若仍处于未闭合的 `<think>` 块内或出现孤立的 `</think>` / 残缺思考伪影，则将 `thinkLeak` 置为 `true` 供确定性硬门拦截。
 */

const OPEN_TAG = "<think>";
const CLOSE_TAG = "</think>";

function isTagPrefix(candidateLower: string, target: string): boolean {
    return candidateLower.length < target.length && target.startsWith(candidateLower);
}

export class ThinkTagStreamStripper {
    #inThink = false;
    #buffer = "";
    #leaked = false;

    push(chunk: string): string {
        if (chunk === "") return "";
        this.#buffer += chunk;
        let visible = "";

        while (this.#buffer.length > 0) {
            if (this.#inThink) {
                const lower = this.#buffer.toLowerCase();
                const closeAt = lower.indexOf(CLOSE_TAG);
                if (closeAt !== -1) {
                    this.#buffer = this.#buffer.slice(closeAt + CLOSE_TAG.length);
                    this.#inThink = false;
                    continue;
                }
                const keep = trailingPrefixLength(lower, CLOSE_TAG);
                this.#buffer = keep > 0 ? this.#buffer.slice(this.#buffer.length - keep) : "";
                break;
            }

            const lt = this.#buffer.indexOf("<");
            if (lt === -1) {
                visible += this.#buffer;
                this.#buffer = "";
                break;
            }
            if (lt > 0) {
                visible += this.#buffer.slice(0, lt);
                this.#buffer = this.#buffer.slice(lt);
            }
            const lower = this.#buffer.toLowerCase();
            if (lower.startsWith(OPEN_TAG)) {
                this.#buffer = this.#buffer.slice(OPEN_TAG.length);
                this.#inThink = true;
                continue;
            }
            if (lower.startsWith(CLOSE_TAG)) {
                // 孤立的 `</think>` 属于思考标签泄漏：剥除该伪影并标记泄漏。
                this.#leaked = true;
                this.#buffer = this.#buffer.slice(CLOSE_TAG.length);
                continue;
            }
            if (isTagPrefix(lower, OPEN_TAG) || isTagPrefix(lower, CLOSE_TAG)) {
                // 末尾还未收齐 `<think>` 或 `</think>`，留到下一个 chunk 再判。
                break;
            }
            visible += this.#buffer[0]!;
            this.#buffer = this.#buffer.slice(1);
        }

        return visible;
    }

    finish(): {readonly tail: string; readonly thinkLeak: boolean} {
        if (this.#inThink) {
            // `<think>` 直到流结束仍未闭合：丢弃缓冲里的未闭合思考内容并标记泄漏。
            this.#buffer = "";
            this.#inThink = false;
            this.#leaked = true;
            return {tail: "", thinkLeak: true};
        }
        const tail = this.#buffer;
        this.#buffer = "";
        if (/<\/?think\b/iu.test(tail)) {
            this.#leaked = true;
        }
        return {tail, thinkLeak: this.#leaked};
    }
}

function trailingPrefixLength(lowerText: string, tag: string): number {
    const maxLen = Math.min(lowerText.length, tag.length - 1);
    for (let len = maxLen; len >= 1; len--) {
        const suffix = lowerText.slice(lowerText.length - len);
        if (tag.startsWith(suffix)) return len;
    }
    return 0;
}
