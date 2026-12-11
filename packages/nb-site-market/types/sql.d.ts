// 迁移文件以文字导入（`with {type: "text"}`），`bun build` 把内容内联进产物。
declare module "*.sql" {
    const text: string;
    export default text;
}
