import {onBeforeUnmount, watchEffect} from "vue";

/** 站点名放在页标题的最后：`插件名 · NeuroBook 插件市场`。 */
export const SITE_TITLE = "NeuroBook 插件市场";

/**
 * 每页设置文档标题。`title` 取空串时只显示站点名；页面卸载时不还原：下一页挂载后马上设自己的。
 * 控制台与管理区另用 `useNoindex`。
 */
export function useDocumentTitle(title: () => string): void {
    watchEffect(() => {
        const value = title().trim();
        document.title = value === "" || value === SITE_TITLE ? SITE_TITLE : `${value} · ${SITE_TITLE}`;
    });
}

/** 加 `<meta name="robots" content="noindex">`，页面卸载时去掉：控制台、管理区与未找到页不该被搜索引擎收录。 */
export function useNoindex(): void {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    onBeforeUnmount(() => meta.remove());
}
