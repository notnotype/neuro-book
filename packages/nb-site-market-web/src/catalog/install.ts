/** 安装入口的两种写法：链接写法以 `runtime.plugin-sources` 输出 22 为准，来源写法是 `official:<id>`（市场照原样）。 */

export function installSource(id: string): string {
    return `official:${id}`;
}

/** `nbook://install?source=official:<id>`；来源值整体编码（冒号写成 `%3A`，解析端逐个 URL 解码）。 */
export function installLink(id: string): string {
    return `nbook://install?source=${encodeURIComponent(installSource(id))}`;
}
