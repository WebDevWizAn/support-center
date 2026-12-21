import {useEffect, useRef, useState} from 'preact/hooks';
import {useLocation} from 'preact-iso';
import {
  NAV_TYPES,
  clearWorkspace,
  contentPath,
  deleteEntry,
  displayText,
  editorValues,
  emptyValues,
  entryIncludesProduct,
  findType,
  loadWorkspace,
  reorderEntries,
  saveEntry,
  tableColumns,
} from '../content.js';

const PLACEHOLDERS = {
  question: '如何重置设备？',
  answer: '为顾客提供清晰明确的解答。',
  title: '请输入标题',
  description: '请输入描述',
  body: '在此编写内容。',
  video_url: 'https://www.youtube.com/watch?v=...',
  thumbnail_url: 'https://example.com/thumbnail.jpg',
  file_url: '上传 PDF 后会自动填入链接',
  version: '1.0',
  release_notes: '本次版本的修复与改进说明。',
  compatible_products: '产品 A, 产品 B',
  name: '请输入名称',
  sort_order: '0',
};

const SPECIFIC_PLACEHOLDERS = {
  'video_tutorial.title': '入门指南',
  'video_tutorial.description': '视频内容简介。',
  'tutorial.title': '如何配对设备',
  'troubleshooting.title': '设备无法开机',
  'manual.title': '产品 X 用户手册',
  'manual.description': '手册简要说明。',
  'manual.file_url': '请填写 PDF 链接',
  'firmware.title': '型号 X 固件',
  'firmware.file_url': '请填写 SOP PDF 链接',
  'firmware.video_url': 'https://www.youtube.com/watch?v=...',
  'video_tutorial.video_url': 'https://www.youtube.com/watch?v=...',
  'category.name': '安装配置',
  'category.description': '关于初始安装和配置的文章。',
};

export default function ContentPage({type}) {
  const {query, route} = useLocation();
  const config = findType(type);
  const isCategory = config?.key === 'category';
  const productHandle = isCategory ? '' : query.product || '';
  const modal = useRef(null);
  const [workspace, setWorkspace] = useState(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('create');
  const [editingId, setEditingId] = useState(null);
  const [originals, setOriginals] = useState({});
  const [values, setValues] = useState(config ? emptyValues(config) : {});
  const [saving, setSaving] = useState(false);
  const [openToken, setOpenToken] = useState(0);
  const [orderedEntries, setOrderedEntries] = useState([]);
  const dragIndex = useRef(null);

  useEffect(() => {
    if (config && !isCategory && !productHandle) route('/');
  }, [type, productHandle]);

  useEffect(() => {
    let active = true;
    setError('');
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
  }, [type]);

  useEffect(() => {
    const dialog = modal.current;
    if (!dialog || openToken === 0) return;
    dialog.hideOverlay();
  }, [type, productHandle]);

  useEffect(() => {
    if (openToken > 0) modal.current?.showOverlay();
  }, [openToken]);

  if (!config) {
    return (
      <s-page heading="没有这个内容">
        <s-button href="/">返回帮助中心</s-button>
      </s-page>
    );
  }

  const products = workspace?.products ?? [];
  const product = productHandle
    ? products.find((item) => item.handle === productHandle) ?? {
        id: '',
        title: productHandle,
        handle: productHandle,
        imageUrl: '',
      }
    : null;
  const sourceEntries = isCategory
    ? workspace?.categories ?? []
    : workspace?.groups.find((group) => group.key === config.key)?.entries ?? [];
  const visibleEntries = product
    ? sourceEntries.filter((entry) => entryIncludesProduct(entry.fields.product_model ?? '', product))
    : sourceEntries;

  useEffect(() => {
    setOrderedEntries(visibleEntries);
  }, [workspace, productHandle, type]);
  const categoryNames = (workspace?.categories ?? [])
    .filter((entry) => entry.fields.published === 'true')
    .map((entry) => entry.fields.name)
    .filter(Boolean);
  const columns = tableColumns(config);
  const tabCounts = product
    ? Object.fromEntries(
        (workspace?.groups ?? []).map((group) => [
          group.key,
          group.entries.filter((entry) => entryIncludesProduct(entry.fields.product_model ?? '', product)).length,
        ]),
      )
    : null;

  function update(key, value) {
    setValues((current) => ({...current, [key]: value}));
  }

  function openCreate() {
    const next = emptyValues(config);
    if (productHandle && config.fields.some((field) => field.key === 'product_model')) {
      next.product_model = productHandle;
    }
    if (config.fields.some((field) => field.key === 'sort_order')) {
      const maxOrder = Math.max(-1, ...sourceEntries.map((entry) => Number(entry.fields.sort_order || 0)));
      next.sort_order = String(maxOrder + 1);
    }
    setMode('create');
    setEditingId(null);
    setOriginals({});
    setValues(next);
    setOpenToken((current) => current + 1);
  }

  function openEdit(entry) {
    const next = editorValues(config, entry);
    if (productHandle && config.fields.some((field) => field.key === 'product_model')) {
      next.product_model = productHandle;
    }
    setMode('edit');
    setEditingId(entry.id);
    setOriginals(entry.fields);
    setValues(next);
    setOpenToken((current) => current + 1);
  }

  async function refresh() {
    clearWorkspace();
    setWorkspace(await loadWorkspace());
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      const payload = {...values};
      if (productHandle && config.fields.some((field) => field.key === 'product_model')) {
        payload.product_model = productHandle;
      }
      await saveEntry(config, mode === 'create' ? null : editingId, payload, originals);
      modal.current?.hideOverlay();
      shopify.toast?.show(mode === 'create' ? `已创建${config.singular}。` : `已更新${config.singular}。`);
      await refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '出现错误，请重试。';
      setError(message);
      shopify.toast?.show(message, {isError: true});
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    setError('');
    try {
      await deleteEntry(id);
      shopify.toast?.show(`已删除${config.singular}。`);
      await refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '出现错误，请重试。';
      setError(message);
      shopify.toast?.show(message, {isError: true});
    }
  }

  const title = product ? `正在管理 ${product.title} 的内容` : null;
  const sectionHeading = isCategory ? `全部${config.heading}` : undefined;

  return (
    <s-page heading={isCategory ? config.heading : '内容管理'} inlineSize="large">
      <s-link slot="breadcrumb-actions" href="/">
        帮助中心
      </s-link>
      {product ? (
        <s-box padding="base" background="subdued" borderWidth="base" borderColor="base" borderRadius="base">
          <s-stack direction="inline" gap="base" alignItems="center">
            {product.imageUrl ? <s-thumbnail src={product.imageUrl} alt={product.title} size="large"></s-thumbnail> : null}
            <s-heading>{title}</s-heading>
          </s-stack>
        </s-box>
      ) : null}
      {!isCategory ? (
        <s-box paddingBlock="small">
          <s-stack direction="inline" gap="small">
            {NAV_TYPES.map((tab) => {
              const isActive = tab.key === config.key;
              return (
                <s-button
                  key={tab.key}
                  variant={isActive ? 'primary' : 'secondary'}
                  onClick={() => route(contentPath(tab.key, productHandle))}
                >
                  {tab.heading}
                  {tabCounts ? <s-badge>{String(tabCounts[tab.key] ?? 0)}</s-badge> : null}
                </s-button>
              );
            })}
          </s-stack>
        </s-box>
      ) : null}
      <s-section heading={sectionHeading}>
        <s-stack gap="base">
          <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
            <s-paragraph>{config.description}</s-paragraph>
            <s-button variant="primary" onClick={openCreate}>{`添加${config.singular}`}</s-button>
          </s-grid>
          {error ? <s-banner tone="critical">{error}</s-banner> : null}
          {!workspace && !error ? <s-spinner accessibilityLabel="正在加载"></s-spinner> : null}
          {workspace && visibleEntries.length === 0 ? (
            <s-text tone="neutral">
              {product ? `这个产品还没有${config.singular}。` : '暂无内容，请在上方创建第一条。'}
            </s-text>
          ) : null}
          {workspace && orderedEntries.length > 0 ? (
            <s-stack gap="small">
              <s-text tone="neutral">拖动列表中的条目即可调整显示顺序。</s-text>
              <s-stack gap="small">
                {orderedEntries.map((entry, index) => (
                  <s-box
                    key={entry.id}
                    padding="base"
                    borderWidth="base"
                    borderColor="base"
                    borderRadius="base"
                    draggable
                    onDragStart={() => {
                      dragIndex.current = index;
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={async () => {
                      const from = dragIndex.current;
                      dragIndex.current = null;
                      if (from == null || from === index) return;
                      const next = [...orderedEntries];
                      const [moved] = next.splice(from, 1);
                      next.splice(index, 0, moved);
                      setOrderedEntries(next);
                      try {
                        await reorderEntries(next.map((item) => item.id));
                        shopify.toast?.show('排序已更新。');
                        await refresh();
                      } catch (reason) {
                        const message = reason instanceof Error ? reason.message : '排序保存失败。';
                        setError(message);
                        shopify.toast?.show(message, {isError: true});
                        setOrderedEntries(visibleEntries);
                      }
                    }}
                  >
                    <s-stack direction="inline" gap="base" alignItems="center">
                      <s-text tone="neutral">⋮⋮</s-text>
                      <s-stack gap="small">
                        <s-text type="strong">
                          {displayText(columns[0], entry.fields[columns[0]?.key] ?? '', products)}
                        </s-text>
                        <s-badge tone={entry.fields.published === 'true' ? 'success' : 'warning'}>
                          {entry.fields.published === 'true' ? '已发布' : '草稿'}
                        </s-badge>
                      </s-stack>
                      <s-stack direction="inline" gap="small">
                        <s-button
                          disabled={index === 0}
                          onClick={async () => {
                            const next = [...orderedEntries];
                            [next[index - 1], next[index]] = [next[index], next[index - 1]];
                            setOrderedEntries(next);
                            await reorderEntries(next.map((item) => item.id));
                            await refresh();
                          }}
                        >
                          上移
                        </s-button>
                        <s-button
                          disabled={index === orderedEntries.length - 1}
                          onClick={async () => {
                            const next = [...orderedEntries];
                            [next[index + 1], next[index]] = [next[index], next[index + 1]];
                            setOrderedEntries(next);
                            await reorderEntries(next.map((item) => item.id));
                            await refresh();
                          }}
                        >
                          下移
                        </s-button>
                        <s-button onClick={() => openEdit(entry)}>编辑</s-button>
                        <s-button tone="critical" disabled={saving} onClick={() => remove(entry.id)}>
                          删除
                        </s-button>
                      </s-stack>
                    </s-stack>
                  </s-box>
                ))}
              </s-stack>
            </s-stack>
          ) : null}
        </s-stack>
      </s-section>
      <s-modal
        ref={modal}
        id="content-form"
        heading={mode === 'create' ? `创建${config.singular}` : `编辑${config.singular}`}
        size="large"
      >
        <s-button
          slot="primary-action"
          variant="primary"
          loading={saving}
          disabled={saving}
          onClick={save}
        >
          {mode === 'create' ? `添加${config.singular}` : '保存修改'}
        </s-button>
        <s-button slot="secondary-actions" command="--hide" commandFor="content-form">
          取消
        </s-button>
        <s-stack gap="base">
          {editorFields(config.fields).map((field) => (
            <Field
              key={field.key}
              config={config}
              field={field}
              value={values[field.key] ?? ''}
              categoryNames={categoryNames}
              onChange={update}
            />
          ))}
        </s-stack>
      </s-modal>
    </s-page>
  );
}

function editorFields(fields) {
  const visible = fields.filter((field) => field.input !== 'products');
  const category = visible.filter((field) => field.key === 'category');
  const published = visible.filter((field) => field.key === 'published');
  const rest = visible.filter(
    (field) =>
      field.key !== 'category' &&
      field.key !== 'published' &&
      field.key !== 'sort_order',
  );

  return [...rest, ...category, ...published];
}

function Field({config, field, value, categoryNames, onChange}) {
  const placeholder = SPECIFIC_PLACEHOLDERS[`${config.key}.${field.key}`] ?? PLACEHOLDERS[field.key];

  if (config.key === 'faq' && field.key === 'published') {
    return (
      <s-switch
        label={field.label}
        checked={value === 'true'}
        onChange={(event) => onChange(field.key, event.currentTarget.checked ? 'true' : 'false')}
      ></s-switch>
    );
  }

  if (field.input === 'boolean') {
    return (
      <s-checkbox
        label={field.label}
        checked={value === 'true'}
        onChange={(event) => onChange(field.key, event.currentTarget.checked ? 'true' : 'false')}
      ></s-checkbox>
    );
  }

  if (field.input === 'file') {
    return (
      <s-stack gap="small">
        <s-text-field
          label={field.label}
          value={value}
          placeholder={placeholder}
          required={field.required}
          onInput={(event) => onChange(field.key, event.currentTarget.value ?? '')}
        ></s-text-field>
        {value ? <s-link href={value} target="_blank">查看 PDF</s-link> : null}
      </s-stack>
    );
  }

  if (field.input === 'category') {
    return (
      <s-select
        label={field.label}
        value={value}
        placeholder="请选择标签"
        details={categoryNames.length === 0 ? '可使用标签在前台筛选相关内容。' : undefined}
        onChange={(event) => onChange(field.key, event.currentTarget.value ?? '')}
      >
        <s-option value="">请选择标签</s-option>
        {categoryNames.map((name) => (
          <s-option key={name} value={name}>
            {name}
          </s-option>
        ))}
      </s-select>
    );
  }

  if (field.input === 'richtext' || field.input === 'textarea' || field.input === 'html') {
    return (
      <s-text-area
        label={field.label}
        value={value}
        rows={8}
        required={field.required}
        placeholder={placeholder}
        onInput={(event) => onChange(field.key, event.currentTarget.value ?? '')}
      ></s-text-area>
    );
  }

  if (field.input === 'number') {
    return (
      <s-number-field
        label={field.label}
        value={value}
        placeholder={placeholder}
        onInput={(event) => onChange(field.key, event.currentTarget.value ?? '')}
      ></s-number-field>
    );
  }

  return (
    <s-text-field
      label={field.label}
      value={value}
      placeholder={placeholder}
      required={field.required}
      onInput={(event) => onChange(field.key, event.currentTarget.value ?? '')}
    ></s-text-field>
  );
}
