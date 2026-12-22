/**
 * 在浏览器里加载构建时写出的 Pagefind 索引（lib/search-index.ts），按 base 取 `<base>pagefind/pagefind.js`。
 *
 * 开发服务下没有索引（只在构建结束时生成）：加载失败时返回 null，检索框只搜卷目，并说明全文检索要在构建版里用。
 * 结果地址由 Pagefind 按 baseUrl 拼好（已带 base），去掉 `.html` 与站内其它链接写法一致。
 */

export interface FullTextHit {
  /** 带 base 的站内地址，可带 #小节 */
  url: string;
  title: string;
  code: string;
  /** Pagefind 生成的摘要 HTML：正文已转义，命中的词包在 <mark> 里 */
  excerpt: string;
  /** 命中的小节标题（命中在页首时没有） */
  section?: string;
}

interface PagefindSubResult {
  title: string;
  url: string;
  excerpt: string;
}
interface PagefindResultData {
  url: string;
  excerpt: string;
  meta: Record<string, string | undefined>;
  sub_results?: PagefindSubResult[];
}
interface PagefindApi {
  options(opts: Record<string, unknown>): Promise<void>;
  init(): Promise<void>;
  debouncedSearch(
    term: string,
    opts?: Record<string, unknown>,
    debounceMs?: number,
  ): Promise<{ results: { data(): Promise<PagefindResultData> }[] } | null>;
}

let loading: Promise<PagefindApi | null> | undefined;

export function loadPagefind(base: string): Promise<PagefindApi | null> {
  loading ??= import(/* @vite-ignore */ `${base}pagefind/pagefind.js`)
    .then(async (api: PagefindApi) => {
      await api.options({ baseUrl: base, excerptLength: 28 });
      await api.init();
      return api;
    })
    .catch(() => null);
  return loading;
}

const cleanUrl = (url: string) => url.replace(/\.html(?=#|$)/, "");

/**
 * 全文检索：返回前 `limit` 篇，每篇取最贴近的一个小节作落点。`null` 表示这次检索被后来的输入取代了，调用方丢掉即可。
 */
export async function searchFullText(api: PagefindApi, term: string, limit = 8): Promise<FullTextHit[] | null> {
  const search = await api.debouncedSearch(term, {}, 160);
  if (!search) return null;
  const pages = await Promise.all(search.results.slice(0, limit).map((r) => r.data()));
  return pages.map((page) => {
    const sub = page.sub_results?.find((s) => s.url !== page.url) ?? page.sub_results?.[0];
    const title = page.meta.title ?? "";
    return {
      url: cleanUrl(sub?.url ?? page.url),
      title,
      code: page.meta.code ?? "",
      excerpt: sub?.excerpt ?? page.excerpt,
      section: sub && sub.title !== title ? sub.title : undefined,
    };
  });
}
