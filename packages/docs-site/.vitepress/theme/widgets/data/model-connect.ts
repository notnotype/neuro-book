/**
 * T4“练习版连接卡”的数据：六家服务商、测试连接成功时的两句话，以及六种报错在应用里的原文、真正原因与下一步。
 * 报错原文取自应用首次引导的连接步骤；这张卡不联网，测试过程是假的。等价块逐行核对（widget-equivalence.test.ts）。
 */

export interface Provider {
  id: string;
  name: string;
  /** key：填密钥；local：填本机地址；custom：另填服务名称与接口地址 */
  kind: "key" | "local" | "custom";
}

export const PROVIDERS: readonly Provider[] = [
  { id: "deepseek", name: "DeepSeek", kind: "key" },
  { id: "openai", name: "OpenAI", kind: "key" },
  { id: "claude", name: "Claude", kind: "key" },
  { id: "gemini", name: "Gemini", kind: "key" },
  { id: "ollama", name: "本机 Ollama", kind: "local" },
  { id: "custom", name: "自定义", kind: "custom" },
];

export const NOTICE = "这是文档里的练习卡，不会联网。请不要把你的真实密钥贴进网页。";
export const PRACTICE_KEY = "sk-practice-这是练习用的假密钥-0000";
export const OLLAMA_URL = "http://localhost:11434/v1";
export const LATENCY = "已连通（186 毫秒）";
export const defaultLine = (name: string) => `${name} 已设为默认写作帮手`;

export interface ConnectError {
  button: string;
  message: string;
  cause: string;
  fix: string;
}

export const ERRORS: readonly ConnectError[] = [
  {
    button: "密钥不对",
    message: "密钥不对或没有权限，检查后再测一次。",
    cause: "密钥少复制了一截、多带了空格、已被删掉，或把国内站/国际站的密钥混用了",
    fix: "回服务商开放平台重新复制完整密钥再贴；有地区区分的服务商（如 Moonshot、MiniMax）确认地区没选错",
  },
  {
    button: "额度用完了",
    message: "这个密钥的额度用完了，或者请求太频繁，稍后再试。",
    cause: "开放平台余额不足（402/quota），或短时间请求触发限流（429）",
    fix: "去开放平台检查余额并少量充值；若余额充足，等一分钟再试",
  },
  {
    button: "连不上网",
    message: "连不上服务商，检查网络后再测一次。",
    cause: "断网、目标服务商需要代理，或代理设置不通",
    fix: "能直连的先换 DeepSeek 测通；连 OpenAI / Claude / Gemini 时到 设置 → 通用 → 网络 配置代理并点“测试代理”",
  },
  {
    button: "找不到地址",
    message: "找不到这个地址，检查接口地址后再测一次。",
    cause: "自定义或中转站接口地址少写了 /v1 或拼错了",
    fix: "对照服务商文档核对完整地址（例如 https://example.com/v1），或在服务商设置里点“协议检测”",
  },
  {
    button: "没找到可用模型",
    message: "已连上，但没有找到能用的模型。到设置里的“服务商与模型”添加模型后再设为默认。",
    cause: "通道通了，但服务商没返回标准模型清单或列表为空",
    fix: "打开 设置 → AI → 服务商与模型，进入该服务商手动添加模型 ID，再到“模型角色”绑给主力",
  },
  {
    button: "没说能读多长",
    message: "已连上，但服务商没有说明模型能读多长的文章。到设置里的“服务商与模型”补上后再设为默认。",
    cause: "常见于本机 Ollama / LM Studio 等不返回上下文窗口大小的服务",
    fix: "打开 设置 → AI → 服务商与模型，给该模型手动补填上下文窗口（如 32768 或 128000）后启用并设为默认",
  },
];

export function modelConnectFacts(): string[] {
  return [
    NOTICE,
    PROVIDERS.map((p) => p.name).join(" / "),
    OLLAMA_URL,
    LATENCY,
    defaultLine("DeepSeek"),
    `试错按钮：${ERRORS.map((e) => e.button).join(" / ")}`,
    ...ERRORS.map((e) => `| ${e.message} | ${e.cause} | ${e.fix} |`),
  ];
}
