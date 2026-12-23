/** 读卡的上限（docs/specs/roleplay/card-import.md 的“输入与前置条件”）：超过哪一项都拒绝整个文件并说明是哪一项。 */
export interface CardLimits {
    readonly fileBytes: number;
    readonly jsonBytes: number;
    readonly jsonDepth: number;
    readonly entries: number;
    readonly textChars: number;
}

export const CARD_LIMITS: CardLimits = {
    fileBytes: 50 * 1024 * 1024,
    jsonBytes: 16 * 1024 * 1024,
    jsonDepth: 64,
    entries: 5000,
    textChars: 200_000,
};
