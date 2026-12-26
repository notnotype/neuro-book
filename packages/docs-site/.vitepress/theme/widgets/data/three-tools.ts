/**
 * T1“同一场改稿，三种工具”的数据：同一段第 38 章正文与同一句需求，三种工具各自的过程与四个维度的差异。
 * 场景是教学用的示意（不是真实运行记录）；等价块逐行核对（widget-equivalence.test.ts）。
 */

export const PASSAGE = "她从口袋里摸出那把旧钥匙，对妹妹笑了笑：“走，回老房子看看。”";
export const REQUEST = "帮我检查这一段有没有设定打架，顺便把对话语气改冷一点。";

/** NeuroBook 一栏收尾的审批卡：语气改冷，同时去掉第 12 章已经丢了的钥匙 */
export const NBOOK_DIFF = { del: PASSAGE, add: "她摸了摸空荡荡的口袋，没看妹妹：“老房子，回去看看。”" };

export const DIMENSIONS = ["查随剧情变化的设定", "防角色/AI 剧透", "修改正文的可控性", "作品文件的归属"] as const;

export interface Tool {
  id: string;
  name: string;
  /** 表头里的全名 */
  header: string;
  scene: string;
  cells: readonly string[];
  /** 这一种工具的结果是好是坏，决定场景条的颜色 */
  tone: "bad" | "warn" | "ok";
}

export const TOOLS: readonly Tool[] = [
  {
    id: "web",
    name: "普通文档 + 网页 AI",
    header: "普通文档 + 网页 AI",
    tone: "bad",
    scene: "要手动全选复制 3 个窗口（设定文档、第 12 章、第 38 章）；AI 没读到第 12 章的遗失记录，顺着写“她熟练地转动钥匙”，改完还要手工覆盖回原稿。",
    cells: [
      "需要手动把设定文档和前文章节粘进网页；长篇一多 AI 容易漏读或胡猜",
      "设定全塞进上下文，AI 极易让不知情的角色说出秘密",
      "网页吐出整段重写，手动复制粘回，容易覆盖原稿",
      "容易散落在网页历史或封闭云端格式里",
    ],
  },
  {
    id: "local",
    name: "普通本地编辑器",
    header: "普通本地编辑器（如 Markdown 笔记软件）",
    tone: "warn",
    scene: "文件安稳留在硬盘上；全文搜索“钥匙”列出 14 处句子，但算不出“第 12 章之后才丢、妹妹当时不在场”。",
    cells: [
      "只能按关键词全文搜，无法自动算出“第 38 章此刻钥匙还在不在”",
      "靠人脑翻笔记核对谁在场、谁知道",
      "纯手工修改，安全但重复劳动重",
      "开放的本地文件夹，随时可拷走",
    ],
  },
  {
    id: "nbook",
    name: "NeuroBook",
    header: "NeuroBook",
    tone: "ok",
    scene: "星璃读本地作品目录与世界引擎在第 38 章算出的快照，标出“钥匙第 12 章已遗失（附原句溯源）”与“妹妹对该秘密仍处于不知道”，递出一张红绿 diff 审批卡，等你点头才落盘。",
    cells: [
      "世界引擎按章节重放变化，直接算出第 38 章那一刻的状态与出处",
      "秘密与知情按角色和读者分开记账，写到哪章查哪章",
      "默认直接改，改了哪里看得见；切到“执行前先问”后，改稿、改设定前弹出红绿 diff 审批卡，点头才落盘",
      "同样是本机普通文件夹（UTF-8 Markdown + 透明清单），随时可备份或用 Git 管理",
    ],
  },
];

export function threeToolsFacts(): string[] {
  return [
    PASSAGE,
    REQUEST,
    `| 维度 | ${TOOLS.map((t) => t.header).join(" | ")} |`,
    ...DIMENSIONS.map((d, i) => `| ${d} | ${TOOLS.map((t) => t.cells[i]).join(" | ")} |`),
    ...TOOLS.map((t) => `${t.name}：${t.scene}`),
    `NeuroBook 递出的审批卡：删 ${NBOOK_DIFF.del}，加 ${NBOOK_DIFF.add}`,
  ];
}
