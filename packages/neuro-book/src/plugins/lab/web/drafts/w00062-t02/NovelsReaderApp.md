---
标签: [state:local]
标题: 小说站阅读器原型（第 2 轮）
---

# NovelsReaderApp

`w00062 t02` 第 2 轮可复用章节阅读器原型的 Component Lab 装配入口。将 `reader/reader-core.ts`、`NovelsReaderStage.vue`、`NovelsReaderBlockHtml.vue`、`NovelsReaderChrome.vue`、`NovelsReaderSettings.vue`、`NovelsReaderProgress.vue`、`NovelsReaderToc.vue`、`NovelsReaderListenBar.vue` 以及第 1 轮 `NovelsReadingComments.vue` 接在一起，演示沉浸式手机阅读、新控件体系、手势与热区判定、听书入口预留以及服务端净化后的 NeuroBook 方言 Markdown 块排版。

各子组件的完整 props / emit 契约、`ReaderSource` 扩展方式与正式实现分包建议见同目录 [`NovelsReader.md`](NovelsReader.md)。
