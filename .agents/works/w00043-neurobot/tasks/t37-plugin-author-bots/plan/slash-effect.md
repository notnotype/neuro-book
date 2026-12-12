# t37 关键设计 3.4：斜杠命令效果的校验与提示（plan.md 的切片 S3）

路径相对 `packages/neuro-book/`；计划正文 [plan.md](../plan.md) 只留摘要，这里是实施细节。

## 3.4 斜杠命令效果（pkg/src/plugins/agent/）
- `shared/slash-effect.ts`（新）：`SlashEffectSchema` 三种：`open-session`（sessionId 非空）、`submit`（text 非空）、`notice`（text 是非空字符串、文字引用或非空语言映射，即 `Text`；空串与读不出文字的值不收）。导出 `SlashEffect`、`isSlashEffect`、构造函数 `slashNotice`、`slashSubmit`、`slashOpenSession`（返回 `{value: SlashEffect}`，空字符串与空映射抛 `RangeError`）。一条对照测试用同一组样例核对 `isSlashEffect` 的 notice 文字判断与 nb-ui 的 `isText` 一致。
- 类型对照：写在 `slash-effect.test.ts`，把三个构造函数的返回值赋给 `{value?: JsonValue}`（`satisfies` 或赋值），靠 `bun run typecheck` 钉住（后端 tsc 查测试文件）；`ns?`、`params?` 在 `exactOptionalPropertyTypes` 下编不过时，收窄 `SlashEffect` 的写法，不放宽 JSON 类型。S3 第一步做。
- 服务端出口（F3 的改法）：`agent/backend/remote.ts` 的 `runSlashCommand`（:218）拿到内核的成功结果后，值不是 `null` 且 `!isSlashEffect(value)` 时：经同文件已有的 `report` 写服务端诊断 `slash-effect-invalid`（带会话、命令名、`written`、值的 JSON 摘要，截断到 200 个字符；`written` 为 `now`、`later` 时消息注明写入已生效），并交回已有的失败码 `slash-command-invalid-output`。不改合同、不升版本，内核不动。重发同一个 `commandId` 内核交回同一个成功结果，这里再判一次，结果一致。
- 浏览器：`web/session-host.ts` 把 `slash-command-invalid-output` 映射到新键 `conversation.slash.invalidOutput`（内核自己的该码，例如值超过 16 KiB 或写了没声明的事件，也走它）；:1941-1944 的 `Value.Check` 改成 `isSlashEffect` 作兜底（旧服务端、版本错开时），同键、不记浏览器诊断；notice 的文字补命名空间后仍读不出（`scopedText` 返回 null 且没有 `later`）也走同键，不再清掉“正在执行”。SLASH_EFFECT 常量删除，改引 shared。
- 文案（zh-CN 与 en-US 各一份，占位只有 `name`，locales 测试核对）：zh「/{{name}} 已执行，但插件交回的内容有问题，结果没有显示」；en「/{{name}} ran, but what the plugin returned can't be shown」。说明已执行、不引导重试；作者向的原因只在诊断与 README。`failed` 键留给 `slash-command-threw`。
- SDK：src/sdk/agent.ts 再导出三个构造函数、`isSlashEffect`、类型 `SlashEffect`；JSDoc 写清三种形状；surface.test.ts 的 `./agent` 闭包多一个文件。
- 不变量：内核（nb-harness）与 `SlashReturn` 不动；session-host.test.ts:4443、4466 断言旧键，随这一片改。
