import type {AnswerProblem, DefinitionProblem} from "./questions.js";
import type {TextProblem} from "./text-rules.js";

/**
 * 校验问题到中文说明。校验函数（text-rules.ts、questions.ts）只给码与参数，命令行、服务端与面板在自己的出口调这里；
 * 某一边要不同的说法时在那一边另写投影，不改校验函数。前端直接导入，不能有 Node 依赖。
 */
export function problemText(problem: TextProblem | AnswerProblem | DefinitionProblem): string {
    switch (problem.code) {
    case "empty": return "不能为空";
    case "multiple_lines": return "只能写一行";
    case "control_char": return `含控制字符 ${problem.params.character}`;
    case "not_an_option": return `只能从选项里选：${problem.params.allowed.join("、")}`;
    case "nothing_selected": return "要选至少一个选项";
    case "duplicate_selection": return "选项重复";
    case "text_missing": return "要填非空的文字";
    case "text_too_long": return `文字超过 ${problem.params.max} 字`;
    case "not_boolean": return "只能是 true 或 false";
    case "invalid_question_id": return `题号只能用小写字母、数字与连字符，以字母或数字开头，最长 63 个字符：${problem.params.id}`;
    case "invalid_question_type": return `题的类型只能是 ${problem.params.allowed.join("、")}：${problem.params.type}`;
    case "label_missing": return "题没有题目：写 data-nbdev-label，或在范围里放一个标题";
    case "label_too_long": return `题目超过 ${problem.params.max} 字，写一个简短的 data-nbdev-label`;
    case "options_missing": return `${problem.params.type} 题至少要两个选项`;
    case "options_not_allowed": return `${problem.params.type} 题不能有选项`;
    case "invalid_option_value": return `选项值只能用小写字母、数字与连字符：${problem.params.value}`;
    case "duplicate_option": return `选项值重复：${problem.params.value}`;
    case "duplicate_option_label": return `选项名重复：${problem.params.label}；给选项写不同的 data-nbdev-label，按钮加 data-nbdev-skip`;
    case "option_label_missing": return `选项 ${problem.params.value} 没有名称`;
    case "option_label_too_long": return `选项 ${problem.params.value} 的名称超过 ${problem.params.max} 字，给它写 data-nbdev-label`;
    case "invalid_recommend": return `推荐的选项不在选项里：${problem.params.value}`;
    }
}
