import type { MessageTree } from "../types";

export const en: MessageTree = {
  nav: {
    dashboard: "Dashboard",
    content: "Content",
    categories: "Categories",
    settings: "Settings",
    faq: "FAQ",
    videos: "Video Tutorials",
    tutorials: "Tutorials",
    troubleshooting: "Troubleshooting",
    manuals: "Manuals",
    firmware: "Firmware",
  },
  dashboard: {
    title: "Help Center",
    welcomeHeading: "Welcome to Support Center",
    welcomeBody:
      "Manage your storefront help center content from one place. Create FAQs, video tutorials, written guides, troubleshooting articles, product manuals, and firmware downloads for your customers.",
    overviewHeading: "Content Overview",
    totalEntries: "Total entries: {{count}}",
    entries: "{{count}} entries",
    manage: "Manage",
    quickLinks: "Quick links",
    storefrontHeading: "Storefront setup",
    storefrontIntro:
      "Create a storefront Help Center page with global search and product model filtering:",
    storefrontStep1:
      'Go to Online Store → Pages → Add page (e.g. "Help Center")',
    storefrontStep2:
      "Open Theme Editor → Pages → select your Help Center page",
    storefrontStep3: 'Add section → Apps → "Help Center" block',
    storefrontStep4: "Create content and select applicable products from your catalog",
    storefrontStep5: "Only published entries appear on the storefront",
  },
  common: {
    helpCenter: "Help Center",
    published: "Published",
    draft: "Draft",
    edit: "Edit",
    cancelEdit: "Cancel edit",
    delete: "Delete",
    saveChanges: "Save changes",
    add: "Add {{name}}",
    create: "Create {{name}}",
    all: "All {{name}}",
    noEntries: "No entries yet. Create your first one above.",
    storefront: "Storefront",
    categoriesHint: "Use categories to group related content on the storefront.",
    selectProducts: "Select products",
    changeProducts: "Change products",
    productsSelected: "{{count}} products selected",
    productsHint: "Use the button to search and select applicable products in a modal.",
    productPickerError:
      "Unable to open the product picker. Make sure your account can view products.",
    noProducts: "No products selected yet.",
    noCategory: "Uncategorized",
    selectCategory: "Select a category",
  },
  contentManager: {
    storefrontBody:
      "Published entries appear on the Help Center page. Select products to enable filtering by product on the storefront.",
    editTitle: "Edit {{name}}",
    cancel: "Cancel",
    actions: "Actions",
  },
  fields: {
    question: {
      label: "Question",
      placeholder: "How do I reset my device?",
    },
    answer: {
      label: "Answer",
      placeholder: "Provide a clear answer for customers.",
    },
    title: {
      label: "Title",
      placeholder: "Enter a title",
    },
    description: {
      label: "Description",
      placeholder: "Enter a description",
    },
    body: {
      label: "Body",
      placeholder: "Write the content here.",
    },
    video_url: {
      label: "Video URL",
      placeholder: "https://www.youtube.com/watch?v=...",
    },
    thumbnail_url: {
      label: "Thumbnail URL",
      placeholder: "https://example.com/thumbnail.jpg",
    },
    file_url: {
      label: "File URL",
      placeholder: "https://cdn.shopify.com/.../file.pdf",
    },
    version: {
      label: "Version",
      placeholder: "1.0",
    },
    release_notes: {
      label: "Release Notes",
      placeholder: "Bug fixes and improvements in this release.",
    },
    compatible_products: {
      label: "Compatible Products",
      placeholder: "Product A, Product B",
    },
    category: {
      label: "Category",
      placeholder: "General, Setup, Troubleshooting",
    },
    name: {
      label: "Name",
      placeholder: "Enter a name",
    },
    product_model: {
      label: "Products",
      placeholder: "Select applicable products",
    },
    sort_order: {
      label: "Sort Order",
      placeholder: "0",
    },
    published: {
      label: "Published",
    },
  },
  content: {
    faq: {
      heading: "FAQ",
      singularName: "FAQ",
      description: "Manage frequently asked questions shown in your help center.",
    },
    video_tutorial: {
      heading: "Video Tutorials",
      singularName: "Video Tutorial",
      description: "Manage video tutorials embedded in your help center.",
    },
    tutorial: {
      heading: "Tutorials",
      singularName: "Tutorial",
      description: "Manage written step-by-step tutorials.",
    },
    troubleshooting: {
      heading: "Troubleshooting",
      singularName: "Troubleshooting Article",
      description: "Manage troubleshooting guides and fixes for common issues.",
    },
    manual: {
      heading: "Manuals",
      singularName: "Manual",
      description: "Manage downloadable product manuals and documentation.",
    },
    firmware: {
      heading: "Firmware",
      singularName: "Firmware",
      description: "Manage firmware downloads and release notes.",
    },
    category: {
      heading: "Categories",
      singularName: "Category",
      description: "Manage content categories for organizing help center articles.",
    },
  },
  messages: {
    created: "{{name}} created.",
    updated: "{{name}} updated.",
    deleted: "{{name}} deleted.",
    unknownAction: "Unknown action.",
    somethingWrong: "Something went wrong.",
    fieldRequired: "{{label}} is required.",
    missingEntryId: "Missing entry ID.",
  },
  placeholders: {
    faq_title: "How do I reset my device?",
    video_title: "Getting started guide",
    video_description: "Brief summary of the video content.",
    video_category: "Setup, Maintenance",
    tutorial_title: "How to pair your device",
    tutorial_category: "Setup, Usage",
    troubleshooting_title: "Device won't power on",
    troubleshooting_category: "Power, Hardware",
    manual_title: "Product X User Manual",
    manual_description: "Short description of the manual.",
    manual_file: "https://cdn.shopify.com/.../manual.pdf",
    manual_category: "User Guide, Quick Start",
    firmware_title: "Model X Firmware",
    firmware_file: "https://cdn.shopify.com/.../firmware.bin",
    category_name: "Setup",
    category_description: "Articles about initial setup and configuration.",
  },
  settings: {
    title: "Settings",
    languageHeading: "Interface Language",
    languageDescription: "Choose the language for the admin panel interface. This setting is saved locally and applies only to this browser.",
    saveLanguage: "Save language",
    saving: "Saving...",
    current: "Current",
  },
};
