import {canonBrowserPlugin} from "../web/plugin";

/**
 * 不带“故事时间”页的 canon 浏览器插件，给不装设置插件的测试窗口用。
 *
 * 那一页放进书籍信息窗口，随启动激活并要设置服务；窗口里没有设置服务时它激活失败，整个窗口算没有正常启动。
 * 要看那一页的测试装上设置插件，直接用 `canonBrowserPlugin`。
 */
export const canonBrowserPluginWithoutBookPage = {
    ...canonBrowserPlugin,
    entries: canonBrowserPlugin.entries.filter((entry) => entry.id !== "book-page"),
};
