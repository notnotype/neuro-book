---
标签: [state:local, state:inject]
别名: ["动手前先问", "权限规则页", "黑白名单"]
---

# PermissionRulesPage

设置窗口的“动手前先问”页（[`agent/permissions.md`](../../../../../../../docs/specs/agent/permissions.md) 输出 22）：新对话的松紧、几类事各自怎么做、说死的规矩、这本书自己的规矩，以及讨论与列计划时想动稿子怎么办。

只由 `permission-page.ts` 的包装用：包装读作品的规则文件，规则经一个写入队列写回用户设置；松紧与“想动稿子”这两项由页面里的设置行自己写。

## 布局

最上面是组标题“新对话的松紧”，右端四档分段控件；下面一张卡片，左边 [`PermissionMatrix`](PermissionMatrix.md)，右边 [`PermissionTalk`](PermissionTalk.md)，窄了上下排。装着 Bot 插件时有一行去 Bot 页。再下面是“说死的规矩”与这本书的规矩，每条一行 [`PermissionRuleLine`](PermissionRuleLine.md)。

## 行为

- 松紧与矩阵里的线是同一项设置（`approvalMode`），只管以后新建的对话。拖着线时矩阵与右边的例子跟着变，松手才写；没写成时回到原来那一档。
- 在矩阵里挑一格写成对这类工具的规则；挑的就是这一档本来的做法时不留规则，以后换一档它照样跟着变。矩阵表达得了的规则不在下面再列一遍。
- “说死的规矩”里第一条命中的算数；新加的放在矩阵写的那些前面，不然轮不到它。加的时候先出一行空的，填了内容才写。
- “别的情况”与行里改不了的规则在 `FloatingWindow` 里填（页面仍可操作，可对照列表）：有没保存的改动时关窗先问“放弃没保存的修改？”；窗口开着时再点同一条只把窗口提到最上，点别的条时有改动就先问，选“放弃”才换。条件认不出来的显示成“自定义条件”，编辑时是 JSON。
- 这本书自己带了规矩才有那一组；“打开规则文件”发 `open-project-rules`。
- 看着一本书时矩阵只读，把这本书自己的规则算进去：只能更严，放行不生效。这本书的规则写在作品的文件里，只读列出；文件坏了、没有读到时写明后果。

## 数据

```ts
type Props = {
    context: SettingsPageContext;
    settings: SettingsService;
    rules: readonly Rule[];
    /** 这本书的规则。null：没有绑定作品；"invalid"：文件坏了；"unavailable"：请求没有成功。 */
    projectRules?: readonly Rule[] | "invalid" | "unavailable" | null;
    hasBots?: boolean;
    /** Lab 用：打开时就在编辑第几条。 */
    initialEdit?: number | "new" | null;
};
type Emits = {change: [rules: Rule[]]; "open-bots": []; "open-project-rules": []};
```

根带 `data-permission-rules`；松紧 `data-approval-mode`，矩阵下的说明 `data-permission-note`，去 Bot 页 `data-permission-bots`，说死的规矩 `data-permission-own`、添加 `data-permission-add`、没有时 `data-permission-none`，这本书的 `data-permission-project`、打开它的文件 `data-permission-project-open`；编辑窗口 `data-permission-dialog`，里面的字段 `data-permission-field`。

## 隐藏通道理由

- `state:local`：拖着的档位、右边举例的那一类、刚加还没填的一条、编辑窗口里的表单，都只活到写下或关掉。
- `state:inject`：经 `useAgentPageText()` 与 `useText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `permissions.*`。
