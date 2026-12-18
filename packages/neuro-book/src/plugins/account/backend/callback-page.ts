/**
 * 登录回调的完成页（docs/specs/runtime/account-login.md 输出 2）：官方站把浏览器带回 `/api/nbook.account/callback` 后显示的一页纸墨风小页面，
 * 只说这次登录完成了没有，不回显查询串里的任何参数，也不再把这个标签页跳进应用首页：发起登录的页面自己在轮询登录状态，这一页只是让用户
 * 知道可以回去了。
 *
 * 独立的静态页面，不在应用的主题体系里，所以颜色写在这一个文件里：纸色与墨色取自默认主题 nbook 的亮暗两套，随系统明暗切换。
 * 页面不引用任何外部资源（不用字体文件、不发请求）；脚本只做一件事：试着关掉自己（只有被脚本打开的标签页才关得掉，别的静默失败，
 * 页面上的文字照样说可以关闭）。
 */

export type CallbackOutcome = "completed" | "failed";

interface PageText {
    readonly lang: string;
    readonly title: string;
    readonly heading: string;
    readonly body: string;
    readonly close: string;
}

const TEXT: Readonly<Record<CallbackOutcome, Readonly<Record<"zh-CN" | "en-US", PageText>>>> = {
    completed: {
        "zh-CN": {lang: "zh-CN", title: "登录已完成 · NeuroBook", heading: "登录已完成", body: "可以关闭此页面，返回 NeuroBook 继续。", close: "关闭此页面"},
        "en-US": {lang: "en", title: "Signed in · NeuroBook", heading: "You are signed in", body: "You can close this page and return to NeuroBook.", close: "Close this page"},
    },
    failed: {
        "zh-CN": {lang: "zh-CN", title: "登录没有完成 · NeuroBook", heading: "登录没有完成", body: "关闭此页面，回到 NeuroBook 再点一次登录即可。", close: "关闭此页面"},
        "en-US": {lang: "en", title: "Sign-in did not finish · NeuroBook", heading: "Sign-in did not finish", body: "Close this page and choose Sign in again in NeuroBook.", close: "Close this page"},
    },
};

/** 按 `Accept-Language` 选语言：第一个认得的语言为准，认不出时用英文。 */
export function callbackLocale(acceptLanguage: string | null): "zh-CN" | "en-US" {
    for (const part of (acceptLanguage ?? "").split(",")) {
        const tag = part.split(";")[0]?.trim().toLowerCase() ?? "";
        if (tag.startsWith("zh")) return "zh-CN";
        if (tag.startsWith("en")) return "en-US";
    }
    return "en-US";
}

const escapeHtml = (value: string): string => value.replace(/[&<>"]/gu, (char) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"})[char]!);

/** 完成页的 HTML。 */
export function callbackPage(outcome: CallbackOutcome, locale: "zh-CN" | "en-US"): string {
    const text = TEXT[outcome][locale];
    // 图形：完成是一枚墨色对勾，没完成是一枚墨色横线；形状不同，不只靠颜色区分。
    const mark = outcome === "completed"
        ? "<path d=\"M8 18.5l6.5 6.5L28 11\" />"
        : "<path d=\"M9 18h18\" />";
    return `<!doctype html>
<html lang="${text.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${escapeHtml(text.title)}</title>
<style>
:root { color-scheme: light dark; --paper: light-dark(#fbf8f1, #1d1b18); --ink: light-dark(#2b2620, #ece6da); --muted: light-dark(#6f665a, #a69d8f); --line: light-dark(#d9cfbd, #3a352d); --accent: light-dark(#7a4b1e, #d8a269); }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: var(--paper); color: var(--ink); font-family: -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif; }
main { width: min(26rem, 100%); text-align: center; }
svg { width: 56px; height: 56px; margin-bottom: 20px; fill: none; stroke: var(--accent); stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
circle { stroke: var(--line); stroke-width: 1.5; }
h1 { margin: 0 0 12px; font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", SimSun, serif; font-size: 1.6rem; font-weight: 600; line-height: 1.35; }
p { margin: 0 0 28px; color: var(--muted); font-size: 1rem; line-height: 1.6; }
button { padding: 8px 20px; border: 1px solid var(--line); border-radius: 6px; background: transparent; color: var(--ink); font: inherit; font-size: 0.95rem; cursor: pointer; }
button:hover { border-color: var(--accent); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
</head>
<body>
<main data-callback-outcome="${outcome}">
<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16.5" />${mark}</svg>
<h1>${escapeHtml(text.heading)}</h1>
<p>${escapeHtml(text.body)}</p>
<button type="button" id="close">${escapeHtml(text.close)}</button>
</main>
<script>
document.getElementById("close").addEventListener("click", function () { window.close(); });
window.close();
</script>
</body>
</html>
`;
}
