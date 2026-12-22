/**
 * 展示器的渲染引擎：渲染器加缺省语言，它们带着 TipTap 与 ProseMirror（只读显示也要按语言的 schema 读入、按 `renderHTML` 出元素，
 * docs/specs/ui/markdown-display.md 输出 2）。`MarkdownDisplay` 第一次挂上时经 `load-engine.ts` 动态加载这一模块，
 * 只引 `@notnotype/nb-markdown/display` 的消费方首包里就没有编辑内核，打包器把它拆成单独的块。
 *
 * 别的模块不要静态引这里或 `./renderer`：一处静态引用就会把整块并回首包。
 */

export {defaultMarkdownLanguage} from "../language/syntax";
export {DisplayRenderer, schemaFor} from "./renderer";
