---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["模板建书台", "新建作品"]
---

# TemplateStudioDialog

新建作品的模板建书台（[书架页](../../../../../../../docs/specs/workbench/bookshelf.md) 输出 11、23 到 28）：nb-ui [`ModalDialog`](../../../../../../nb-ui/src/components/feedback/ModalDialog.md) 的三步居中模态，例外同 [`ProjectInfoDialog`](ProjectInfoDialog.md)（挡页面的书架表单，开发者 2026-10-11 定）。只收集输入，创建、封面、作品目录与打开作品交给宿主。熟练作者的出口是页脚的“快速新建空白作品…”，它关掉建书台、改开 `ProjectInfoDialog` 的新建模式。

## 布局

外框宽高在三步里不变：`min(1040px, 容器宽 - 32px)` 乘 `min(640px, 容器高 - 32px)`，由 `width`、`height`、`maxHeight` 显式给，窗口窄时随容器收窄。切步只换右栏的内容，右栏自己滚动，所以框不抖。

- 左栏（340px，底色略深，没有描边）常驻：立体书封（[`BookCover`](BookCover.md)，168px 宽，随书名、主题色与封面图实时更新，封面下的小字是分类“长篇”“示例”“扩展”）、模板的气质（楷体，`--font-emphasis`）、“开箱预置”清单（模板声明的 `preview`，至多 8 条）。
- 右栏顶部是三枚步骤标记（择书格、题书名、启程），当前步按下底色，已完成的可点回去；往后走要先满足本步条件。
- 容器窄于 700px 时只留右栏，整个左栏（书封、气质、预置清单）让位：缩到几十像素宽的书封排不下书名，裁掉半截字不如不画。

## 步骤

1. **择书格**：分类筛选栏（`FilterBar`：全部、题材模板、示例样书、插件扩展，每项带线条图标，只列有模板的分类，窄屏超出自动收进“更多”）加模板列表。列表是单选行（原生 radio，方向键可选），每行主题色圆点、书名、一句简介与分类字。选中示例书时页脚多一个“一键装入书架并打开”，发 `install-sample`，不经后两步。
2. **题书名**：书名（必填）、一句话简介、主题色（模板预设色加五档作品色板，外加“自定义…”；默认沿用预设色，提交 `color: null`）、封面（上传、换、移除；本地先按 `coverFileProblem` 拒绝不合规的文件，原因写在页脚状态行）、模板声明的选项、保存位置。
   - 选项按声明的种类画：`text` 输入框、`boolean` 开关、`choice` 下拉；内置模板没有选项，选项区不出现。只提交与缺省不同的键。
   - 保存位置默认折叠成一行（路径加书名生成的文件夹名），展开后是路径输入框与“浏览…”（发 `browse-location`，宿主的目录选择器叠在上面）。
3. **启程方式**：写作景、设定景、和 AI 一起（对应地址参数 `scene=writing|world|agent`，见 [工作台外壳](../../../../../../../docs/specs/ui/workbench-shell.md)）；缺省取模板声明的 `initialScene`（`world` 先逛设定，其余落笔写作）。主按钮“创建并进入”。

## 交互

- 模板列表在 `templates` 为 null 时显示进行中（`aria-busy`），取失败时（`templatesError` 非空）写原因加“重试”（`retry-templates`）。
- 能提交时的值是 `submittable`；书名空着或保存位置空着时“下一步”“创建并进入”不可用，不在字段下插字，也不让表单重排。创建失败的原因经 `status` 写在页脚状态行。
- 改过任何输入或走过第一步之后，关闭请求（遮罩、Esc、取消）先问“放弃没保存的修改？”；什么都没动时直接关。`busy` 时关闭与输入都停用。
- 服务端针对字段的拒绝（`fieldErrors`）：人在第三步时退回第二步，字段标红并在内容进场后得到焦点（保存位置被拒时先展开它），原因同时写在页脚状态行；用户改了书名、简介或位置后红字与状态行当场收掉（宿主那边下一次提交才清，期间不挂过期的红字）。
- 切步用淡入淡出（`--motion-fast`，`mode="out-in"`），不改变框的尺寸。

## 数据

```ts
type Props = {
    open: boolean;
    templates: ReadonlyArray<TemplateInfo> | null; // null：还在取
    templatesError?: string;
    busy?: boolean;
    location?: string; // 受控，`update:location`
    status?: string;   // 宿主交回的提交失败原因
    fieldErrors?: Partial<Record<"title" | "description" | "location", string>>; // 服务端针对字段的拒绝
};
type Emits = {
    submit: [StudioSubmit];
    "install-sample": [{template: {id: string}; title: string}];
    cancel: [];
    "update:location": [path: string];
    "browse-location": [];
    "retry-templates": [];
    "quick-blank": [];
};
```

`StudioSubmit` 带 `template: {id, options?}`、去掉首尾空白的 `title` 与 `description`、`color`（null 沿用模板预设色，服务端创建时已写入）、去掉末尾分隔符的 `parent`、`cover` 与 `scene`。纯函数（分类筛选、色板、选项缺省值、启程方式映射、示例书书名）在 `../studio-model.ts`。

钩子：根 `data-template-studio`（带 `data-step`），步骤内容 `data-studio-pane="pick|compose|start"`，模板行 `data-studio-template=<模板 id>`，分类 `data-studio-filters`，启程行 `data-studio-start-mode`，选项 `data-studio-option=<键>`，页脚 `data-studio-next`、`data-studio-back`、`data-studio-install`、`data-studio-quick-blank`、`data-project-confirm`（第三步的创建）、`data-project-cancel`。书名、简介、色板、封面与位置沿用 `ProjectInfoDialog` 的 `data-project-*`。

## 隐藏通道理由

`state:local`：步骤、选中的模板、输入、选项值与封面预览的对象 URL 随本次打开，每次打开重置。`env:portal`、`env:global`：来自 `ModalDialog`。`state:inject`：经 `useText()` 取翻译端口（命名空间 `nbook.projects`，建书台的文字在目录的 `studio` 分组）。

## 不支持

不自己调远程服务；不提供横排与竖排书脊的切换：封面版式没有进身份文件，切换只会在预览里生效、建完就丢，等身份文件与 `update` 有了对应字段再做（见 [Task 记录](../../../../../../../.agents/works/w00070-onboarding-and-writing-loop/tasks/t05-templates-studio-ui/README.md)）。
