---
标签: [state:local, state:inject, env:portal]
标题: bot 的身份
别名: ["头像与名字", "Bot identity"]
---

# BotIdentity

“Bot”页最上面的身份一组（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 15、16、26）：大圆头像是这一页唯一用力的地方，点它出“上传图片…”“恢复预设头像”的菜单；名字就是这一页的标题，就地改；名字下面固定留一行写失败的原因；右上角一个删除按钮。组件只呈现与发出事件，提交、写入、失败原因都在页面模型。

## 布局

横排三块：左边 72px 的圆头像按钮（外面一圈面板色再一圈分隔线），右下角常驻 24px 的相机角标；右边一列是名字框与失败原因一行。名字框宽 280px、字号同页面标题、平时没有框，悬停露出淡底、编辑时露出输入框的底与焦点环；字与下面的组标题左对齐（框往左挪回内边距）。失败原因一行固定 18px 高，没有字时也占着，所以出现、消失都不挪动下面的内容；放不下时截断，全文在 `title` 里。最右边贴顶一个 `sm` 的垃圾桶图标按钮（危险色调，悬停才着色）。名字一列 `flex: 1; min-width: 0`，窄宽下让位给它。`390×844` 下名字框占满中间一列的宽。

## 交互

- 头像按钮：点或聚焦后按回车、空格打开菜单（键盘漫游、Esc 关闭与焦点回到按钮由 `DropdownMenu` 负责）。选“上传图片…”发 `upload`，选“恢复预设头像”发 `reset`；`canReset` 为假时这一项停用，读屏描述写“用的就是预设头像”。写入中（`avatarState` 为 `uploading`）按钮带 `aria-disabled`、点了不开菜单，焦点仍能停在上面（“使用”之后焦点要回到它）。
- 名字框：聚焦发 `name-focus`，输入发 `name-input`，失去焦点发 `name-blur`，回车发 `name-enter`，Esc 发 `name-cancel` 并拦下这次按键（`preventDefault`，设置窗口看到已处理就不关）。输入法组字中的回车、Esc 不算；Esc 同时拦下冒泡（`stopPropagation`），设置窗口的 Esc 监听收不到。不设原生 `maxlength`：它按 UTF-16 计、比“40 个字符”（码点）严，还会静默截断粘贴；超长由页面模型按码点核，提交时在失败原因一行写“超过 40 个字符”。
- 删除按钮：悬停与聚焦的提示平时写“删除”，`removable` 为假（只剩一个 bot）时写“至少保留一个 bot”，读屏经 `aria-describedby` 读到同一句。点了发 `remove`；只剩一个或删除进行中时用 `aria-disabled="true"`（不是原生 `disabled`），焦点能停在上面、点了不动。删除进行中（`removing`）按钮 `aria-busy="true"`、图标换成转圈，名字框只读，头像按钮同写入中一样 `aria-disabled`、不开菜单。
- `focusAvatar()`：把焦点放回头像按钮（裁切对话框关掉之后用）。

## 数据

```ts
type Props = {
    /** 名字框里的字；受控，必填。 */
    name: string;
    /** 存着的名字：头像取不到图时画它的第一个字。必填。 */
    storedName: string;
    /** 头像地址（带头像版本）；没有图时为 null。必填。 */
    avatar: string | null;
    /** 头像按钮的样子；必填。 */
    avatarState: "preset" | "custom" | "uploading";
    /** 有用户头像（菜单里“恢复预设头像”可用）；必填。 */
    canReset: boolean;
    /** 失败原因一行（已翻好）；没有时为 null。必填。 */
    error: string | null;
    /** 还剩不止一个 bot：删除按钮可用；缺省 true。 */
    removable?: boolean;
    /** 这个 bot 正在删；缺省 false。 */
    removing?: boolean;
};

type Emits = {
    (event: "name-focus"): void;
    (event: "name-input", value: string): void;
    (event: "name-blur"): void;
    (event: "name-enter"): void;
    (event: "name-cancel"): void;
    (event: "upload"): void;
    (event: "reset"): void;
    (event: "remove"): void;
};

type Expose = {
    focusAvatar(): void;
};
```

没有 slots；不声明的属性落到根节点。可观察的属性：头像按钮 `data-bot-avatar`，带 `data-bot-avatar-state` 与写入中的 `aria-busy="true"`，里面的 `img` 的 `src` 是带版本的地址；菜单两项的文字上分别是 `data-bot-avatar-upload`、`data-bot-avatar-reset`（菜单项本身由 `DropdownMenu` 画，停用写在外层 `menuitem` 的 `aria-disabled` 上）；名字框 `data-bot-name`；失败原因一行 `data-bot-identity-error`，`role="status"`；删除按钮 `data-bot-remove`，停用时 `aria-disabled="true"`、进行中 `aria-busy="true"`。

## 状态

- **预设头像 / 换过的头像**：只差图与菜单里“恢复预设头像”是否可用。
- **写入中**：图淡到 45%（`opacity`，`--motion-fast`），中间出现转圈；结束时同样淡回。角标悬停、聚焦时换成强调色（`color`，`--motion-fast`）。
- **失败**：失败原因一行写字，危险色，前面一个警示图标；字的出现与消失淡入淡出（`opacity`，`--motion-base`），读屏经 `role="status"` 念出，焦点不动。
- **名字框**：平时、悬停、编辑三态的底与焦点环过渡（`background-color`、`box-shadow`，`--motion-fast`）。
- **删除按钮**：只剩一个时淡到 40%；进行中图标换成转圈。

## 不支持

- 不选文件、不裁切、不发请求；这些由页面做。
- 不显示写入进度的百分比。

## 隐藏通道理由

- `state:local`：菜单开没开、头像按钮的引用、“至少保留一个 bot”那段说明的 id。
- `state:inject`：经 `useBotsPageText()` 取菜单、提示与读屏的文字。
- `env:portal`：菜单浮层由 `DropdownMenu`、删除按钮的提示由 `Tooltip` 画到宿主提供的浮层目标（缺省 `body`）。
