/**
 * 标识生成与脱敏别名：真实群号、成员账号只允许以这里生成的掩码形式离开 `cosmos.secrets`。
 */

import {randomUUID} from "node:crypto";

/** 生成带前缀的随机 id（`src_` / `rule_` / `alert_` 等），不含需转义的字符。 */
export function newId(prefix: string): string {
    return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

/**
 * 保留末 3 位的掩码：`maskTail("group", "123456789")` 得 `group_***789`。
 * 太短（不超过 3 位）的串不保留任何尾部，避免等于明文。
 */
export function maskTail(prefix: string, raw: string): string {
    const tail = raw.length > 3 ? raw.slice(-3) : "";
    return `${prefix}_***${tail}`;
}

/** 标识里只允许字母、数字、下划线与连字符，用于拼进 `secretRef`。 */
export function isSafeIdSegment(value: string): boolean {
    return /^[A-Za-z0-9_-]{1,64}$/u.test(value);
}
