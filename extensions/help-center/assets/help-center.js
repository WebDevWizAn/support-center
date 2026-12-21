(() => {
  const PLAY_ICON = `
    <svg viewBox="0 0 68 48" aria-hidden="true">
      <path d="M66.52 7.74a8 8 0 0 0-5.64-5.66C55.79.13 34 0 34 0S12.21.13 6.12 2.08a8 8 0 0 0-5.64 5.66C0 13.8 0 24 0 24s0 10.2 1.48 16.26a8 8 0 0 0 5.64 5.66C12.21 47.87 34 48 34 48s21.79-.13 27.88-2.08a8 8 0 0 0 5.64-5.66C68 34.2 68 24 68 24s0-10.2-1.48-16.26Z" fill="#f03"/>
      <path d="M45 24 27 14v20Z" fill="#fff"/>
    </svg>
  `;

  const CATEGORY_ICONS = window.HelpCenterCategoryIcons || {};

  function parseModels(...values) {
    const models = new Set();
    for (const value of values) {
      if (!value) continue;
      String(value)
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .split(/[,，;；\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
        .forEach((item) => models.add(item));
    }
    return Array.from(models);
  }

  function normalize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseCategoryTags(value) {
    if (Array.isArray(value)) {
      return value.map((item) => String(item || "").trim()).filter(Boolean);
    }

    const raw = String(value || "").trim();
    if (!raw) return [];

    if (raw.startsWith("[")) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item || "").trim()).filter(Boolean);
        }
      } catch {
        // Fall through to the legacy single-tag value.
      }
    }

    return [raw];
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderStoredText(value) {
    const text = String(value || "");
    if (!text.trim()) return "";
    if (/<[a-z][\s\S]*>/i.test(text)) return text;
    const richHtml = richTextJsonToHtml(text);
    if (richHtml) return richHtml;
    return escapeHtml(text).replace(/\n/g, "<br>");
  }

  function richTextJsonToHtml(value) {
    try {
      const documentNode = JSON.parse(value);
      if (documentNode?.type !== "root" || !Array.isArray(documentNode.children)) {
        return "";
      }
      return documentNode.children
        .map((node) => {
          const text = walkRichText(node);
          return text ? `<p>${escapeHtml(text)}</p>` : "";
        })
        .join("");
    } catch {
      return "";
    }
  }

  function walkRichText(node) {
    if (!node || typeof node !== "object") return "";
    if (node.type === "text") return node.value || "";
    return Array.isArray(node.children) ? node.children.map(walkRichText).join("") : "";
  }

  function interpolate(template, vars) {
    let value = template;
    for (const [key, replacement] of Object.entries(vars)) {
      value = value.replaceAll(`{{ ${key} }}`, String(replacement));
      value = value.replaceAll(`{{${key}}}`, String(replacement));
    }
    return value;
  }

  function extractYoutubeId(url) {
    const match = String(url).match(
      /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/,
    );
    return match ? match[1] : "";
  }

  function isDirectVideo(url) {
    return /(?:\.mp4|\.webm|\.mov|\.m4v)(?:$|\?)|cdn\.shopify\.com\/(?:videos|s\/files)\//i.test(
      String(url || ""),
    );
  }

  function videoPreviewSrc(url) {
    const value = String(url || "");
    return value.includes("#") ? value : `${value}#t=0.1`;
  }

  function videoThumbMedia(url, title, poster) {
    const thumb = poster || youtubeThumbnail(url);
    if (thumb) {
      return `<img src="${escapeHtml(thumb)}" alt="${escapeHtml(title || "")}" loading="lazy">`;
    }
    if (isDirectVideo(url)) {
      return `<video src="${escapeHtml(videoPreviewSrc(url))}" muted playsinline preload="metadata" tabindex="-1"></video>`;
    }
    return `<span class="help-center__video-thumb-fallback"></span>`;
  }

  function youtubeThumbnail(url) {
    const id = extractYoutubeId(url);
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "";
  }

  function toEmbedUrl(url) {
    const id = extractYoutubeId(url);
    if (id) return `https://www.youtube.com/embed/${id}?autoplay=1`;
    return url;
  }

  function getVideoThumbnail(item) {
    if (item.thumbnailUrl) return item.thumbnailUrl;
    return youtubeThumbnail(item.videoUrl);
  }

  function videoCoverMarkup(url, title, options = {}) {
    const poster = options.poster || youtubeThumbnail(url);
    const media = videoThumbMedia(url, title, poster);
    const thumb = `<span class="help-center__video-thumb">${media}<span class="help-center__video-play">${PLAY_ICON}</span></span>`;
    if (options.interactive === false) {
      return `<div class="help-center__video-card help-center__video-card--embed" aria-hidden="true">${thumb}</div>`;
    }
    return `<button type="button" class="help-center__video-card help-center__video-card--embed" data-video-url="${escapeHtml(url)}" data-video-title="${escapeHtml(title || "")}">${thumb}</button>`;
  }

  function parseHtmlFragment(html) {
    const wrap = document.createElement("div");
    wrap.innerHTML = String(html || "");
    return wrap;
  }

  function videoElementSource(video) {
    return video.getAttribute("src") || video.querySelector("source")?.getAttribute("src") || "";
  }

  function embeddedVideoSource(html) {
    const wrap = parseHtmlFragment(html);
    const iframe = wrap.querySelector("iframe[src]");
    if (iframe && extractYoutubeId(iframe.getAttribute("src") || "")) {
      return { url: iframe.getAttribute("src") || "", poster: "" };
    }
    const video = wrap.querySelector("video");
    if (!video) return null;
    const url = videoElementSource(video);
    return url ? { url, poster: video.getAttribute("poster") || "" } : null;
  }

  function stripEmbeddedVideos(html) {
    const wrap = parseHtmlFragment(html);
    wrap.querySelectorAll("iframe, video").forEach((node) => node.remove());
    return wrap.innerHTML;
  }

  function withVideoCovers(html) {
    const wrap = parseHtmlFragment(html);
    wrap.querySelectorAll("iframe[src]").forEach((iframe) => {
      const src = iframe.getAttribute("src") || "";
      if (!extractYoutubeId(src)) return;
      iframe.outerHTML = videoCoverMarkup(src, iframe.getAttribute("title") || "");
    });
    wrap.querySelectorAll("video").forEach((video) => {
      const src = videoElementSource(video);
      if (!src) return;
      video.outerHTML = videoCoverMarkup(src, "", { poster: video.getAttribute("poster") || "" });
    });
    return wrap.innerHTML;
  }

  const PLACEHOLDER_ICON = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2"></rect>
      <circle cx="8.5" cy="8.5" r="1.5"></circle>
      <polyline points="21 15 16 10 5 21"></polyline>
    </svg>
  `;

  class HelpCenterApp {
    constructor(root) {
      this.root = root;
      this.view = "home";
      this.selectedProduct = "";
      this.searchQuery = "";
      this.detailQuery = "";
      this.activeTab = "video";
      this.activeCategory = "all";

      this.homeView = root.querySelector("[data-help-view-home]");
      this.detailView = root.querySelector("[data-help-view-detail]");
      this.productPanel = root.querySelector("[data-help-product-panel]");
      this.searchPanel = root.querySelector("[data-help-search-panel]");
      this.heroSearch = root.querySelector("[data-help-search-hero]");
      this.detailSearch = root.querySelector("[data-help-search-detail]");
      this.productGrid = root.querySelector("[data-help-product-grid]");
      this.productsEmpty = root.querySelector("[data-help-products-empty]");
      this.breadcrumbProduct = root.querySelector(
        "[data-help-breadcrumb-product]",
      );
      this.categoryNav = root.querySelector("[data-help-category-nav]");
      this.subcategoryNav = root.querySelector("[data-help-subcategory-nav]");
      this.anchors = root.querySelector("[data-help-anchors]");
      this.sectionTitle = root.querySelector("[data-help-section-title]");
      this.detailTitle = root.querySelector("[data-help-detail-title]");
      this.results = root.querySelector("[data-help-results]");
      this.searchResults = root.querySelector("[data-help-search-results]");
      this.summary = root.querySelector("[data-help-summary]");
      this.videoModal = root.querySelector("[data-help-video-modal]");
      this.videoEmbed = root.querySelector("[data-help-video-embed]");
      // 记录弹窗的原始父节点，用于关闭后恢复位置
      this.videoModalParent = this.videoModal ? this.videoModal.parentNode : null;
      this.tutorialModal = root.querySelector("[data-help-tutorial-modal]");
      this.tutorialBody = root.querySelector("[data-help-tutorial-body]");
      this.tutorialModalParent = this.tutorialModal ? this.tutorialModal.parentNode : null;

      this.configuredProductsOnly =
        root.dataset.configuredProductsOnly === "true";

      this.showFlags = {
        faq: root.dataset.showFaq !== "false",
        video: root.dataset.showVideos !== "false",
        tutorial: root.dataset.showTutorials !== "false",
        troubleshooting: root.dataset.showTroubleshooting !== "false",
        manual: root.dataset.showManuals !== "false",
        firmware: root.dataset.showFirmware !== "false",
      };

      this.searchPlaceholder =
        root.dataset.searchPlaceholder || "搜索支持内容";
      this.emptyText = root.dataset.emptyText || "未找到匹配的内容。";
      this.noProductsText =
        root.dataset.noProductsText || "未找到支持产品。";

      const i18nNode = root.querySelector("[data-help-center-i18n]");
      this.i18n = i18nNode
        ? JSON.parse(i18nNode.textContent || "{}")
        : {};

      const productsNode = root.querySelector("[data-help-center-products]");
      this.products = productsNode
        ? JSON.parse(productsNode.textContent || "[]")
        : [];

      this.productMap = {};
      for (const product of this.products) {
        this.productMap[product.handle] = product;
      }

      const dataNode = root.querySelector("[data-help-center-entries]");
      this.items = dataNode ? JSON.parse(dataNode.textContent || "[]") : [];

      for (const item of this.items) {
        if (item.bodyHtml) item.bodyHtml = renderStoredText(item.bodyHtml);
        item.productModels = parseModels(
          item.productModel,
          item.compatibleProducts,
        );
        item.categories = parseCategoryTags(item.category);
        item.category = item.categories.join(", ");
        item.searchText = normalize(
          `${item.searchText || ""} ${item.category}`,
        );
      }

      this.items.sort(
        (left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0),
      );

      this.tabDefinitions = this.buildTabDefinitions();
      this.supportProducts = this.buildSupportProducts();
      this.readUrlState();
      this.renderProductGrid();
      this.bindEvents();
      this.applyView();
      this.render();
    }

    buildTabDefinitions() {
      const tabs = [];

      if (this.showFlags.video) {
        tabs.push({
          id: "video",
          types: ["video"],
          label: this.i18n.tabVideos || "Getting Started",
          icon: "video",
        });
      }

      if (this.showFlags.tutorial) {
        tabs.push({
          id: "tutorial",
          types: ["tutorial"],
          label: this.i18n.tabTutorials || "Operation & Features",
          icon: "tutorial",
        });
      }

      if (this.showFlags.troubleshooting) {
        tabs.push({
          id: "troubleshooting",
          types: ["troubleshooting"],
          label: this.i18n.tabTroubleshooting || "Troubleshooting",
          icon: "troubleshooting",
        });
      }

      if (this.showFlags.firmware) {
        tabs.push({
          id: "maintenance",
          types: ["firmware"],
          label: this.i18n.tabFirmware || "Maintenance",
          icon: "download",
        });
      }

      if (this.showFlags.faq) {
        tabs.push({
          id: "faq",
          types: ["faq"],
          label: this.i18n.tabFaq || "FAQs",
          icon: "faq",
        });
      }

      if (this.showFlags.manual) {
        tabs.push({
          id: "manual",
          types: ["manual"],
          label: this.i18n.tabManuals || "User manual",
          icon: "download",
        });
      }

      return tabs;
    }

    buildSupportProducts() {
      if (this.configuredProductsOnly) {
        return this.products;
      }

      const handlesWithContent = new Set();
      for (const item of this.items) {
        for (const handle of item.productModels) {
          handlesWithContent.add(handle);
        }
      }
      return this.products.filter((product) =>
        handlesWithContent.has(product.handle),
      );
    }

    productLabel(handle) {
      return this.productMap[handle]?.title || handle;
    }

    getProductItems(handle, tabId = this.activeTab) {
      const tab = this.tabDefinitions.find((entry) => entry.id === tabId);
      if (!tab) return [];

      return this.items.filter(
        (item) =>
          tab.types.includes(item.type) &&
          item.productModels.some(
            (model) => normalize(model) === normalize(handle),
          ),
      );
    }

    readUrlState() {
      const params = new URLSearchParams(window.location.search);
      const product = params.get("product");
      const query = params.get("q");
      const tab = params.get("tab");
      const category = params.get("category");

      if (product && this.productMap[product]) {
        this.view = "product";
        this.selectedProduct = product;
        if (tab && this.tabDefinitions.some((entry) => entry.id === tab)) {
          this.activeTab = tab;
        } else {
          this.activeTab = this.tabDefinitions[0]?.id || "video";
        }
        this.activeCategory = category || "all";
        return;
      }

      if (query) {
        this.view = "search";
        this.searchQuery = query;
        if (this.heroSearch) this.heroSearch.value = query;
      }
    }

    updateUrl() {
      const url = new URL(window.location.href);
      url.searchParams.delete("product");
      url.searchParams.delete("q");
      url.searchParams.delete("tab");
      url.searchParams.delete("category");

      if (this.view === "product" && this.selectedProduct) {
        url.searchParams.set("product", this.selectedProduct);
        url.searchParams.set("tab", this.activeTab);
        if (this.activeCategory && this.activeCategory !== "all") {
          url.searchParams.set("category", this.activeCategory);
        }
      }

      if (this.view === "search" && this.searchQuery) {
        url.searchParams.set("q", this.searchQuery);
      }

      window.history.replaceState({}, "", url);
    }

    renderProductGrid() {
      if (!this.productGrid) return;

      const products = this.supportProducts;

      if (products.length === 0) {
        this.productGrid.innerHTML = "";
        if (this.productsEmpty) {
          this.productsEmpty.hidden = false;
          this.productsEmpty.textContent = this.noProductsText;
        }
        return;
      }

      if (this.productsEmpty) this.productsEmpty.hidden = true;

      this.productGrid.innerHTML = products
        .map((product) => {
          const imageMarkup = product.imageUrl
            ? `<img src="${escapeHtml(product.imageUrl)}" alt="${escapeHtml(product.title)}" loading="lazy" width="600" height="600">`
            : `<div class="help-center__product-placeholder">${PLACEHOLDER_ICON}</div>`;

          return `
            <button type="button" class="help-center__product-card" data-product="${escapeHtml(product.handle)}">
              ${imageMarkup}
              <h3>${escapeHtml(product.title)}</h3>
            </button>
          `;
        })
        .join("");

      this.productGrid
        .querySelectorAll("[data-product]")
        .forEach((button) => {
          button.addEventListener("click", () => {
            this.openProduct(button.dataset.product || "");
          });
        });
    }

    openProduct(handle) {
      if (!handle || !this.productMap[handle]) return;

      this.view = "product";
      this.selectedProduct = handle;
      this.searchQuery = "";
      this.detailQuery = "";
      this.activeCategory = "all";

      this.activeTab = this.tabDefinitions[0]?.id || "video";

      if (this.detailSearch) this.detailSearch.value = "";

      this.updateUrl();
      this.applyView();
      this.render();
      this.detailView?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    openSearch(query) {
      const trimmed = query.trim();
      if (!trimmed) return;

      this.view = "search";
      this.searchQuery = trimmed;
      this.selectedProduct = "";
      this.detailQuery = trimmed;

      if (this.detailSearch) this.detailSearch.value = trimmed;

      this.updateUrl();
      this.applyView();
      this.render();
      this.detailView?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    goHome() {
      this.view = "home";
      this.selectedProduct = "";
      this.searchQuery = "";
      this.detailQuery = "";
      this.activeCategory = "all";
      this.closeVideoModal();

      if (this.heroSearch) this.heroSearch.value = "";
      if (this.detailSearch) this.detailSearch.value = "";

      this.updateUrl();
      this.applyView();
      this.homeView?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    applyView() {
      const isHome = this.view === "home";

      if (this.homeView) this.homeView.hidden = !isHome;
      if (this.detailView) this.detailView.hidden = isHome;

      if (!isHome) {
        const isProduct = this.view === "product";
        if (this.productPanel) this.productPanel.hidden = !isProduct;
        if (this.searchPanel) this.searchPanel.hidden = isProduct;

        const productSep = this.root.querySelector(
          ".help-center__breadcrumb-sep--product",
        );
        if (productSep) productSep.hidden = !isProduct;
        if (this.breadcrumbProduct) {
          this.breadcrumbProduct.hidden = !isProduct;
          if (isProduct) {
            this.breadcrumbProduct.textContent = this.productLabel(
              this.selectedProduct,
            );
          }
        }

        if (this.view === "search" && this.detailTitle) {
          this.detailTitle.textContent = interpolate(
            this.i18n.searchResultsFor || '搜索 "{{ query }}" 的结果',
            { query: this.searchQuery },
          );
        }
      }
    }

    renderEmptyState(message) {
      return `
        <div class="help-center__empty-state" role="status">
          <span class="help-center__empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="4" y="4" width="16" height="16" rx="2"></rect>
              <line x1="8" y1="12" x2="16" y2="12"></line>
            </svg>
          </span>
          <p class="help-center__empty-state-text">${escapeHtml(message)}</p>
        </div>
      `;
    }

    renderCategoryNav() {
      if (!this.categoryNav) return;

      const tabs = this.tabDefinitions;
      if (tabs.length === 0) {
        this.categoryNav.innerHTML = "";
        return;
      }

      if (!tabs.some((tab) => tab.id === this.activeTab)) {
        this.activeTab = tabs[0].id;
      }

      this.categoryNav.innerHTML = tabs
        .map(
          (tab) => `
          <button
            type="button"
            class="help-center__category${tab.id === this.activeTab ? " is-active" : ""}"
            data-category-tab="${escapeHtml(tab.id)}"
          >
            <span class="help-center__category-icon help-center__category-icon--${escapeHtml(tab.icon)}">${CATEGORY_ICONS[tab.icon] || ""}</span>
            <span class="help-center__category-label">${escapeHtml(tab.label)}</span>
          </button>
        `,
        )
        .join("");

      this.categoryNav
        .querySelectorAll("[data-category-tab]")
        .forEach((button) => {
          button.addEventListener("click", () => {
            this.activeTab = button.dataset.categoryTab || "video";
            this.activeCategory = "all";
            this.updateUrl();
            this.render();
          });
        });

      const activeTabDef = tabs.find((tab) => tab.id === this.activeTab);
      if (this.sectionTitle && activeTabDef) {
        this.sectionTitle.textContent = activeTabDef.label;
      }
    }

    renderSubcategoryNav(items) {
      if (!this.subcategoryNav) return;

      const categories = Array.from(
        new Set(items.flatMap((item) => item.categories || []).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b));

      if (categories.length === 0) {
        this.subcategoryNav.hidden = true;
        this.subcategoryNav.innerHTML = "";
        return;
      }

      this.subcategoryNav.hidden = false;
      const allLabel = this.i18n.subcategoryAll || "全部";

      this.subcategoryNav.innerHTML = [
        `<button type="button" class="help-center__subcategory${this.activeCategory === "all" ? " is-active" : ""}" data-subcategory="all">${escapeHtml(allLabel)}</button>`,
        ...categories.map(
          (category) =>
            `<button type="button" class="help-center__subcategory${this.activeCategory === category ? " is-active" : ""}" data-subcategory="${escapeHtml(category)}">${escapeHtml(category)}</button>`,
        ),
      ].join("");

      this.subcategoryNav
        .querySelectorAll("[data-subcategory]")
        .forEach((button) => {
          button.addEventListener("click", () => {
            this.activeCategory = button.dataset.subcategory || "all";
            this.updateUrl();
            this.render();
          });
        });
    }

    renderAnchors(showManual, showFirmware) {
      if (!this.anchors) return;

      if (!showManual && !showFirmware) {
        this.anchors.hidden = true;
        this.anchors.innerHTML = "";
        return;
      }

      if (showManual && showFirmware) {
        this.anchors.hidden = false;
        this.anchors.innerHTML = `
          <button type="button" class="help-center__anchor" data-anchor="help-center-manual">${escapeHtml(this.i18n.sectionManual || "产品手册")}</button>
          <button type="button" class="help-center__anchor" data-anchor="help-center-firmware">${escapeHtml(this.i18n.sectionFirmware || "固件")}</button>
        `;
        this.anchors.querySelectorAll("[data-anchor]").forEach((button) => {
          button.addEventListener("click", () => {
            const target = this.root.querySelector(
              `#${button.dataset.anchor}`,
            );
            target?.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        });
        return;
      }

      this.anchors.hidden = true;
      this.anchors.innerHTML = "";
    }

    filterByCategory(items) {
      if (this.activeCategory === "all") return items;
      return items.filter((item) =>
        (item.categories || []).some(
          (category) => normalize(category) === normalize(this.activeCategory),
        ),
      );
    }

    filterByQuery(items, query) {
      const normalized = normalize(query);
      if (!normalized) return items;
      return items.filter((item) => item.searchText.includes(normalized));
    }

    renderProductContent() {
      if (!this.results) return;

      const allTabItems = this.getProductItems(
        this.selectedProduct,
        this.activeTab,
      );
      const tabBaseItems = this.filterByQuery(allTabItems, this.detailQuery);
      const tabItems = this.filterByCategory(tabBaseItems);

      this.renderCategoryNav();
      this.renderSubcategoryNav(allTabItems);
      this.renderAnchors(
        tabBaseItems.some((item) => item.type === "manual"),
        tabBaseItems.some((item) => item.type === "firmware"),
      );

      if (allTabItems.length === 0) {
        this.results.innerHTML = this.renderEmptyState(
          this.i18n.noContentYet || "暂无内容。",
        );
        return;
      }

      if (tabItems.length === 0) {
        this.results.innerHTML = this.renderEmptyState(this.emptyText);
        return;
      }

      switch (this.activeTab) {
        case "video":
          this.results.innerHTML = this.renderVideoGrid(tabItems);
          this.bindVideoCards();
          break;
        case "faq":
          this.results.innerHTML = this.renderFaqList(tabItems);
          this.bindVideoCards();
          break;
        case "tutorial":
          this.results.innerHTML = this.renderTutorialList(tabItems);
          this.bindTutorialCards();
          break;
        case "troubleshooting":
          this.results.innerHTML = this.renderFaqList(tabItems);
          this.bindVideoCards();
          break;
        case "maintenance":
          this.results.innerHTML = this.renderMaintenanceList(tabItems);
          this.bindVideoCards();
          break;
        case "manual":
        case "download":
          this.results.innerHTML = this.renderDownloadSections(tabItems);
          this.bindVideoCards();
          break;
        default:
          this.results.innerHTML = "";
      }
    }

    renderVideoGrid(items) {
      return `
        <div class="help-center__video-grid">
          ${items
            .map((item) => {
              return `
                <button
                  type="button"
                  class="help-center__video-card"
                  data-video-url="${escapeHtml(item.videoUrl)}"
                  data-video-title="${escapeHtml(item.title)}"
                >
                  <div class="help-center__video-thumb">
                    ${videoThumbMedia(item.videoUrl, item.title, getVideoThumbnail(item))}
                    <span class="help-center__video-thumb-title">${escapeHtml(item.title)}</span>
                    <span class="help-center__video-play">${PLAY_ICON}</span>
                  </div>
                </button>
              `;
            })
            .join("")}
        </div>
      `;
    }

    renderFaqList(items) {
      return `
        <div class="help-center__faq-list">
          ${items
            .map(
              (item) => `
              <details class="help-center__faq-item">
                <summary>${escapeHtml(item.title)}</summary>
                <div class="help-center__faq-answer help-center__rich-text">${withVideoCovers(item.bodyHtml)}</div>
              </details>
            `,
            )
            .join("")}
        </div>
      `;
    }

    renderTutorialList(items) {
      return `
        <div class="help-center__article-list">
          ${items
            .map((item) => {
              const embedded = embeddedVideoSource(item.bodyHtml);
              return `
              <article class="help-center__article-item" data-tutorial-title="${escapeHtml(item.title)}">
                ${
                  embedded
                    ? videoCoverMarkup(embedded.url, item.title, {
                        interactive: false,
                        poster: embedded.poster,
                      })
                    : ""
                }
                <div class="help-center__article-info">
                  <h3>${escapeHtml(item.title)}</h3>
                  ${item.category ? `<p class="help-center__article-meta">${escapeHtml(item.category)}</p>` : ""}
                </div>
                <div class="help-center__article-body help-center__rich-text">${stripEmbeddedVideos(item.bodyHtml)}</div>
              </article>
            `;
            })
            .join("")}
        </div>
      `;
    }

    renderMaintenanceList(items) {
      return `
        <div class="help-center__article-list">
          ${items
            .map((item) => {
              return `
                <article class="help-center__download-item">
                  <div class="help-center__download-info">
                    <h3>${escapeHtml(item.title)}</h3>
                    ${
                      item.videoUrl
                        ? `<button type="button" class="help-center__video-card help-center__video-card--inline" data-video-url="${escapeHtml(item.videoUrl)}" data-video-title="${escapeHtml(item.title)}">
                            <div class="help-center__video-thumb">
                              ${videoThumbMedia(item.videoUrl, item.title, getVideoThumbnail(item))}
                              <span class="help-center__video-play">${PLAY_ICON}</span>
                            </div>
                          </button>`
                        : ""
                    }
                  </div>
                  ${
                    item.fileUrl
                      ? `<a class="help-center__download-btn" href="${escapeHtml(item.fileUrl)}" target="_blank" rel="noopener">${escapeHtml(this.i18n.downloadFirmware || "下载 SOP")}</a>`
                      : ""
                  }
                </article>
              `;
            })
            .join("")}
        </div>
      `;
    }

    renderDownloadSections(items) {
      const manuals = items.filter((item) => item.type === "manual");
      const firmware = items.filter((item) => item.type === "firmware");
      const sections = [];

      if (manuals.length > 0) {
        sections.push(`
          <section class="help-center__result-group" id="help-center-manual">
            <h2 class="help-center__result-group-title">${escapeHtml(this.i18n.sectionManual || "产品手册")}</h2>
            ${manuals
              .map(
                (item) => `
                <article class="help-center__download-item">
                  <div class="help-center__download-info">
                    <h3>${escapeHtml(item.title)}</h3>
                    ${item.description ? `<div class="help-center__rich-text">${renderStoredText(item.description)}</div>` : ""}
                    ${item.version ? `<p class="help-center__download-meta">v${escapeHtml(item.version)}</p>` : ""}
                  </div>
                  ${
                    item.fileUrl
                      ? `<a class="help-center__download-btn" href="${escapeHtml(item.fileUrl)}" target="_blank" rel="noopener">${escapeHtml(this.i18n.downloadManual || "下载手册")}</a>`
                      : ""
                  }
                </article>
              `,
              )
              .join("")}
          </section>
        `);
      }

      if (firmware.length > 0) {
        sections.push(`
          <section class="help-center__result-group" id="help-center-firmware">
            <h2 class="help-center__result-group-title">${escapeHtml(this.i18n.sectionFirmware || "固件")}</h2>
            ${firmware
              .map(
                (item) => `
                <article class="help-center__download-item">
                  <div class="help-center__download-info">
                    <h3>${escapeHtml(item.title)}</h3>
                    ${item.version ? `<p class="help-center__download-meta">v${escapeHtml(item.version)}</p>` : ""}
                    ${
                      item.videoUrl
                        ? videoCoverMarkup(item.videoUrl, item.title, {
                            poster: getVideoThumbnail(item),
                          })
                        : ""
                    }
                    ${
                      item.bodyHtml
                        ? `<div class="help-center__rich-text">${withVideoCovers(item.bodyHtml)}</div>`
                        : ""
                    }
                  </div>
                  ${
                    item.fileUrl
                      ? `<a class="help-center__download-btn" href="${escapeHtml(item.fileUrl)}" target="_blank" rel="noopener">${escapeHtml(this.i18n.downloadFirmware || "下载固件")}</a>`
                      : ""
                  }
                </article>
              `,
              )
              .join("")}
          </section>
        `);
      }

      return sections.join("");
    }

    renderSearchContent() {
      if (!this.searchResults) return;

      const filtered = this.filterByQuery(this.items, this.searchQuery);

      if (this.summary) {
        this.summary.textContent = interpolate(
          this.i18n.resultsCount || "{{ count }} result(s)",
          { count: filtered.length },
        );
      }

      if (filtered.length === 0) {
        this.searchResults.innerHTML = this.renderEmptyState(this.emptyText);
        return;
      }

      this.searchResults.innerHTML = filtered
        .map((item) => this.renderSearchItem(item))
        .join("");
      this.bindVideoCards(this.searchResults);
      this.bindTutorialCards(this.searchResults);
    }

    renderSearchItem(item) {
      const productNames = (item.productModels || [])
        .map((handle) => this.productLabel(handle))
        .join(", ");

      if (item.type === "video") {
        return `
          <div class="help-center__search-result">
            <span class="help-center__badge">${escapeHtml(item.typeLabel)}</span>
            <button type="button" class="help-center__video-card help-center__video-card--inline" data-video-url="${escapeHtml(item.videoUrl)}" data-video-title="${escapeHtml(item.title)}">
              <div class="help-center__video-thumb">
                ${videoThumbMedia(item.videoUrl, item.title, getVideoThumbnail(item))}
                <span class="help-center__video-thumb-title">${escapeHtml(item.title)}</span>
                <span class="help-center__video-play">${PLAY_ICON}</span>
              </div>
            </button>
            ${productNames ? `<p class="help-center__search-meta">${escapeHtml(productNames)}</p>` : ""}
          </div>
        `;
      }

      if (item.type === "tutorial") {
        const embedded = embeddedVideoSource(item.bodyHtml);
        return `
          <article class="help-center__search-card help-center__article-item" data-tutorial-title="${escapeHtml(item.title)}">
            <span class="help-center__badge">${escapeHtml(item.typeLabel)}</span>
            ${
              embedded
                ? videoCoverMarkup(embedded.url, item.title, {
                    interactive: false,
                    poster: embedded.poster,
                  })
                : ""
            }
            <h3>${escapeHtml(item.title)}</h3>
            ${productNames ? `<p class="help-center__search-meta">${escapeHtml(productNames)}</p>` : ""}
            ${item.bodyHtml ? `<div class="help-center__rich-text help-center__article-body">${stripEmbeddedVideos(item.bodyHtml)}</div>` : ""}
          </article>
        `;
      }

      const embedded = embeddedVideoSource(item.bodyHtml);
      return `
        <article class="help-center__search-card">
          <span class="help-center__badge">${escapeHtml(item.typeLabel)}</span>
          <h3>${escapeHtml(item.title)}</h3>
          ${productNames ? `<p class="help-center__search-meta">${escapeHtml(productNames)}</p>` : ""}
          ${
            item.videoUrl
              ? videoCoverMarkup(item.videoUrl, item.title, {
                  poster: getVideoThumbnail(item),
                })
              : embedded
                ? videoCoverMarkup(embedded.url, item.title, { poster: embedded.poster })
                : ""
          }
          ${item.bodyHtml ? `<div class="help-center__rich-text">${stripEmbeddedVideos(item.bodyHtml)}</div>` : ""}
          ${item.description ? `<div class="help-center__rich-text">${renderStoredText(item.description)}</div>` : ""}
          ${
            item.fileUrl
              ? `<a class="help-center__download-btn" href="${escapeHtml(item.fileUrl)}" target="_blank" rel="noopener">${escapeHtml(this.i18n.downloadManual || "下载手册")}</a>`
              : ""
          }
        </article>
      `;
    }

    bindVideoCards(container = this.results) {
      container?.querySelectorAll("[data-video-url]").forEach((button) => {
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.openVideoModal(
            button.dataset.videoUrl || "",
            button.dataset.videoTitle || "",
          );
        });
      });
    }

    openVideoModal(url, title) {
      if (!this.videoModal || !this.videoEmbed || !url) return;

      this.videoEmbed.innerHTML = isDirectVideo(url)
        ? `<video src="${escapeHtml(url)}" title="${escapeHtml(title)}" controls autoplay playsinline></video>`
        : `<iframe src="${escapeHtml(toEmbedUrl(url))}" title="${escapeHtml(title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;

      // 将弹窗 teleport 到 body 末尾，脱离父容器的 stacking context 限制
      // 避免主题的 transform / contain / isolation 等 CSS 属性影响 fixed 定位层级
      document.body.appendChild(this.videoModal);

      this.videoModal.hidden = false;
      document.body.style.overflow = "hidden";
    }

    closeVideoModal() {
      if (!this.videoModal || !this.videoEmbed) return;
      this.videoModal.hidden = true;
      this.videoEmbed.innerHTML = "";
      document.body.style.overflow =
        this.tutorialModal && !this.tutorialModal.hidden ? "hidden" : "";

      // 将弹窗节点移回原始父容器，保持 DOM 结构完整
      if (this.videoModalParent && !this.videoModalParent.contains(this.videoModal)) {
        this.videoModalParent.appendChild(this.videoModal);
      }
    }

    /* =====================================================
       图文教程弹窗控制方法（Teleport + URL 状态同步机制）
       ===================================================== */

    bindTutorialCards(container = this.results) {
      container?.querySelectorAll(".help-center__article-item").forEach((card) => {
        card.addEventListener("click", () => {
          const title = card.getAttribute("data-tutorial-title") || "";
          this.openTutorialModalByTitle(title);
        });
      });
    }

    openTutorialModalByTitle(title) {
      if (!this.tutorialModal || !this.tutorialBody || !title) return;

      // 匹配对应标题的教程数据
      const item = this.items.find(
        (x) => x.type === "tutorial" && x.title === title
      );
      if (!item) return;

      // 渲染文章细节
      this.tutorialBody.innerHTML = `
        <h1 class="help-center__tutorial-title" style="margin-top: 0; font-size: 1.8rem; margin-bottom: 0.5em; border-bottom: 1px solid var(--hc-border); padding-bottom: 0.5em; color: var(--hc-text);">${escapeHtml(item.title)}</h1>
        ${item.category ? `<p class="help-center__article-meta" style="margin-bottom: 2em; color: var(--hc-muted); font-size: 0.9rem;">${escapeHtml(item.category)}</p>` : ""}
        <div class="help-center__rich-content help-center__rich-text">${withVideoCovers(item.bodyHtml)}</div>
      `;
      this.bindVideoCards(this.tutorialBody);

      // 弹窗 Teleport 至 body 底端，脱离父容器隔离层限制，解决 z-index 难题
      document.body.appendChild(this.tutorialModal);

      this.tutorialModal.hidden = false;
      document.body.style.overflow = "hidden";

      // 更新地址栏参数 ?tutorial=title
      const url = new URL(window.location.href);
      url.searchParams.set("tutorial", title);
      window.history.pushState({ isModalOpen: true }, "", url.toString());
    }

    closeTutorialModal() {
      if (!this.tutorialModal || !this.tutorialBody) return;

      this.tutorialModal.hidden = true;
      this.tutorialBody.innerHTML = "";
      document.body.style.overflow = "";

      // 将弹窗移回其原先的父容器中
      if (this.tutorialModalParent && !this.tutorialModalParent.contains(this.tutorialModal)) {
        this.tutorialModalParent.appendChild(this.tutorialModal);
      }

      // 清除地址栏参数 ?tutorial
      const url = new URL(window.location.href);
      url.searchParams.delete("tutorial");
      window.history.pushState({}, "", url.toString());
    }

    bindEvents() {
      const heroSubmit = this.root.querySelector("[data-help-search-submit]");
      const detailSubmit = this.root.querySelector(
        "[data-help-search-detail-submit]",
      );

      this.root.querySelectorAll("[data-help-back]").forEach((button) => {
        button.addEventListener("click", () => this.goHome());
      });

      if (this.heroSearch) {
        this.heroSearch.placeholder = this.searchPlaceholder;
        this.heroSearch.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            this.openSearch(this.heroSearch.value);
          }
        });
      }

      heroSubmit?.addEventListener("click", () => {
        this.openSearch(this.heroSearch?.value || "");
      });

      if (this.detailSearch) {
        this.detailSearch.placeholder = this.searchPlaceholder;
        this.detailSearch.addEventListener("input", () => {
          this.detailQuery = this.detailSearch.value;
          if (this.view === "product") this.render();
        });
        this.detailSearch.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            this.detailQuery = this.detailSearch.value;
            if (this.view === "search") {
              this.searchQuery = this.detailQuery.trim();
              if (this.detailTitle) {
                this.detailTitle.textContent = interpolate(
                  this.i18n.searchResultsFor || '搜索 "{{ query }}" 的结果',
                  { query: this.searchQuery },
                );
              }
              this.updateUrl();
              this.renderSearchContent();
              return;
            }
            this.render();
          }
        });
      }

      detailSubmit?.addEventListener("click", () => {
        this.detailQuery = this.detailSearch?.value || "";
        if (this.view === "search") {
          this.searchQuery = this.detailQuery.trim();
          if (this.detailTitle) {
            this.detailTitle.textContent = interpolate(
              this.i18n.searchResultsFor || '搜索 "{{ query }}" 的结果',
              { query: this.searchQuery },
            );
          }
          this.updateUrl();
          this.renderSearchContent();
          return;
        }
        this.render();
      });

      this.videoModal?.querySelectorAll("[data-help-video-close]").forEach((button) => {
        button.addEventListener("click", () => this.closeVideoModal());
      });

      this.tutorialModal?.querySelectorAll("[data-help-tutorial-close]").forEach((button) => {
        button.addEventListener("click", () => this.closeTutorialModal());
      });

      window.addEventListener("popstate", () => {
        this.closeVideoModal();
        this.closeTutorialModal();
        this.view = "home";
        this.selectedProduct = "";
        this.searchQuery = "";
        this.detailQuery = "";
        this.readUrlState();
        this.applyView();
        this.render();
      });
    }

    render() {
      if (this.view === "home") return;

      if (this.view === "product") {
        this.renderProductContent();
        return;
      }

      this.renderSearchContent();
    }
  }

  document.querySelectorAll("[data-help-center-root]").forEach((root) => {
    new HelpCenterApp(root);
  });
})();
