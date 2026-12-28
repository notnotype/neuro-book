/**
 * `/lab?embed=1` 裸舞台短路入口（w00022/t30 Phase 1）：
 * `web/main.ts` 只在 `import.meta.env.DEV` 分支动态加载本模块，生产构建零泄漏；
 * 与 `web/development-plugins.ts` 分离，避免后端测试导入 `developmentBrowserPluginDefinitions` 时拖入 DOM / Vite CSS 类型。
 */

export async function mountLabEmbedIfRequested(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    if (window.location.pathname !== "/lab") return false;
    if (new URLSearchParams(window.location.search).get("embed") !== "1") return false;

    // 样式层顺序与 boot.ts 保持一致：先 Tailwind 分层入口，再 styles.css。
    await import("nbook-tailwind.css");
    await import("./styles.css");

    const [{createHostTextEngine}, {provideAppHostText}, {builtinPluginCatalogs}, {mountLabEmbed}] = await Promise.all([
        import("./host/text-engine"),
        import("./host/host-text"),
        import("./builtin-catalogs"),
        import("nbook/plugins/lab/web/embed/mount-lab-embed"),
    ]);

    const text = createHostTextEngine({locale: "zh-CN"});
    for (const [plugin, {source, catalogs}] of Object.entries(builtinPluginCatalogs)) {
        text.register(plugin, catalogs, source);
    }
    document.documentElement.lang = text.port.locale.value;
    const container = document.querySelector<HTMLElement>("#app");
    if (container === null) throw new Error("index.html 缺少 #app");

    mountLabEmbed({
        container,
        provideText: (app) => provideAppHostText(app, text.port),
    });
    return true;
}
