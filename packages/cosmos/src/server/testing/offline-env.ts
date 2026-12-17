/**
 * Bun 测试预加载：默认将在线模型目录地址置空，确保测试不出本机。
 */

process.env.COSMOS_MODELS_CATALOG_URL ??= "";
