/**
 * 前端入口：产品清单的浏览器插件，开发模式另加开发清单（Lab）。启动流程见 `boot.ts`。
 */

// 开发清单里的插件（Lab）与 `/lab?embed=1` 裸舞台只在开发模式加载；生产构建把整个分支连同动态加载模块一起去掉。
const labEmbedMounted = import.meta.env.DEV
    ? await (await import("./development-lab-embed")).mountLabEmbedIfRequested()
    : false;
if (!labEmbedMounted) {
    const development = import.meta.env.DEV ? await import("./development-plugins") : null;
    development?.enableDevelopmentChecks();
    const [{bootWindowUi}, {browserPluginDefinitions, builtinBrowserPlugins}] = await Promise.all([
        import("./boot"),
        import("./plugins"),
    ]);
    await bootWindowUi({
        builtin: [...builtinBrowserPlugins, ...(development?.developmentBrowserPlugins ?? [])],
        definitions: {...browserPluginDefinitions, ...development?.developmentBrowserPluginDefinitions},
    });
}
