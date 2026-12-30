/** 浮签（`AgentSlipCard`）右侧的一个按钮。 */
export interface SlipAction {
    readonly id: string;
    readonly label: string;
    /** 一张签至多一个 `primary`。 */
    readonly look: "primary" | "secondary" | "ghost";
    readonly disabled?: boolean;
    /** 落在按钮上的 `data-*`：各张卡用自己的名字，外壳不认识它们。 */
    readonly attrs?: Readonly<Record<string, string>>;
}
