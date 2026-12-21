/**
 * 正文小组件的交互实现登记表：`:::widget{name="…"}` 的 name 对到这里的条目。
 * 没登记的小组件在网页上显示它的 AI 等价块（同一份内容的静态版），登记后换成交互版。
 * 交互实现一律异步加载：NeuroBook 的真组件与世界引擎体积不小，只在用到它的页面下载。
 */
import { defineAsyncComponent, type Component } from "vue";

export interface WidgetEntry {
  /** 外壳标题；不填时取等价块第一行的粗体标题 */
  title?: string;
  component: Component;
}

export const WIDGETS: Record<string, WidgetEntry> = {
  CanonReadingReplay: {
    title: "边读边变 · 《星瑕》人物卡重放",
    component: defineAsyncComponent(() => import("./CanonReadingReplay.vue")),
  },
  CanonLedgerPlayground: {
    title: "蛋糕账本 · 实时重算与核对提醒",
    component: defineAsyncComponent(() => import("./CanonLedgerPlayground.vue")),
  },
};
