/** `@notnotype/nb-harness/prompt`：模板节点、JSX 运行时与 `<Tag>` 属性的转义。 */

export {Assistant, Fragment, History, If, P, Slot, System, Tag, ToolName, Turn, User} from "./nodes.js";
export {escapeAttribute} from "./attribute.js";
export type {PromptChild, PromptComponent, PromptNode} from "../../api/index.js";
