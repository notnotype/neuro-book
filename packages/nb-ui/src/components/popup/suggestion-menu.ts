/**
 * SuggestionMenu 的数据形状与选项 id。宿主的键盘移动与 `aria-activedescendant` 都要用到这里的扁平顺序，所以放在组件外面导出。
 */

export type SuggestionMenuItem = Readonly<{
    /** 在整个菜单里唯一 */
    id: string;
    label: string;
    iconClass?: string;
    /** 一张小图（例如表情），画在图标的位置；整个菜单有一项带图时图标列放宽到 24px */
    imageUrl?: string;
    /** 右侧的次要文字：快捷键、路径或一句说明；放不下时先截它 */
    hint?: string;
    /** 名称下面的第二行说明（次要色）；选项用 `aria-describedby` 指向它 */
    description?: string;
    /** 只在当前（高亮）行的行尾画成键帽的提示，如 `↵`；有一项带它，每行都留出这一列。键帽读屏不读 */
    activeHint?: string;
    disabled?: boolean;
    /** 当前值：行尾画勾（可搜索的下拉用它标出已选项）。 */
    checked?: boolean;
    /** 行尾的状态图标；同一个菜单有一项带它时每行都留出这一列。 */
    status?: SuggestionMenuStatus;
}>;

/** 一项的状态：图标加意思。指针停在图标上显示 `label`，读屏把它读在名称后面。 */
export type SuggestionMenuStatus = Readonly<{
    label: string;
    /** Iconify 类名；`busy` 时不用 */
    iconClass?: string;
    /** 进行中：画转圈代替图标 */
    busy?: boolean;
    /** 缺省 neutral（次要色） */
    tone?: "neutral" | "warning" | "danger";
}>;

export type SuggestionMenuGroup = Readonly<{
    id: string;
    /** 分组标题；缺省时不画标题行 */
    label?: string;
    items: readonly SuggestionMenuItem[];
}>;

/** 贴光标时宿主给的虚拟锚点：每帧都会重新读一次矩形。 */
export type SuggestionMenuAnchor = Element | {getBoundingClientRect: () => DOMRect; contextElement?: Element};

export type SuggestionSide = "auto" | "top" | "bottom";

/**
 * 第 `index` 个可选项的 DOM id。`index` 按分组的输入顺序跨组累计，只数可选项（不数禁用项与分组标题），
 * 和宿主键盘移动用的扁平顺序（`suggestionMenuOptions`）一致。
 */
export function suggestionOptionId(menuId: string, index: number): string {
    return `${menuId}-option-${String(index)}`;
}

/** 按显示顺序排开的可选项，宿主的上下键在它上面移动；下标就是 `suggestionOptionId` 的 `index`。 */
export function suggestionMenuOptions(groups: readonly SuggestionMenuGroup[]): SuggestionMenuItem[] {
    return groups.flatMap((group) => group.items.filter((item) => item.disabled !== true));
}
