---
标签: [state:inject]
别名: ["自动压缩设置", "Compaction Settings"]
---

# CompactionPage

设置窗口“服务商与模型”页里的“对话太长时”：到多长就自动压缩（[`models/service.md`](../../../../../../../docs/specs/models/service.md) 输出 17）。段标题由设置窗口画。

## 布局

一张卡片一行：右边是无底槽、分开排布的浮纸单选小块（`role="radiogroup"`：留出余量、按比例、定死长度，选中项单独浮起并带细强调描边），后两种再跟一个数字框，单位分别是 % 与 token。放不下时数字框换到下一行。

## 状态

- 换到“按比例”“定死长度”时先写下 80%、96,000 token，再由用户改；换回“留出余量”不带数。
- “留出余量”平时没有数字框。设置文件里给它写了窗口大小时显示那个数，清空就回到按模型自己的窗口算。
- 只有所有作品共用的一份，看着一本书时由设置窗口锁住。

## 数据

```ts
type Props = {context: SettingsPageContext; settings: SettingsService};
```

分段控件带 `data-compaction-mode`，数字框带 `data-compaction-value`。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取。
