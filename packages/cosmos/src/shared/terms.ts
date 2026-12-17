/**
 * 轻量词项抽取：不引分词库，英文取长度不小于 3 的单词，连续汉字取相邻二字组合。
 * 个性化反馈、话题聚合与领域匹配共用它；它只用来比较“像不像”，不追求语言学上的准确。
 */

const STOP_WORDS = new Set(["the", "and", "for", "with", "that", "this", "from", "are", "was", "has", "have", "not", "but", "you", "your", "will"]);
/** 汉字二字组合里常见的虚词，出现在话题关键词里没有信息量。 */
const CJK_NOISE = new Set(["我们", "你们", "他们", "这个", "那个", "什么", "怎么", "可以", "没有", "已经", "因为", "所以", "但是", "如果", "还是", "就是", "一个", "不是", "今天", "现在"]);

export function extractTerms(text: string, limit = 24): string[] {
    const found = new Set<string>();
    for (const word of text.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/gu) ?? []) {
        if (!STOP_WORDS.has(word)) found.add(word);
    }
    for (const run of text.match(/[\u4e00-\u9fff]{2,}/gu) ?? []) {
        for (let index = 0; index + 2 <= run.length; index += 1) {
            const pair = run.slice(index, index + 2);
            if (!CJK_NOISE.has(pair)) found.add(pair);
        }
    }
    return [...found].slice(0, limit);
}
