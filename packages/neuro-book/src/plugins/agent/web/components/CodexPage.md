---
标签: [state:inject]
别名: ["Codex 设置", "Antigravity 设置", "额度管理", "Codex Settings", "Antigravity Settings"]
---

# CodexPage

设置窗口“外部 Agent”页上方的外部引擎管理分区（[`agent/external-sessions.md`](../../../../../../../docs/specs/agent/external-sessions.md) 输出 22、23）：Codex 与 Antigravity 各挂一份（由 `runtime` 区分），显示电脑上装好的官方程序能不能用、登录的是谁、新对话默认用什么模型、还剩多少额度。它和“模型”页的服务商没有关系：这里的模型花的是用户自己在对应程序里的账号额度，不需要在 NeuroBook 里填密钥。只在用户层。

## 布局

三组：

1. 引擎名（`Codex` 或 `Antigravity`）：程序（路径与版本，右边是状态徽标与“重新检查”）、账号（邮箱，右边是套餐；没登录时没有这一行）、程序的位置。
2. 新对话默认：模型、思考等级，各一个下拉。
3. 引擎额度：[`CodexUsage`](CodexUsage.md)，组标题右边写什么时候取的、能刷新。用不了时没有这一组。

窄于 600px 时控件换到标题下面，规则同 `SettingsRow`。

## 交互

- 页面画出来就查一次；改了程序的位置再查一次。查的时候旧的结果留着，按钮转圈。
- “重新检查”会重启没有在跑对话的对应引擎进程，刚更新的版本、刚换的账号才认得到；“刷新额度”不重启。
- 两个下拉的第一项是“跟随 Codex”或“跟随 Antigravity”，括号里写现在跟到的是哪个。选了就写进对应引擎的设置，之后该引擎的新对话用它；已经说过话的对话不变。
- 选着的模型账号用不了了，或所选模型没有选着的那一档：下拉仍写着选的那个，行下说新对话实际会用什么。

## 状态

- 正在查：徽标写“正在检查”，触发按钮进入 `Button` 内置加载态。
- 用不了：徽标写原因，行下写怎么办（未登录时按引擎提示运行 `codex login` 或 `agy login`）；没装时多一个安装说明。自己填的程序位置无效时徽标写自定义路径无效，与没装分开说。模型与思考等级停用，原因收在标题后的图标里，存着的值不动。
- 模型不能调思考等级：思考等级停用，写明是哪个模型。
- 额度没取到或没有套餐额度：见 `CodexUsage`。

## 数据

```ts
type Props = {
    context: SettingsPageContext;
    settings: SettingsService;
    /** 窗口里该引擎共用的状态，和对话视图看的是同一份。 */
    codex: CodexStatus;
    /** 时刻写成月日时分。 */
    formatTime: (at: number) => string;
    /** 哪个外部引擎，缺省 `"codex"`。 */
    runtime?: ExternalRuntime;
};

type Emits = {
    /** 打开官方的安装与登录说明。 */
    guide: [];
};
```

没有插槽，不外露方法。根元素带 `data-codex-page="<runtime>"`。

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()`、`useText()` 取宿主注入的翻译端口。
