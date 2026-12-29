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

- **手动导入**：先经 `previewManualSnapshot` 生成逐行状态表（误贴小说正文时当场拒绝并说明原因），确认后才写入快照库；预览后改动任何字段都使预览作废，需重新预览。部分榜单单独呈现，不覆盖整榜。
- **导出与 Agent 失败**：语料导出成功后显示写出目录与复制按钮；Agent 因没有可用模型而发送失败时，错误旁给「模型设置」按钮。
- **StyleLab 与公开数表预演**：StyleLab 先列作品、章节、段落、书评四格计数与不导出的原因，字段样例默认收起；各自冻结预览对应的平台、快照切片与页范围，数表支持「仅当前页」与「当前筛选全部命中」两档切换，避免跨页或切格式误导出旧结果。
- **两阶段存储清理**：编辑截止日期即时作废旧预演并禁用执行按钮，重新预演后摘要与危险确认按钮均显式写出该截止日期。
- **零污染立项开书**：映射至 `contract-v1` 10 主类（跨类或未映射时要求作者明确点选，保留手动修改并联动兼容流派胶囊），私密对标与方向手记同选填公开作品简介物理隔离（私密手记仅进 `notes-private.json`，绝不写入作品公开简介 `project.json`；同步开书草稿仅传服务端脱作品名后的 `seedNote`），仅勾选的去作品名化原则进入 `notes-ai.json`。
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
