/**
 * “这个状态根已经按本版本的迁移清单整理过”的类型令牌。`startServer` 要求它，所以新加的进程入口忘了跑迁移时编译不过。
 *
 * 铸造函数在运行时只许迁移运行器（`runner.ts`）与测试支持目录（`testing/`）引用，由 `src/architecture.test.ts` 检查；
 * 别处只 `import type` 令牌的类型。品牌是模块私有的 symbol，结构相同的对象字面量冒充不了它。
 */

const migratedBrand: unique symbol = Symbol("nbook.migrated-state-root");

export interface MigratedStateRoot {
    readonly [migratedBrand]: true;
    /** 整理过的状态根；`startServer` 核对它就是配置里的状态根。 */
    readonly stateRoot: string;
}

export function mintMigratedStateRoot(stateRoot: string): MigratedStateRoot {
    return Object.freeze({[migratedBrand]: true as const, stateRoot});
}
