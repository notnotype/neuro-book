---
标签: [state:local, state:inject]
标题: 扫榜工具与生态交接浮窗组
验证入口: RadarDashboard
---

# RadarDialogs

统一承载扫榜采风看板六类按需唤起的非模态工具与交接浮窗（`FloatingWindow`）：Mode C 离线快照两步预览导入、StyleLab 语料包中文摘要与按需单行样例导出、带依据 Markdown 简报与防公式注入 CSV/JSON 公开数表导出、数据源定时直采与两阶段存储清理、零竞品污染立项开书交接，以及交由 Agent 深析前的结构化引用预览卡。

## 布局

按 `controller.activeDialog` 受控打开对应单实例 `FloatingWindow`，开窗期间不遮挡底层榜单与单书伴读岛，方便作者边看数据边填写立项方向或核对导出摘要；每个含输入控件的窗口均显式绑定 `dirty`。

## 交互

- **Mode C 导入**：先经 `previewManualSnapshot` 生成逐行状态表（误贴普通小说正文时识别 `not-a-board-snapshot` 当场拒绝），确认后才写入快照库。
- **StyleLab 预演**：默认只展示入选书章、排除项与 `private_local_research` 权限中文摘要，仅在点击「展开单行字段样例预览」时才按需拉取并展示单行 JSONL 结构样例。
- **零污染立项开书**：映射至 `contract-v1` 10 主类（跨类或未映射时列出候选由作者点选，绝不强填），新书书名与一句话方向手记初始恒为空串（绝不预填竞品书名或简介），对标母本备忘默认路由至 `.nbook/writing/notes-private.json`（0 Token 隔离），仅勾选的去作品名化原则进入 `.nbook/writing/notes-ai.json`。
- **Agent 深析预览**：展示即将发送的只读 `sliceIds[]` 与 `workUid` 引用文本，确认后才唤起会话。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarDialogsProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 slots、无 expose。

## 状态

- 各浮窗入退场统一消费 `FloatingWindow` 的 `--motion-dialog` / `--motion-dialog-leave` 与 `--ease-layout`；提交按钮使用原地 `loading` 状态，不推挤窗体高度。

## 不支持

- 不支持绕过解析预览直接落盘 Mode C 原始文本。
- 不支持将对标竞品书名或正文拷贝进新书标题或 AI 便签。

## 隐藏通道理由

- `state:local`：持有复制成功短暂状态标记。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
