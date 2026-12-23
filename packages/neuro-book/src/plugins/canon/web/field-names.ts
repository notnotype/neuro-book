/**
 * 没有登记显示名时给作者看的说法（docs/specs/canon/author-ui.md 输出 29）：字段与模块的 id 可能是英文的代码标识符，不原样写出来。
 * 作者自己起的字段常直接拿名字当 id（“存款”），这种照写。
 */

import type {CanonBoundText} from "./positions";

/** 像代码里的标识符：只有 ASCII 的字母、数字与连接符。 */
const IDENTIFIER = /^[\x20-\x7e]*$/u;

/** 字段地址（`<命名空间>.<字段>`，也可以只是字段 id）没有声明时的名字。 */
export function fallbackFieldName(path: string, text: CanonBoundText): string {
    const field = path.slice(path.indexOf(".") + 1);
    return IDENTIFIER.test(field) ? text("names.someField") : field;
}

/** 模块类型没登记（插件没装）时的名字。 */
export function fallbackModuleName(type: string, text: CanonBoundText): string {
    return IDENTIFIER.test(type) ? text("names.someModule") : type;
}
