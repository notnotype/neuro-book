// 只为把 aria-attributes.ts 里的模板类型补充带进每个导入组件的程序，运行时没有内容。
import type {} from "./aria-attributes";

export {default as Button} from "./controls/Button.vue";
/** @deprecated 新页面改用 `Button` / `IconButton` + 轻量剪贴板逻辑（L1 令牌 + Tailwind 原子排版），避免在基础库维护固定组合外壳。 */
export {default as CopyButton} from "./controls/CopyButton.vue";
export {default as DropdownMenu} from "./popup/DropdownMenu.vue";
export {default as FilterBar} from "./controls/FilterBar.vue";
export {default as IconButton} from "./controls/IconButton.vue";
export {default as Menubar} from "./popup/Menubar.vue";
export {default as SegmentedControl} from "./controls/SegmentedControl.vue";
export {default as Switch} from "./controls/Switch.vue";
export {default as Tabs} from "./controls/Tabs.vue";
export {default as ViewSwitch} from "./controls/ViewSwitch.vue";
export {useTabsAdapt} from "./controls/useTabsAdapt";
/** @deprecated 新页面改用 L1 语义令牌 + Tailwind 原子类自由排布徽标/角标，不再复用带 scoped CSS 锁死样式的封闭壳。 */
export {default as Badge} from "./display/Badge.vue";
/** @deprecated 新页面改用 `nb-markdown` 渲染层或 L1 `--syntax-*` 令牌 + Tailwind 原子排版。 */
export {default as CodeBlock} from "./display/CodeBlock.vue";
/** @deprecated 新页面按场景在 L3 自由排布空态插画、文案与动作，不再复用固定居中占位壳。 */
export {default as EmptyState} from "./display/EmptyState.vue";
/** @deprecated 新页面直接用原生 `<kbd>` + L1 表面令牌（`--bg-subtle`、`--border-color`、`--font-mono`）与 Tailwind 原子类。 */
export {default as Kbd} from "./display/Kbd.vue";
/** @deprecated 新页面直接用 `role="progressbar"` + L1 `--accent-main` 令牌与 Tailwind 原子排版。 */
export {default as Progress} from "./display/Progress.vue";
/** @deprecated 新页面直接用 Tailwind `animate-pulse bg-[var(--bg-subtle)]` 贴合真实卡片/纸面结构绘制骨架屏。 */
export {default as Skeleton} from "./display/Skeleton.vue";
/** @deprecated 新页面直接用 `<span class="i-lucide-loader-2 animate-spin" role="status" />` 等原子实现。 */
export {default as Spinner} from "./display/Spinner.vue";
/** @deprecated 新页面直接用原生 `<table>` + L1 分隔线/表头令牌与 Tailwind 原子排版。 */
export {default as Table} from "./display/Table.vue";
/** @deprecated 新页面改为无头分页状态 + L3 自由表格/卡片列表排版，不再在基础库维护封闭数据表外壳。 */
export {default as DataTable} from "./display/DataTable.vue";
export {default as AlertDialog} from "./feedback/AlertDialog.vue";
export {default as ContextMenu} from "./popup/ContextMenu.vue";
export {default as ModalDialog} from "./feedback/ModalDialog.vue";
export {default as FloatingShell} from "./feedback/FloatingShell.vue";
export {default as FloatingWindow} from "./feedback/FloatingWindow.vue";
export {default as Drawer} from "./feedback/Drawer.vue";
export {default as SidePanel} from "./feedback/SidePanel.vue";
/** @deprecated 新页面直接组合 L2 `Tooltip` + 图标按钮或说明角标，不再使用封闭组合壳。 */
export {default as InfoTip} from "./feedback/InfoTip.vue";
/** @deprecated 新页面直接用 L1 `--status-*-bg` / `--status-*-border` 令牌 + Tailwind 原子类实现场景化提示条。 */
export {default as Notification} from "./feedback/Notification.vue";
export {default as NotificationStack} from "./feedback/NotificationStack.vue";
export {default as Popover} from "./feedback/Popover.vue";
export {default as QuickPick} from "./popup/QuickPick.vue";
export {default as AnchoredPopover} from "./popup/AnchoredPopover.vue";
export {default as SuggestionMenu} from "./popup/SuggestionMenu.vue";
export {suggestionMenuOptions, suggestionOptionId} from "./popup/suggestion-menu";
export {default as Tooltip} from "./feedback/Tooltip.vue";
export {default as Collapsible} from "./layout/Collapsible.vue";
/** @deprecated 新页面直接用 L2 `Collapsible` 动效原语 + L1 令牌与 Tailwind 原子排版自由绘制卡片外壳。 */
export {default as CollapsibleCard} from "./layout/CollapsibleCard.vue";
/** @deprecated 新页面直接用 L2 `Collapsible` 动效原语 + L3 自由行排版，或下沉为领域私有组件。 */
export {default as CollapsibleRow} from "./layout/CollapsibleRow.vue";
export {default as OverlayScrollbar} from "./layout/OverlayScrollbar.vue";
export {default as Separator} from "./layout/Separator.vue";
/** @deprecated 新页面直接用原生 `<a>` / `RouterLink` + L1 `--accent-text` 令牌与 Tailwind `hover:underline`。 */
export {default as Link} from "./navigation/Link.vue";
export {default as CheckboxGroup} from "./form/CheckboxGroup.vue";
export {default as Checkbox} from "./form/Checkbox.vue";
export {default as ChoiceGroup} from "./form/ChoiceGroup.vue";
export {default as Field} from "./form/Field.vue";
export {NB_FIELD_CONTEXT_KEY, useFieldContext} from "./form/field-context";
export type {Align, ControlSize, Orientation, OverlayCloseReason, Side, Tone} from "./shared-types";
export type {FieldContext} from "./form/field-context";
export {default as DateInput} from "./form/DateInput.vue";
export {default as Input} from "./form/Input.vue";
export {default as NumberInput} from "./form/NumberInput.vue";
export {default as TagInput} from "./form/TagInput.vue";
export {default as SearchSelect} from "./form/SearchSelect.vue";
export {default as Select} from "./popup/Select.vue";
export {default as Textarea} from "./form/Textarea.vue";
export {default as RadioGroup} from "./form/RadioGroup.vue";
export {default as Slider} from "./form/Slider.vue";

export type {ButtonSize, ButtonVariant} from "./controls/Button.vue";
export type {CopyButtonState} from "./controls/CopyButton.vue";
export type {PopoverReference} from "./feedback/Popover.vue";
export type {PopoverCollisionBoundary} from "./popup/popover-anchor";
export type {DropdownMenuItemData, DropdownMenuItemType} from "./popup/dropdown-menu.types";
export type {FilterBarOption, FilterBarSize, FilterBarValue} from "./controls/FilterBar.vue";
export type {IconButtonSize, IconButtonVariant} from "./controls/IconButton.vue";
export type {FocusRingStyle} from "./controls/focus-ring";
export type {MenubarItemData, MenubarMenuData} from "./popup/Menubar.vue";
export type {SegmentedControlOption, SegmentedControlSize, SegmentedControlValue, SegmentedControlVariant} from "./controls/SegmentedControl.vue";
export type {SwitchSize} from "./controls/Switch.vue";
export type {TabsItem, TabsSize, TabsVariant} from "./controls/Tabs.vue";
export type {ViewSwitchOption, ViewSwitchSize, ViewSwitchValue} from "./controls/ViewSwitch.vue";
export type {BadgeSize, BadgeTone, BadgeVariant} from "./display/Badge.vue";
export type {CodeBlockLine} from "./display/CodeBlock.vue";
export type {KbdFamily, KbdSize, KbdTone} from "./display/Kbd.vue";
export type {ProgressSize, ProgressTone} from "./display/Progress.vue";
export type {SkeletonShape} from "./display/Skeleton.vue";
export type {SpinnerSize} from "./display/Spinner.vue";
export type {TableColumn, TableDensity} from "./display/Table.vue";
export type {AlertDialogSize, AlertDialogTone} from "./feedback/AlertDialog.vue";
export type {ContextMenuCloseReason, ContextMenuItem} from "./popup/context-menu.types";
export type {ModalDialogCloseReason, DialogSize} from "./feedback/ModalDialog.vue";
export type {FloatingShellCorner, FloatingShellMode, FloatingShellPosition} from "./feedback/FloatingShell.vue";
export type {FloatingWindowCloseReason} from "./feedback/FloatingWindow.vue";
export type {DrawerCloseSize, DrawerDirection} from "./feedback/Drawer.vue";
export type {SuggestionMenuAnchor, SuggestionMenuGroup, SuggestionMenuItem, SuggestionMenuStatus, SuggestionSide} from "./popup/suggestion-menu";
export type {NotificationTone} from "../composables/useNotification";
export type {QuickPickCloseReason, QuickPickItem, QuickPickProps} from "./popup/QuickPick.vue";
export type {NotificationPosition} from "./feedback/NotificationStack.vue";
export type {CollapsibleCardStatus} from "./layout/CollapsibleCard.vue";
export type {CollapsibleRowStatus} from "./layout/CollapsibleRow.vue";
export type {LinkTone, LinkUnderline} from "./navigation/Link.vue";
export type {CheckboxOption} from "./form/CheckboxGroup.vue";
export type {ChoiceGroupOption, ChoiceGroupSize, ChoiceGroupValue} from "./form/ChoiceGroup.vue";
export type {DateInputSize, DateInputVariant} from "./form/DateInput.vue";
export type {InputType} from "./form/Input.vue";
export type {NumberInputSize} from "./form/NumberInput.vue";
export type {TagInputSize, TagInputVariant} from "./form/TagInput.vue";
export type {SearchSelectOption, SearchSelectSize} from "./form/SearchSelect.vue";
export type {SelectDirection, SelectOption, SelectSize, SelectVariant} from "./popup/Select.vue";
export type {RadioGroupSize, RadioOption} from "./form/RadioGroup.vue";
export type {SliderSize} from "./form/Slider.vue";

