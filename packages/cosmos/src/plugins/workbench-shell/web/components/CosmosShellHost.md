---
标签: [state:inject]
---

# CosmosShellHost

工作台的根组件：按浏览器地址里的语言建翻译端口、按界面语言提供分栏组件的读屏文字，启动数据加载，渲染 `CosmosWorkbenchShell`。页面关闭前把还在撤销窗口里的“少看”发出去；记忆文件有没保存的改动时让浏览器在关页面前询问。

## 数据

```ts
interface Props {
    /** 状态与动作（`state/workbench.ts`）。 */
    workbench: Workbench;
    /** `cosmos.feed-layouts` 里注册的首页布局，已按 order 排好；渲染第一个。 */
    layouts: Readonly<Ref<ReadonlyArray<FeedLayoutRegistration>>>;
    /** 界面语言。 */
    locale: "zh-CN" | "en-US";
}
```

## 隐藏通道理由

`state:inject`：向子树提供翻译端口（nb-ui 与本应用的目录）和 nb-layout 的读屏文字翻译。
