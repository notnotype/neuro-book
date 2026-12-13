/** 页面地址的写法：插件 id 是 `发布者.名字`，路径写成 `发布者/名字` 两段（含点的 id 不能放在最后一段，见 `router.ts`）。 */

/** 插件 id 拆成发布者与名字；id 里没有点时（不该出现）发布者为空。 */
export function splitPluginId(id: string): {publisher: string; name: string} {
    const dot = id.indexOf(".");
    return dot < 0 ? {publisher: "", name: id} : {publisher: id.slice(0, dot), name: id.slice(dot + 1)};
}

export function pluginPath(id: string): string {
    const {publisher, name} = splitPluginId(id);
    return `/plugins/${encodeURIComponent(publisher)}/${encodeURIComponent(name)}`;
}

export function publisherPath(name: string): string {
    return `/publishers/${encodeURIComponent(name)}`;
}
