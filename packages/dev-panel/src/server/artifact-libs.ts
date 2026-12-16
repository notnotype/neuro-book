import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {fileURLToPath, pathToFileURL} from "node:url";

/**
 * 产物来源下的离线共享前端库（`/_nbdev/libs/<name>`）：
 * - `tailwind.js`：Tailwind v4 浏览器运行时（本地 vendor，零外网依赖、零产物目录重复副本）；
 * - `nb-ui-tokens.css`：nb-ui 的设计 token 与 `nbook` 默认纸墨主题变量（明暗两套）；
 * - `icons.js`：基于已安装 `@iconify-json/lucide` 的离线 SVG 图标助手（`<span data-nb-icon="sparkles"></span>`）。
 *
 * 合同见 docs/panel.md 的“共享前端库”。
 */

export const ARTIFACT_LIBS_SEGMENT = "libs";

const TAILWIND_VENDOR_PATH = fileURLToPath(new URL("../../vendor/tailwind-browser.js", import.meta.url));
const TAILWIND_EXPECTED_SHA256 = "2d0753619d37bb4452761b874ffc6ae6429e9e051eb26f44c5ac83c7362fc7b1";
const NB_UI_TOKENS_PATH = fileURLToPath(new URL("../../../nb-ui/src/tokens.css", import.meta.url));
const NB_UI_THEME_PATH = fileURLToPath(new URL("../../../nb-ui/src/theme.css", import.meta.url));
const NBOOK_COLORWAYS_PATH = fileURLToPath(new URL("../../../nb-ui/themes/nbook/colorways.ts", import.meta.url));

export type ServedLib = {body: string; contentType: string};

const cache = new Map<string, Promise<ServedLib>>();

function cached(name: string, load: () => Promise<ServedLib>): Promise<ServedLib> {
    const existing = cache.get(name);
    if (existing) return existing;
    const pending = load().catch((error: unknown) => {
        cache.delete(name);
        throw error;
    });
    cache.set(name, pending);
    return pending;
}

async function loadTailwind(): Promise<ServedLib> {
    const body = await readFile(TAILWIND_VENDOR_PATH, "utf8");
    const digest = createHash("sha256").update(body, "utf8").digest("hex");
    if (body.length === 0 || digest !== TAILWIND_EXPECTED_SHA256) {
        throw new Error(`vendor/tailwind-browser.js 校验失败（sha256=${digest}）`);
    }
    return {body, contentType: "text/javascript; charset=utf-8"};
}

function formatCssVars(vars: Record<string, string | undefined>): string {
    return Object.entries(vars)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([key, value]) => `    ${key}: ${value};`)
        .join("\n");
}

/** 把 `nb-ui/src/theme.css` 里的 `@theme static { ... }` 展开成普通 `:root { ... }`，不依赖 Tailwind 也能读到字号、字体与行高。 */
function extractThemeRootVars(themeCss: string): string {
    const match = /@theme\s+static\s*\{([\s\S]*?)\}/u.exec(themeCss);
    if (!match) return "";
    return `:root {\n${match[1]!.trim()}\n}`;
}

async function loadNbUiTokens(): Promise<ServedLib> {
    // 动态加载 nbook 配色模块：与 nb-ui 保持单一真相源，同时不把 nb-ui 的 DOM 类型拖进服务端的纯 Node tsconfig。
    const [tokensCss, themeCss, colorwaysModule] = await Promise.all([
        readFile(NB_UI_TOKENS_PATH, "utf8"),
        readFile(NB_UI_THEME_PATH, "utf8"),
        import(pathToFileURL(NBOOK_COLORWAYS_PATH).href) as Promise<{nbookColorways: Record<string, Record<string, string | undefined>>}>,
    ]);
    const light = colorwaysModule.nbookColorways["nbook-light"];
    const dark = colorwaysModule.nbookColorways["nbook-dark"];
    if (!light || !dark) throw new Error("nbook 配色缺少 nbook-light 或 nbook-dark");
    const body = [
        "/* nbdev 共享离线样式：nb-ui token + nbook 默认纸墨明暗色板（单源生成） */",
        extractThemeRootVars(themeCss),
        tokensCss,
        `:root, :root[data-nb-appearance="light"] {\n    color-scheme: light;\n${formatCssVars(light)}\n}`,
        `:root[data-nb-appearance="dark"] {\n    color-scheme: dark;\n${formatCssVars(dark)}\n}`,
        `@media (prefers-color-scheme: dark) {\n    :root:not([data-nb-appearance="light"]) {\n        color-scheme: dark;\n${formatCssVars(dark)}\n    }\n}`,
        "",
    ].join("\n\n");
    return {body, contentType: "text/css; charset=utf-8"};
}

type IconifyJson = {
    icons: Record<string, {body: string}>;
    aliases?: Record<string, {parent: string}>;
    width?: number;
    height?: number;
};

async function loadIcons(): Promise<ServedLib> {
    const require = createRequire(import.meta.url);
    const iconsPath = require.resolve("@iconify-json/lucide/icons.json");
    const data = JSON.parse(await readFile(iconsPath, "utf8")) as IconifyJson;
    const bodies: Record<string, string> = {};
    for (const [name, icon] of Object.entries(data.icons)) bodies[name] = icon.body;
    const aliases: Record<string, string> = {};
    for (const [name, alias] of Object.entries(data.aliases ?? {})) {
        if (Object.hasOwn(bodies, alias.parent)) aliases[name] = alias.parent;
    }
    const width = data.width ?? 24;
    const height = data.height ?? 24;
    // 用 JSON 序列化嵌入图标表，避免拼接脚本时出现转义问题；脚本在浏览器里自动渲染 `[data-nb-icon]` 并监听后续 DOM 变更。
    const body = `(() => {
    const g = window;
    if (g.__nbdevIconsInit) return;
    g.__nbdevIconsInit = true;
    const ICONS = ${JSON.stringify(bodies)};
    const ALIASES = ${JSON.stringify(aliases)};
    const VIEWBOX = "0 0 ${width} ${height}";
    function resolveBody(name) {
        if (typeof name !== "string") return null;
        const key = name.trim().toLowerCase();
        if (Object.prototype.hasOwnProperty.call(ICONS, key)) return ICONS[key];
        if (Object.prototype.hasOwnProperty.call(ALIASES, key)) return ICONS[ALIASES[key]] || null;
        return null;
    }
    function svg(name, attrs) {
        const inner = resolveBody(name);
        if (!inner) return "";
        const extra = attrs && typeof attrs === "object"
            ? Object.entries(attrs).map(([k, v]) => " " + k + '="' + String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"').join("")
            : "";
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + VIEWBOX + '" width="1em" height="1em" fill="none" style="display:inline-block;vertical-align:-0.125em;flex-shrink:0"' + extra + ">" + inner + "</svg>";
    }
    function renderNode(el) {
        if (!(el instanceof Element)) return;
        const name = el.getAttribute("data-nb-icon");
        if (!name) return;
        if (el.getAttribute("data-nb-icon-rendered") === name && el.firstElementChild && el.firstElementChild.tagName.toLowerCase() === "svg") return;
        const inner = resolveBody(name);
        if (!inner) return;
        const attrs = {};
        if (!el.hasAttribute("aria-label") && !el.hasAttribute("role")) attrs["aria-hidden"] = "true";
        const size = el.getAttribute("data-nb-icon-size");
        if (size) {
            attrs.width = size;
            attrs.height = size;
        }
        el.innerHTML = svg(name, attrs);
        el.setAttribute("data-nb-icon-rendered", name);
    }
    function render(root) {
        const scope = root || document;
        if (scope instanceof Element && scope.hasAttribute("data-nb-icon")) renderNode(scope);
        const nodes = scope.querySelectorAll ? scope.querySelectorAll("[data-nb-icon]") : [];
        for (let i = 0; i < nodes.length; i++) renderNode(nodes[i]);
    }
    g.nbdevIcons = {
        render,
        svg,
        has: (name) => resolveBody(name) !== null,
    };
    function start() {
        render(document);
        if (typeof MutationObserver !== "undefined" && document.body) {
            const observer = new MutationObserver((records) => {
                for (let i = 0; i < records.length; i++) {
                    const rec = records[i];
                    if (rec.type === "attributes" && rec.attributeName === "data-nb-icon") {
                        renderNode(rec.target);
                    } else if (rec.type === "childList") {
                        for (let j = 0; j < rec.addedNodes.length; j++) {
                            const node = rec.addedNodes[j];
                            if (node instanceof Element) render(node);
                        }
                    }
                }
            });
            observer.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ["data-nb-icon"]});
        }
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once: true});
    else start();
})();
`;
    return {body, contentType: "text/javascript; charset=utf-8"};
}

/** 按文件名返回内置离线共享库；不在白名单内的名字一律返回 null（由服务回 404）。 */
export function serveArtifactLib(name: string): Promise<ServedLib> | null {
    switch (name) {
    case "tailwind.js":
        return cached(name, loadTailwind);
    case "nb-ui-tokens.css":
        return cached(name, loadNbUiTokens);
    case "icons.js":
        return cached(name, loadIcons);
    default:
        return null;
    }
}
