---
标签: [state:stateless]
别名: ["设置范围封面", "Settings Scope Cover"]
---

# SettingsScopeCover

设置窗口左栏“改谁的设置”里两块前面的小封面：一摞书是所有作品，单独一本是打开的这本书。25×35px，纯装饰（`aria-hidden`），名字由旁边的文字给。单本书画的是固定的示意封面，不是这本书真的封面。

颜色是 `src/web/styles.css` 里的 `--settings-cover-*`，不随主题变。选中与悬停的深浅由放它的地方定。

```ts
type Props = {
    /** 画哪一张：user 是所有作品，project 是这本书。 */
    layer: "user" | "project";
};
```
