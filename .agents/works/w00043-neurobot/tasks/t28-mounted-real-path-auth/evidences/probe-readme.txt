t28 探针（master 090e5d60c 上跑，只打印落点、不断言）。在 packages/neuro-book 下运行：
  bun test /tmp/w00043-t28/probe/a-link-write.test.ts
  bun test /tmp/w00043-t28/probe/b-eexist-adopt.test.ts
  bun test /tmp/w00043-t28/probe/c-batch-transfer.test.ts
common.ts：真实 nbook.files（settingsWorld）+ nbook.agent 的真实 sessions:// 声明（agentSchemes(...).sessions，只把根列出的依赖换成空的）
+ 照 t09 第二稿写的 bots:// 授权；authorize 外包一层只记录调用。
b 用 mock.module 包 node:fs/promises 的 mkdir，在 mkdir 前一刻放链接造出 EEXIST 时序（探针专用；产品测试改用方案 authorize 回调在“判过、mkdir 之前”放链接）。
结论：
  a：会话 s1 写 home/up/x.md、home/up/new/x.md 落在会话目录根，home/up/home/attachments/y.txt 落进宿主写的 attachments/；bots 同样落在 bot 根；authorize 只按字面调一次。
  b：建 home/new 时被换成指向根的链接，x.md 落在会话目录根（bots 同样），ok。
  c：浏览器一批 [home/L→home/N, home/f.md→home/N/f.md] 两项 done，f.md 落在会话目录根；复制同；bots 的 avatar.webp 落在根。对照（父路径预检时已是链接）整批 protected-path。
