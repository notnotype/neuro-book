---
标签: [state:local, state:inject]
别名: ["下载镜像", "PluginMirrors"]
验证入口: PluginsPage
---

# PluginMirrors

插件页（[`PluginsPage`](./PluginsPage.md)）的“下载镜像”卡片：一条一行，左边是原地址的开头，右边是换成的地址。整张表是一个设置项 `nbook.plugins/mirrors`（[`runtime/plugin-sources.md`](../../../../../../../docs/specs/runtime/plugin-sources.md)）。

## 交互

- “加一条”（`data-plugin-mirror-add`）在末尾加一行空的，焦点到它的第一格；行尾的 × 去掉这一条。到了上限时“加一条”停用。
- 离开一行、按 Enter、去掉一条时写设置。整张表一起写，所以有一条只填了一格或地址不合规时先不写，并在那一行下面说明；正在填的时候不催。两格都空的行当作没有。
- 没写成时经页面上下文报告，框里留着用户填的字。
- 别处改了这项设置（另一个窗口、设置文件）时换成新的值，这里还没写进去的行随之丢掉。

## 数据

```ts
type Props = {
    /** 设置窗口给页面的上下文里写设置用到的两样。 */
    context: SettingWriteContext;
    settings: SettingsService;
};
```

定位：`data-plugin-mirrors`（根，也带 `data-settings-item`，搜索能落到这里）、`data-plugin-mirror`（一行）与其中的 `-from`、`-to`、`-remove`。

## 隐藏通道理由

- `state:local`：还没写进设置的几行。
- `state:inject`：经 `usePluginsText()` 与 `useText()` 取文字。
