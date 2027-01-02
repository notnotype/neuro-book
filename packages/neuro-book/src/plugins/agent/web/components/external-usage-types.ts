/** 外部 Agent 用量页底部「其余可用模型」候选项类型（供浏览器入口与 `.vue` 共用，不经 `.vue` 导出避免后端类型检查报错）。 */
export interface StandbyCandidate {
    readonly key: string;
    readonly iconId: string | null;
    readonly name: string;
    readonly originText: string;
    readonly actionLabel: string;
    readonly onPick: () => void;
}
