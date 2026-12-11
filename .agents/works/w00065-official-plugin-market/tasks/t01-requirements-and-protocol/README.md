---
schema: nbook.task/v2
taskId: t01-requirements-and-protocol
status: active
updated: 2026-12-11
---

# 需求与市场协议讨论

## 目标与范围

与开发者定下官方插件市场的需求与协议，写成提案（`docs/proposals/`），接受后再拆实现 Task。要定的事：

1. **范围**：第一版只上插件，还是连 Skill、Profile 一起（w00037 t01 曾列三者）。
2. **发布者与命名空间**：插件 id 是 `publisher.name`；发布者名怎样与账号站的账号绑定、谁能占哪个发布者名、团队发布者。
3. **作者怎么发布**：`nbooke publish` 带令牌上传已打好的包，还是市场去拉 GitHub Release；令牌由账号站签发的形式。
4. **审核与扫描**：照 VS Code 的杀毒扫描、检测与审核，自动检查哪些（清单校验、体积、杀毒、密钥泄露），人工审核放在首发前还是事后下架；封禁怎么操作、记什么理由。
5. **索引协议**：`nbook.marketplace/v1` 单个文件随插件数变大后要不要分页或分文件（会改客户端）；发布后多久进索引；静态生成还是动态出。
6. **签名**：签什么（整份索引、每个版本的包）、算法、信任根放在应用里的形式、换钥；客户端开启校验另起 Task。
7. **存储与下载**：包文件放哪里（站点文件卷、对象存储）、2 核 2 GB 机器上的下载带宽与限流、镜像。
8. **网页**：市场的公开浏览页要不要随第一版做（要做就走设计评审）。
9. **评分与评论**：随社区另定，还是第一版就留接口。

合同：新能力，提案接受后另写 Spec；客户端合同 `runtime.plugin-marketplace` 只在协议需要改格式时动。

## 已定的事（开发者 2026-12-11，对 [讨论稿](discussion.md) 的答复）

1. 作者要先在 NeuroBook 官方站（账号站）注册账号才能发布；登记 GitHub 仓库、市场定时取 Release 的目录型做法照推荐。
2. 包的存放两种都支持：市场可以存副本并自己提供下载，但流量有限，这个功能先做好、不开；默认用外链，索引里的下载地址指向 GitHub 等原处。
3. 审核同意推荐：自动检查全过才收录；一个插件第一次收录前要管理员批准，之后的版本自动收录；管理员可下架、封禁；不跑杀毒。
4. 第一版就要签名：允许外链，包从别人的地方下载。主会话补充：外链包的完整性已由索引里的 sha256 钉住，签名要保护的是索引本身（经镜像、CDN 或被篡改的服务器取到的索引），所以签索引即可，包不另签。
5. 其余（范围只上插件、发布者名规则、索引沿用 v1 单文件、评分评论不做、作为 `nb-site-server` 的 `market` 模块）按推荐。
6. 后续任务：NeuroBook 插件界面的 UI 重做与优化（[t05](../t05-plugin-page-ui-redo/README.md)）、官方市场站的前端（[t04](../t04-market-site-frontend/README.md)）；另由本 Task 的结论拆出服务端（[t02](../t02-market-server/README.md)）与客户端验签（[t03](../t03-client-index-signature/README.md)）。

7. 提案初稿（`docs/proposals/official-plugin-market.md`，未提交）的三条待定项按推荐（开发者 2026-12-11）：签名私钥放在服务器上；一个账号至多 3 个发布者名；第一版只收稳定版。
8. 开发者 2026-12-11 提出（已答复，结论写进提案第 4.3、4.6、4.7 节）：验证仓库还是验证产物（倾向验证产物，签名应落在某个产物上）；设计是否太严格；第三方市场要不要允许签名（倾向允许、不强制）。为此派了独立设计子代理，并补调研 VS Code 与 Claude Code 的做法。

## 当前状态

2026-12-11 完成。开发者确认提案第七节的两条转人工情形后接受提案。产出：

- 提案 [`official-plugin-market.md`](../../../../../docs/proposals/official-plugin-market.md)（accepted）；
- [ADR 0071](../../../../../docs/adr/0071-official-plugin-market-artifacts-and-signed-index.md)；
- planned Spec [`site/market.md`](../../../../../docs/specs/site/market.md)（新建）；
- [`runtime/plugin-marketplace.md`](../../../../../docs/specs/runtime/plugin-marketplace.md) 的签名条目（输出 18 到 22、两个失败码、场景 11 到 13，均 planned）；
- [`site/operations.md`](../../../../../docs/specs/site/operations.md) 的输出 16 与配置（planned）。

过程材料：[讨论稿](discussion.md)、[独立设计](evidences/independent-design.md)、[设计审查第 1 轮](evidences/design-review-r1.md)、两份[调研](../../research/)。

## 下一步

无。实现见 [t02](../t02-market-server/README.md)（服务端）与 [t03](../t03-client-index-signature/README.md)（客户端验签）；界面见 t04、t05。
