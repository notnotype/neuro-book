import {fileURLToPath} from "node:url";

/**
 * 产物来源给评审板页面注入桥接、标注与交互脚本（t23、t25、t27）：
 * HTML 回应里插一个脚本标签，脚本本身在保留路径 `_nbdev/` 下回。
 * 只改回应，磁盘上的页面、文件集与 `contentHash` 都不变。合同见 docs/panel.md 的“页面里作答”。
 */

/** 保留路径下的脚本文件名：`/a/<前缀>/_nbdev/answer-bridge.js`。 */
export const ANSWER_BRIDGE_FILE = "answer-bridge.js";
const SOURCE = fileURLToPath(new URL("../web/bridge/answer-bridge.ts", import.meta.url));

let compiled: Promise<string> | null = null;

/**
 * 打包好的桥接脚本，第一次要时用 Bun.build 打成单份 IIFE、之后用缓存（改了源码要重启面板）。
 * 这样桥接源码可以拆成 selector / annotate / marks-layout / agent-marks / lightbox 等可单测模块，
 * 并直接复用 src/core 的纯校验逻辑，同时不依赖前端 Vite 构建。失败时不缓存。
 */
export function answerBridgeScript(): Promise<string> {
    compiled ??= Bun.build({
        entrypoints: [SOURCE],
        target: "browser",
        format: "iife",
        minify: false,
    })
        .then(async (result) => {
            if (!result.success || result.outputs.length === 0) {
                const detail = result.logs.map((entry) => entry.message).join("；") || "未知构建错误";
                throw new Error(`打包 answer-bridge.ts 失败：${detail}`);
            }
            return result.outputs[0]!.text();
        })
        .catch((error: unknown) => {
            compiled = null;
            throw error;
        });
    return compiled;
}

/**
 * 在 `</body>` 前插入脚本标签，没有 `</body>` 就接在末尾。按最后一个 `</body>` 找：页面的内联脚本或注释里可能也写着这几个字。
 * `defer`：标签在页面末尾也照样等解析完才跑，题的元素都在了。
 */
export function injectAnswerBridge(html: string, scriptSrc: string): string {
    const tag = `<script src="${scriptSrc}" defer></script>`;
    const at = html.toLowerCase().lastIndexOf("</body>");
    return at < 0 ? `${html}\n${tag}\n` : `${html.slice(0, at)}${tag}\n${html.slice(at)}`;
}

/**
 * 把 HTML 属性里的虚拟平台库路径（`"/_nbdev/libs/` 或 `'/_nbdev/libs/`）重写为带当前随机前缀的实际地址。
 * 只改回应，磁盘文件与 `contentHash` 都不变。
 */
export function rewritePlatformLibs(html: string, libsBase: string): string {
    const normalized = libsBase.endsWith("/") ? libsBase : `${libsBase}/`;
    return html.replace(/(["'])\/_nbdev\/libs\//gu, `$1${normalized}`);
}

/** 对产物来源返回的 HTML 做统一回应变换：先重写共享库路径，再在 `</body>` 前插入桥接与 SDK 脚本。 */
export function transformArtifactHtml(html: string, options: {bridgeSrc: string; libsBase: string}): string {
    return injectAnswerBridge(rewritePlatformLibs(html, options.libsBase), options.bridgeSrc);
}
