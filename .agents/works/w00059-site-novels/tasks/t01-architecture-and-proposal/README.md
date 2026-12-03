---
schema: nbook.task/v2
taskId: t01-architecture-and-proposal
status: active
updated: 2026-12-03
---

# 站群蓝图与小说站完整设计提案

## 目标与范围

完成 `neurobook.net` 四板块站群顶层架构与官方小说站（`novels.neurobook.net`）的完整设计讨论，并起草正式设计提案（`docs/proposals/`），覆盖：

- 站群域名、OIDC 接入（含 `role`/资料投影与封禁同步取舍）、`nb-site-server` 新 Surface 与独立前端形态；
- 作品 / 分卷 / 章节 / 草稿工作区与不可变发布修订（版本管理、改稿、回滚与防膨胀策略）；
- 章节稳定身份、跨卷/卷内调序与发错章补救语义；
- 稳定段落锚点（`paragraph_key`）与改稿后的三阶段段落评论迁移与脱离兜底机制；
- 统一评论底座：第一版必须包含的**作品评论、章节评论、段落评论**（盖楼、计数、软删除、作者与管理员治理、限流），以及与未来“作品圈子”/论坛的边界；
- 统一上传管线（第一版 M1：在线编辑 + `.txt`/`.md` 批量与自动拆章预览确认；预留 NeuroBook `.zip` 项目包与客户端 OAuth 增量直推）；
- NeuroBook Markdown 方言发布净化（剥离 `<comment>` 批注、防 XSS）、存储分层（`novels.db` + `BlobStore`）、Nginx 与条款合规影响。

合同：本 Task 只做架构讨论与提案定稿，不改代码，不改既有 `implemented` Spec；提案获批后再另拆 ADR、`planned` Spec、前端设计评审与实现 Task。

## 当前状态

2026-12-03 经 `nbdev work new` 创建 `w00059-site-novels` 与本 Task，已记录开发者确认的四项关键取舍（`novels.neurobook.net`、同进程模块先行、M1 上传范围、公开与准入策略）以及第一版必含作品/章节/段落三类评论、作品圈子后置的要求。

正在就「不可变修订与版本管理、发错章调序、段落评论迁移与评论体系补充设计」向开发者做细化说明，待确认细节无异议后起草正式提案并做设计审查。

## 下一步

1. 开发者确认修订/版本管理、调序、段落评论迁移与三类评论模型的细节取舍（含第一版版本历史 UI 到什么程度、是否允许未登录只读/登录后评论、段评迁移策略与发错章选项）；
2. 起草 `docs/proposals/site-novels.md` 并在 `docs/proposals/README.md` 登记，按 `reviewing` 做独立设计审查；
3. 提案接受后，拆出 ADR、`planned` Spec、前端设计评审（`design-review`）与后端/前端/部署实现 Task。
