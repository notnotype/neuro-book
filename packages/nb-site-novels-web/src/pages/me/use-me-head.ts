/**
 * `/me` 的页面标题与 `noindex`。小说站是单页应用，没有统一的页面标题机制，这里只管用户中心：
 * 页面存在期间标题跟着当前节走、页首加 `<meta name="robots" content="noindex">`，离开时都还原。
 *
 * 搜索引擎抓到的是服务端给的静态壳，不会执行这里；服务端 `robots.txt` 的 `Disallow: /me/` 才是真正的拦截（后端范围，
 * 见 t04 前端片 A 的交回说明），这里的 meta 只给执行脚本的抓取方与浏览器扩展。
 */
import {onBeforeUnmount, watchEffect, type Ref} from "vue";

export function useMeHead(title: Readonly<Ref<string>>): void {
    const previousTitle = document.title;
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    const stop = watchEffect(() => {
        document.title = title.value;
    });
    onBeforeUnmount(() => {
        stop();
        meta.remove();
        document.title = previousTitle;
    });
}
