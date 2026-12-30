/**
 * 仅给运行在 Bun 子进程里的 `heavy-lock-holder.ts` 提供最小严格类型声明。
 * `neuro-book-test-support` 的 tsconfig 面向 Node/Vitest，不全局引入 `@types/bun`。
 */
declare module "bun:ffi" {
    export const FFIType: {
        readonly i32: "i32";
        readonly i64: "i64";
        readonly u32: "u32";
        readonly ptr: "ptr";
    };

    export function ptr(value: ArrayBufferView): number;

    export function dlopen<T extends Record<string, {readonly args: readonly string[]; readonly returns: string}>>(
        path: string,
        symbols: T,
    ): {
        readonly symbols: Record<keyof T, (...args: never[]) => unknown>;
    };
}
