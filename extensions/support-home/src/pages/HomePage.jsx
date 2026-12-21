import {useEffect, useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {contentPath, entryIncludesProduct, loadWorkspace, NAV_TYPES} from '../content.js';

export default function HomePage() {
  const {route} = useLocation();
  const [workspace, setWorkspace] = useState(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadWorkspace()
      .then((data) => {
        if (active) setWorkspace(data);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : '内容加载失败');
      });
    return () => {
      active = false;
    };
  }, []);

  const groups = workspace?.groups ?? [];
  const total = groups.reduce((sum, group) => sum + group.entries.length, 0);
  const normalizedQuery = query.trim().toLowerCase();
  const products = (workspace?.products ?? []).filter((product) =>
    normalizedQuery ? `${product.title} ${product.handle}`.toLowerCase().includes(normalizedQuery) : true,
  );

  return (
    <s-page heading="帮助中心" inlineSize="large">
      <s-section heading="内容概览">
        <s-stack gap="base">
          <s-paragraph>
            先选择产品，再管理这个产品的 Getting Started、Operation & Features、Troubleshooting、Maintenance、FAQs 和 User manual。
          </s-paragraph>
          {error ? <s-banner tone="critical">{error}</s-banner> : null}
          {!workspace && !error ? <s-spinner accessibilityLabel="正在加载"></s-spinner> : null}
          {workspace ? <s-text tone="neutral">{`总条目数：${total}`}</s-text> : null}
          <s-grid gridTemplateColumns="repeat(auto-fit, minmax(240px, 1fr))" gap="base">
            {NAV_TYPES.map((type) => {
              const count = groups.find((group) => group.key === type.key)?.entries.length ?? 0;
              return (
                <s-box
                  key={type.key}
                  background="subdued"
                  borderWidth="base"
                  borderColor="base"
                  borderRadius="base"
                  padding="base"
                >
                  <s-stack gap="small">
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                      <s-heading>{type.heading}</s-heading>
                      <s-badge>{workspace ? `${count} 条` : '…'}</s-badge>
                    </s-stack>
                    <s-paragraph>{type.description}</s-paragraph>
                  </s-stack>
                </s-box>
              );
            })}
          </s-grid>
        </s-stack>
      </s-section>

      <s-section heading="按产品管理">
        <s-stack gap="base">
          <s-paragraph>选择一个产品，管理它的帮助内容。</s-paragraph>
          {workspace?.products.length === 0 ? (
            <s-text tone="neutral">店铺里还没有产品。</s-text>
          ) : workspace ? (
            <s-stack gap="base">
              <s-text-field
                label="搜索产品"
                labelAccessibilityVisibility="exclusive"
                placeholder="按产品名称搜索"
                value={query}
                onInput={(event) => setQuery(event.currentTarget.value ?? '')}
              ></s-text-field>
              {products.length === 0 ? (
                <s-text tone="neutral">没有匹配的产品。</s-text>
              ) : (
                <s-grid gridTemplateColumns="repeat(auto-fit, minmax(240px, 1fr))" gap="base">
                  {products.map((product) => {
                    const contentCount = groups.reduce(
                      (sum, group) =>
                        sum +
                        group.entries.filter((entry) =>
                          entryIncludesProduct(entry.fields.product_model ?? '', product),
                        ).length,
                      0,
                    );
                    const tipId = `product-tip-${product.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
                    return (
                      <s-clickable
                        key={product.id}
                        href={contentPath('faq', product.handle)}
                        accessibilityLabel={`查看${product.title}的内容`}
                        interestFor={tipId}
                        overflow="hidden"
                        background="subdued"
                        borderWidth="base"
                        borderColor="base"
                        borderRadius="base"
                        padding="base"
                        onClick={(event) => {
                          event.preventDefault();
                          route(contentPath('faq', product.handle));
                        }}
                      >
                        <s-tooltip id={tipId}>{product.title}</s-tooltip>
                        <s-stack gap="small">
                          <s-grid
                            gridTemplateColumns={product.imageUrl ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)'}
                            gap="small"
                            alignItems="center"
                          >
                            {product.imageUrl ? <s-thumbnail src={product.imageUrl} alt="" size="small"></s-thumbnail> : null}
                            <s-heading lineClamp={1}>{product.title}</s-heading>
                          </s-grid>
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-badge>{`${contentCount} 条内容`}</s-badge>
                            <s-text type="strong">内容详情</s-text>
                          </s-stack>
                        </s-stack>
                      </s-clickable>
                    );
                  })}
                </s-grid>
              )}
            </s-stack>
          ) : null}
        </s-stack>
      </s-section>

      <s-section heading="前台页面配置">
        <s-stack gap="base">
          <s-paragraph>创建带全局搜索和产品型号筛选的帮助中心前台页面：</s-paragraph>
          <s-ordered-list>
            <s-list-item>进入 在线商店 → 页面 → 添加页面（例如「帮助中心」）</s-list-item>
            <s-list-item>打开 主题编辑器 → 页面 → 选择帮助中心页面</s-list-item>
            <s-list-item>添加分区 → 应用 → 选择「帮助中心」区块</s-list-item>
            <s-list-item>创建内容时从店铺产品列表中选择适用产品</s-list-item>
            <s-list-item>仅已发布的内容会显示在前台</s-list-item>
          </s-ordered-list>
        </s-stack>
      </s-section>
    </s-page>
  );
}
