---
标签: [state:inject]
验证入口: ConnectPanel
---

# PickProvider

接上模型面板的选一家页（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。选一家（输出 1）：最上面是推荐的 DeepSeek，标“推荐”，下面一行写“国内直连”与读 10 万字约多少钱（取不到单价就只写“国内直连”）；然后是 Kimi、智谱 GLM、OpenAI、Gemini 四行，要开代理的在行尾写“要开代理”；底部“别的接法”。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

```ts
type PickProviderProps = {
    templates: readonly Template[];
    /** 推荐那家常用模型的单价；null 时不写价钱。 */
    recommendedPrice: readonly [number, number, number, number] | null;
};

type PickProviderEmits = {
    /** 点推荐卡或一行，带目标（模板 id）。 */
    choose: [target: string];
    /** 点“别的接法”。 */
    others: [];
};
```

文案经 `useModelsText()` 取注入的翻译端口。

## 状态

推荐卡与行的悬停底色、阴影在 `--motion-fast` 内过渡。
