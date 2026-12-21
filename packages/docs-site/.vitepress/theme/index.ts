/**
 * 文档站自定义主题：整站外壳全部自写（不继承 VitePress 默认主题），外观以 w00073 定稿原型 r3-final 为唯一标准。
 * 正文里的 `<DocWidget>` 由 lib/widgets.ts 从 `:::widget` 写法生成，在这里全局注册。
 */
import type { Theme } from "vitepress";
import Layout from "./Layout.vue";
import DocWidget from "./widgets/DocWidget.vue";
import "./styles/index.css";

export default {
  Layout,
  enhanceApp({ app }) {
    app.component("DocWidget", DocWidget);
  },
} satisfies Theme;
