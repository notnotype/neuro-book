/** 外部调用与 `context` 共用的 UTF-8 截断：只切在完整字符的边界，不留半个汉字。 */

/** 前 `limit` 个字节，退到完整字符的边界（UTF-8 的后续字节是 `10xxxxxx`）。 */
export function headBytes(bytes: Uint8Array, limit: number): Uint8Array {
    if (bytes.length <= limit) return bytes;
    let end = limit;
    while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end -= 1;
    return bytes.subarray(0, end);
}

/** 文字的前 `limit` 个字节（按 UTF-8 编码算），退到完整字符的边界。 */
export function headOf(text: string, limit: number): string {
    const bytes = new TextEncoder().encode(text);
    return bytes.length <= limit ? text : new TextDecoder().decode(headBytes(bytes, limit));
}
