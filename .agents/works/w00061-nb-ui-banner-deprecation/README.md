---
schema: nbook.work/v1
workId: w00061-nb-ui-banner-deprecation
issueId: null
status: active
updated: 2026-12-07
---

# nb-ui Banner 退役与零位移提示迁移

## 目标

按 ui-development-spec.md 第 3 节第 4 条（状态变化不推动周围内容）退役随状态插拔文档流的 @notnotype/nb-ui Banner 组件，将现有调用方按语义迁移到固定状态槽、边缘浮层、NotificationStack 或原地失败态。
