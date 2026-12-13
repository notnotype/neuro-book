/** 摘要行里一枚已选条件的芯片：`id` 由调用方定，移除时原样交回。 */
export interface DiscoverChip<Id extends string = string> {
    readonly id: Id;
    readonly label: string;
    /** 读屏名称：写明移除的是哪一项。 */
    readonly removeLabel: string;
}
