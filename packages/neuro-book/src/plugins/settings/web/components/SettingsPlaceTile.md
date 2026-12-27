---
标签: [state:stateless]
别名: ["设置图标色块", "Settings Tile"]
---

# SettingsPlaceTile

设置窗口左栏与搜索结果里每一行前面的 24px 色块。固定的十二页各有一种颜色与一个图形，扫一眼左栏就能按颜色找到那一页；没有归进固定页的分区（第三方插件自己占的一页）用灰色块加它声明的图标。

- 纯装饰：整块 `aria-hidden`，名字由旁边的文字给。
- 颜色是 `src/web/styles.css` 里的 `--settings-tile-*`，明暗各一份，不随配色主题变；加一页要同时加颜色与图形。
- 图形画在 24×24 里，实的一层、两档浅的一层，用色块自己的颜色挖空。

```ts
type Props = {
    /** 固定的哪一页；分区自己占的一页为 null。 */
    place: SettingsPlace | null;
    /** 没有固定图形时画的图标类名，例如 i-lucide-server。 */
    icon: string;
};
```
