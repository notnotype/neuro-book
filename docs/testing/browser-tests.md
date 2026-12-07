# 浏览器与组件测试的写法

写 e2e 或组件测试时读；通用的测试写法见 [测试说明的“测试写法”](README.md#测试写法)，遇到奇怪的失败再查 [pitfalls.md](pitfalls.md)。

**e2e 里操作 Monaco。** 点正文按编辑器的外框（`.monaco-editor`）定位，不按 `.view-lines`：它随滚动整体平移，按它的位置点会点到可见区外面，Playwright 报 `html intercepts pointer events`。Monaco 把空格画成不换行空格（`\u00a0`），按文字找 token 或读一行的文字时两种空格都要认。

**第三方库处理点击、选区、剪贴板的行为，在真实浏览器里验证。** 组件测试里手工调库的处理函数（`handleClick`、`handlePaste`）时，选区、事件目标都是测试自己摆的，看不出库在真实事件顺序里读到什么（例如 Tiptap 的 Link 在点击处理时读的是点击之前的选区）。接入这类库的交互时，e2e 里用真实的点击、按键与系统剪贴板接口走一遍，并从页面读编辑器的状态（`[data-editor-prose]` 元素上的 `editor.state.selection`）；光标先放在别处，再点目标。

**审查里“从代码推断、未验证”的结论，先写一条能失败的 e2e。** 用例要能区分“修了”与“没修”：改坏修复后仍然通过的用例等于没证明。把用例加强到能区分，再对修复做变异检查（去掉修复、重建、用例失败，恢复后再通过），才算核实。结论成立与否都以这一步为准，不凭推断改，也不凭推断驳回。

**组件测试经 `@vue/test-utils` 的 `mount` 传入的属性会被深度代理。** 控件把编辑器实例这类带原生对象（`MutationObserver`、DOM 节点）的东西存进属性里的槽（`props.host.state`），重挂载时从代理里读出的实例会让原生方法报 `Cannot read private member`，生产里槽不是响应式的所以没事。存进这类槽的对象用 `markRaw` 标记，实例不被代理。

**测“换文档”的组件测试，由父组件持有当前绑定。** 组件的属性里带 `ref`（例如编辑器区交给控件的文档绑定）时，`@vue/test-utils` 把这个属性另存，`setProps` 改不到，测试会一直停在第一份文档上、断言照样跑完。像真实的父组件（`EditorGroup`）那样，用一个渲染函数组件持有当前绑定的 `shallowRef`，改它再等 `nextTick`。

**组件测试经用户操作触发子组件的事件。** 测父组件怎样处理子组件的事件（菜单项、确认框的确认）时，像用户一样打开菜单、点那一项，不对子组件 `vm.$emit`：直接发事件绕过了子组件真实的事件先后，界面坏着测试也照样过（例如 AlertDialog 先发 `update:open(false)` 再发 `confirm`）。happy-dom 里打开 nb-ui 的 DropdownMenu：聚焦触发器、发 ArrowDown、等几轮 `nextTick`，再到 `document.body` 里找 `[role=menuitem]`。

**e2e 量几何先等它稳定，判断消失不等元素出现。** 有过渡动画的布局（收起、展开、拖放收尾）在动画中途量到的矩形会把指针放到别处：先等可观察的终态（例如收起的分节缩到 32px）再取矩形。判断元素消失用 `toHaveCount(0)` 或在页面里直接读，不用 `locator.boundingBox()`：它会一直等元素出现，元素不在时等到超时。

**e2e 按坐标操作前先把目标滚进视口。** 用 `boundingBox` 算出坐标、再派发指针或触摸事件之前，先 `scrollIntoViewIfNeeded`，再断言 `toBeInViewport()`：`toBeVisible` 不管滚动容器的裁切，虚拟列表在视口外多渲染的行它也算看得见，坐标却落在列表外面。同一个文件里前面的用例往同一个目录写过文件时，行会往下移，单独跑能过，整份文件跑才失败。

**e2e 用例写的文件用完就删，不往共用的文件里打字。** 一份 e2e 文件里每个用例往作品的同一个目录写自己的文件时，在 `afterEach` 里删掉这一例写的文件（经辅助打开的与直接写盘的都算）：资源树是虚拟列表，文件越积越多，靠后的用例要打开的那一行排到渲染范围外面，找不到行直到超时。往前面用例也在用的共用文件里打字同样会串：缺省的失焦时自动保存会把打的字写进磁盘，后面读这个文件的用例拿到的不是初始内容。要编辑就写自己的文件。

**e2e 判断“没被裁掉”不靠 `click`。** 要证明一块伸出去的内容（抽屉、压在相邻面板上的层）没被祖先的 `overflow: hidden` 裁掉时，`click()` 成功、`boundingBox`、`toBeVisible` 都不算数：被裁切时三样照过，`click` 会先把目标滚进那个裁切的容器（`overflow: hidden` 的盒子可以被程序滚动）再点。在页面里取目标的矩形，断言 `document.elementFromPoint(中心)` 是目标或它的后代，再点；写完做变异检查。

**e2e 默认减少动态效果。** 应用的 `playwright.config.ts` 设了 `reducedMotion: "reduce"`：约 113 个用例在程序开关后马上量几何，470ms 的外框过渡会让它们量到中间值。测动画，或测动画窗口里的竞态（退场中点击、关闭动画结束后的焦点）的用例，开头写 `page.emulateMedia({reducedMotion: "no-preference"})` 开回来，否则时长令牌是 0，用例还是绿的，但不再覆盖要防的东西。

**e2e 测失去指针捕获要先让捕获生效。** `setPointerCapture` 与 `releasePointerCapture` 都在下一个指针事件时才生效：过了起拖门槛不再动就释放，捕获根本没到位，浏览器不派发 `lostpointercapture`；用例只靠 Chrome 在布局变化后补发的移动碰巧通过，负载高时才失败。先移动一下再释放，释放之后再移动一下让事件派发出来。

**e2e 里用键盘选字之后，先等选区同步再按快捷键、粘贴或打字。** ProseMirror 经 `selectionchange` 异步同步选区，机器忙时它还停在上一个字：粘贴只换掉前四个字，快捷键对着只选了一个字的选区，用例偶发失败。先等 `window.getSelection().toString().length` 等于要选的字数，再等两帧（`markdown-comments.e2e.ts` 的 `syncedSelection`）。

**e2e 里的输入法。** CDP 的 `Input.imeSetComposition` 不替换选区：有选区时组字文字插在选区前面，选区原样还在；带 `replacementStart`、`replacementEnd` 时它们是相对光标的字符偏移，会把选区之外的字一起换掉。它能验证“组字不弹别的东西”，`Input.insertText` 能验证“一次提交一段字会替换选区”；选中一段文字后直接用输入法替换，要真人用系统输入法试，证据记为“未验证”，不拿 CDP 的组字冒充。

**e2e 里拦请求与量布局。** `page.route` 的通配符以 `*` 结尾才匹配带查询串的地址，否则请求没被拦住，看起来像产品行为异常；已拦住的请求在同页导航时不会重新触发，要重走就在同一个上下文开新页。元素带动画时，外接框（`boundingBox`、`getBoundingClientRect`）随缩放与翻转变化，量布局尺寸用 `offsetWidth`、`offsetHeight`，居中看外接框中心（缩放与旋转绕中心）。

## Component Lab 夹具规范

1. **舞台画布（Stage Box）纯净性准则**：
   - 夹具在画布区使用 `data-lab-subject` 标记被测零件，Lab 据此画高亮描边。
   - **画布区严禁拼接非本组件自有的辅助 Chrome**：例如切换语言、外部更新、触发重做/撤销等测试辅助按钮，必须统一部署到 `<LabFixtureControls>` 中，由 Lab 底部抽屉面板通过 Teleport 承载，保持舞台画布（`data-lab-subject` 所在区域）仅呈现目标组件自身真实像素。
   - **单零件检视原则**：单个原子零件夹具（如 `EditorTabItem`）画布内仅呈现单一被测原子，严禁在原子夹具内私自拼接多项列表；细分状态一律通过数据属性、场景切换及 `<LabFixtureControls>` 交互开关表达。
2. **夹具定宽**：夹具给组件定宽时写 `min(<宽>, 100%)`，不写死像素：lab-scenes 在 390 宽的手机画布上挂每个场景，写死的宽度会溢出舞台。
