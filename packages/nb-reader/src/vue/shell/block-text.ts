/**
 * 块 HTML 的纯文本摘录，评论面板顶上引用被评论的那一段。块 HTML 已由服务端净化；这里用不执行脚本的解析器取文本，
 * 注音（`<rt>`、`<rp>`）不算正文：它夹在汉字中间，读出来会多出拼音。
 */

const EXCERPT_LIMIT = 96;

export function blockExcerpt(html: string, limit: number = EXCERPT_LIMIT): string {
    const document = new DOMParser().parseFromString(html, "text/html");
    for (const annotation of document.querySelectorAll("rt, rp")) annotation.remove();
    const text = (document.body.textContent ?? "").replace(/\s+/gu, " ").trim();
    return text.length > limit ? `${text.slice(0, limit)}…` : text;
}
