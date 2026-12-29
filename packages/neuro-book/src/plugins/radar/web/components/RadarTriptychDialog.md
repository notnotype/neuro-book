---
标签: [state:local, state:inject]
标题: 黄金三章并排对照浮窗
验证入口: RadarDashboard
---

# RadarTriptychDialog

面向 2–4 本同平台作品的「黄金三章」横向并排拆解浮动窗口（`FloatingWindow`）：按真实可读叙事章序对齐展示每本书的开篇首段、章末悬念尾段、篇幅与对话占比、章内互动峰值段、自动配对抽取的同章同长度档普通过渡段对照、可见章评摘要与作者本人结构化研究手记（`我的判断 / 反例 / 待验证`），并提供零原文泄漏的带依据 Markdown 选题简报导出与赛道立项开书入口。

## 布局

由非模态可拖拽缩放 `FloatingWindow`（默认宽 `1120px`，窄屏自动收窄贴合视口）承载：
- 顶部操作带：对照说明文字、一键复制/导出带依据 Markdown 简报按钮与 `＋ 以此对照赛道立项开书` 按钮。
- 横向对照区：按入选作品数分 `2–4` 列（窄屏单列堆叠），自上而下依次对齐第 1、2、3 真实章号卡片；遇到未采或未授权 VIP 锁章时原位渲染锁章缺口卡（绝不跳章拿第 4 章冒充第 3 章）。
- 列底研究手记区：每列底部独立承载标签选块（`ChoiceGroup`：`我的判断 / 反例 / 待验证`）、手记文本框与保存按钮。

## 交互

- 打开时清空上一组对照的数据并锁定当时的快照；只有最后一次打开的请求能写回。向下滚动时各列书名表头吸顶。
- 切换手记标签并输入个人判断点击保存，自动按 `studyKey + workUid` 隔离持有草稿（保存单列不清空其余列未提交手记）并锁定当前 `sliceIds` 写入应用级研究记录；点击导出简报时携带同一 `studyKey` 合并输出对照手记。
- 无段评平台或实测零段评章节自动降级展示章中中性叙事摘段，绝不展示伪造的“0 评互动峰值段”。
- 对存在未采开篇章节的作品点击「补采此书开篇章节」，顺序定位回单书伴读岛并弹出真实目录预演。
- 有未保存手记草稿时 `FloatingWindow` 的 `dirty` 为真，请求关闭时自动弹出未保存确认。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarTriptychDialogProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 slots、无 expose；未声明 attrs 落到 `FloatingWindow`。

## 状态

- 浮窗开合动画由 `FloatingWindow` 消费 `--motion-dialog` / `--motion-dialog-leave` 与 `--ease-layout`。
- 段落引文消费宋体 `--font-display`，章评引文消费楷体 `--font-emphasis`（零左侧粗装饰色条、零中文斜体）。

## 不支持

- 不接受跨平台异口径作品并排混画。
- 导出的 Markdown 简报不包含章节正文全文、读者评论原文或本机路径。

## 隐藏通道理由

- `state:local`：持有各作品列尚未提交的手记草稿与标签选择。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
