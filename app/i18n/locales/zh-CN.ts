import type { MessageTree } from "../types";

export const zhCN: MessageTree = {
  nav: {
    dashboard: "仪表盘",
    faq: "常见问题",
    videos: "视频教程",
    tutorials: "图文教程",
    troubleshooting: "故障排查",
    manuals: "产品手册",
    firmware: "固件下载",
  },
  dashboard: {
    title: "帮助中心",
    welcomeHeading: "欢迎使用 Support Center",
    welcomeBody:
      "在一个地方管理店铺前台帮助中心内容。创建 FAQ、视频教程、图文指南、故障排查、产品手册和固件下载。",
    overviewHeading: "内容概览",
    totalEntries: "总条目数：{{count}}",
    entries: "{{count}} 条",
    manage: "管理",
    quickLinks: "快捷入口",
    storefrontHeading: "前台页面配置",
    storefrontIntro: "创建带全局搜索和产品型号筛选的帮助中心前台页面：",
    storefrontStep1: "进入 在线商店 → 页面 → 添加页面（例如「帮助中心」）",
    storefrontStep2: "打开 主题编辑器 → 页面 → 选择帮助中心页面",
    storefrontStep3: "添加分区 → 应用 → 选择「帮助中心」区块",
    storefrontStep4: "创建内容时从店铺产品列表中选择适用产品",
    storefrontStep5: "仅已发布的内容会显示在前台",
  },
  common: {
    helpCenter: "帮助中心",
    published: "已发布",
    draft: "草稿",
    edit: "编辑",
    cancelEdit: "取消编辑",
    delete: "删除",
    saveChanges: "保存修改",
    add: "添加{{name}}",
    create: "创建{{name}}",
    all: "全部{{name}}",
    noEntries: "暂无内容，请在上方创建第一条。",
    storefront: "前台展示",
    categoriesHint: "可使用分类在前台对相关内容进行分组。",
    selectProducts: "选择产品",
    changeProducts: "更改产品",
    productsSelected: "已选择 {{count}} 个产品",
    productsHint: "点击按钮在弹窗中搜索并选择适用产品。",
    productPickerError: "无法打开产品选择器，请确认账号有查看产品权限。",
    noProducts: "尚未选择产品。",
  },
  contentManager: {
    storefrontBody:
      "已发布的内容会显示在帮助中心页面。选择适用产品后，顾客可按产品筛选内容。",
  },
  fields: {
    question: {
      label: "问题",
      placeholder: "如何重置设备？",
    },
    answer: {
      label: "回答",
      placeholder: "为顾客提供清晰明确的解答。",
    },
    title: {
      label: "标题",
      placeholder: "请输入标题",
    },
    description: {
      label: "描述",
      placeholder: "请输入描述",
    },
    body: {
      label: "正文",
      placeholder: "在此编写内容。",
    },
    video_url: {
      label: "视频链接",
      placeholder: "https://www.youtube.com/watch?v=...",
    },
    thumbnail_url: {
      label: "缩略图链接",
      placeholder: "https://example.com/thumbnail.jpg",
    },
    file_url: {
      label: "文件链接",
      placeholder: "https://cdn.shopify.com/.../file.pdf",
    },
    version: {
      label: "版本",
      placeholder: "1.0",
    },
    release_notes: {
      label: "更新说明",
      placeholder: "本次版本的修复与改进说明。",
    },
    compatible_products: {
      label: "兼容产品",
      placeholder: "产品 A, 产品 B",
    },
    category: {
      label: "分类",
      placeholder: "通用, 安装, 故障排查",
    },
    product_model: {
      label: "适用产品",
      placeholder: "从店铺产品列表中选择",
    },
    sort_order: {
      label: "排序",
      placeholder: "0",
    },
    published: {
      label: "发布",
    },
  },
  content: {
    faq: {
      heading: "常见问题",
      singularName: "FAQ",
      description: "管理帮助中心中展示的常见问题。",
    },
    video_tutorial: {
      heading: "视频教程",
      singularName: "视频教程",
      description: "管理嵌入帮助中心的视频教程。",
    },
    tutorial: {
      heading: "图文教程",
      singularName: "教程",
      description: "管理分步骤图文教程。",
    },
    troubleshooting: {
      heading: "故障排查",
      singularName: "故障排查",
      description: "管理常见问题排查与解决方案。",
    },
    manual: {
      heading: "产品手册",
      singularName: "手册",
      description: "管理可下载的产品手册与文档。",
    },
    firmware: {
      heading: "固件下载",
      singularName: "固件",
      description: "管理固件下载与更新说明。",
    },
  },
  messages: {
    created: "已创建{{name}}。",
    updated: "已更新{{name}}。",
    deleted: "已删除{{name}}。",
    unknownAction: "未知操作。",
    somethingWrong: "出现错误，请重试。",
    fieldRequired: "{{label}}为必填项。",
    missingEntryId: "缺少条目 ID。",
  },
  placeholders: {
    faq_title: "如何重置设备？",
    video_title: "入门指南",
    video_description: "视频内容简介。",
    video_category: "安装, 维护",
    tutorial_title: "如何配对设备",
    tutorial_category: "安装, 使用",
    troubleshooting_title: "设备无法开机",
    troubleshooting_category: "电源, 硬件",
    manual_title: "产品 X 用户手册",
    manual_description: "手册简要说明。",
    manual_file: "https://cdn.shopify.com/.../manual.pdf",
    manual_category: "用户指南, 快速入门",
    firmware_title: "型号 X 固件",
    firmware_file: "https://cdn.shopify.com/.../firmware.bin",
  },
};
