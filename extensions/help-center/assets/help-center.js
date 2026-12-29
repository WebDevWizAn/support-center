(() => {
  const PLAY_ICON = `
    <svg viewBox="0 0 68 48" aria-hidden="true">
      <path d="M66.52 7.74a8 8 0 0 0-5.64-5.66C55.79.13 34 0 34 0S12.21.13 6.12 2.08a8 8 0 0 0-5.64 5.66C0 13.8 0 24 0 24s0 10.2 1.48 16.26a8 8 0 0 0 5.64 5.66C12.21 47.87 34 48 34 48s21.79-.13 27.88-2.08a8 8 0 0 0 5.64-5.66C68 34.2 68 24 68 24s0-10.2-1.48-16.26Z" fill="#f03"/>
      <path d="M45 24 27 14v20Z" fill="#fff"/>
    </svg>
  `;

  const TYPE_SEARCH_ALIASES = {
    faq: "faqs faq",
    video: "getting started videos tutorials",
    tutorial: "operation features tutorials",
    troubleshooting: "troubleshooting",
    manual: "product manuals user manual driver download",
    firmware: "maintenance firmware update sop driver download",
  };

  function stripHtmlComments(value) {
    return String(value || "").replace(/<!--[\s\S]*?-->/g, "");
  }

  function parseEmbeddedJson(text, fallback) {
    const cleaned = stripHtmlComments(text).trim();
    if (!cleaned) return fallback;
    try {
      return JSON.parse(cleaned);
    } catch {
      return fallback;
    }
  }

  function parseModels(...values) {
    const models = new Set();
    for (const value of values) {
      if (!value) continue;
      stripHtmlComments(value)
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

  function numericId(value) {
    const match = String(value || "").match(/(\d+)(?:\?.*)?$/);
    return match ? match[1] : "";
  }

  function productDescription(value) {
    const text = String(value || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text.length <= 220 ? text : `${text.slice(0, 217)}...`;
  }

  function createProductResolver(products) {
    const index = (pick) => {
      const map = new Map();
      for (const product of products) {
        const key = normalize(pick(product));
        if (!key) continue;
        const list = map.get(key) || [];
        list.push(product);
        map.set(key, list);
      }
      return map;
    };
    const unique = (map, key) => {
      const list = map.get(key);
      return list && list.length === 1 ? list[0] : null;
    };

    const byId = index((product) => numericId(product.id));
    const byHandle = index((product) => product.handle);
    const byShopifyHandle = index((product) => product.shopifyHandle);
    const bySku = index((product) => product.sku);
    const byVariantId = index((product) => numericId(product.shopifyVariantId));
    const byProductId = index((product) => numericId(product.shopifyProductId));
    const byTitle = index((product) => product.title);

    return (token) => {
      const key = normalize(token);
      if (!key) return null;
      const id = /^(gid:\/\/shopify\/[a-z]+\/)?\d+$/.test(key) ? numericId(key) : "";

      const productIdMatches = id ? byProductId.get(id) || [] : [];
      return (
        (id && unique(byId, id)) ||
        byHandle.get(key)?.[0] ||
        unique(byShopifyHandle, key) ||
        unique(bySku, key) ||
        (id && unique(byVariantId, id)) ||
        (productIdMatches.length === 1 ? productIdMatches[0] : null) ||
        productIdMatches.find((product) => !product.shopifyVariantId) ||
        unique(byTitle, key)
      );
    };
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

  function decodeHtmlEntities(value) {
    if (typeof value !== "string" || value.indexOf("&") === -1) return value;
    const textarea = document.createElement("textarea");
    textarea.innerHTML = value;
    return textarea.value;
  }

  function decodeI18n(dict) {
    const decoded = {};
    Object.keys(dict || {}).forEach((key) => {
      decoded[key] = decodeHtmlEntities(dict[key]);
    });
    return decoded;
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

  const THEME_VARS = [
    "--hc-bg",
    "--hc-text",
    "--hc-muted",
    "--hc-accent",
    "--hc-accent-text",
    "--hc-card-bg",
    "--hc-border",
    "--hc-input-bg",
    "--hc-hero-bg",
    "--hc-search-btn",
    "--hc-jump-bg",
  ];

  function applyThemeVars(from, to) {
    if (!from || !to) return;
    const styles = getComputedStyle(from);
    for (const name of THEME_VARS) {
      to.style.setProperty(name, styles.getPropertyValue(name).trim());
    }
    to.style.color = styles.color;
    to.style.fontFamily = styles.fontFamily;
  }

  const PLACEHOLDER_ICON = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2"></rect>
      <circle cx="8.5" cy="8.5" r="1.5"></circle>
      <polyline points="21 15 16 10 5 21"></polyline>
    </svg>
  `;

  const TAB_ICONS = {
    video: "video",
    tutorial: "tutorial",
    troubleshooting: "troubleshooting",
    maintenance: "maintenance",
    faq: "faq",
    manual: "manual",
  };

  function helpIcon(name, extraClass) {
    if (window.HelpCenterIcons?.html) {
      const markup = window.HelpCenterIcons.html(name);
      if (!extraClass) return markup;
      return markup.replace(
        'class="help-center__icon"',
        `class="help-center__icon ${extraClass}"`,
      );
    }
    const cls = extraClass ? `help-center__icon ${extraClass}` : "help-center__icon";
    return `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#hc-icon-${name}" xlink:href="#hc-icon-${name}"></use></svg>`;
  }

  class HelpCenterApp {
    constructor(root) {
      this.root = root;
      this.view = "home";
      this.selectedProduct = "";
      this.featuredProduct = "";
      this.searchQuery = "";
      this.detailQuery = "";
      this.activeTab = "video";
      this.collapsedGroups = new Set();

      this.homeView = root.querySelector("[data-help-view-home]");
      this.detailView = root.querySelector("[data-help-view-detail]");
      this.breadcrumbs = root.querySelectorAll("[data-help-breadcrumb]");
      this.productPanel = root.querySelector("[data-help-product-panel]");
      this.searchPanel = root.querySelector("[data-help-search-panel]");
      this.heroSearch = root.querySelector("[data-help-search-hero]");
      this.detailSearch = root.querySelector("[data-help-search-detail]");
      this.productGrid = root.querySelector("[data-help-product-grid]");
      this.productsEmpty = root.querySelector("[data-help-products-empty]");
      this.productHero = root.querySelector("[data-help-product-hero]");
      this.productHeroCopy = root.querySelector("[data-help-product-hero-copy]");
      this.productHeroMedia = root.querySelector("[data-help-product-hero-media]");
      this.categoryNav = root.querySelector("[data-help-category-nav]");
      this.searchCategoryNav = root.querySelector("[data-help-search-category-nav]");
      this.results = root.querySelector("[data-help-results]");
      this.searchResults = root.querySelector("[data-help-search-results]");
      this.searchProducts = root.querySelector("[data-help-search-products]");
      this.searchProductFilter = root.querySelector("[data-help-search-product-filter]");
      this.searchTypeFilter = root.querySelector("[data-help-search-type-filter]");
      this.summary = root.querySelector("[data-help-summary]");
      this.detailTitle = root.querySelector("[data-help-detail-title]");
      this.searchProduct = "all";
      this.searchType = "all";
      this.homeUrl = root.dataset.homeUrl || "/";
      this.videoModal = root.querySelector("[data-help-video-modal]");
      this.videoEmbed = root.querySelector("[data-help-video-embed]");
      this.videoModalParent = this.videoModal ? this.videoModal.parentNode : null;
      this.tutorialModal = root.querySelector("[data-help-tutorial-modal]");
      this.tutorialBody = root.querySelector("[data-help-tutorial-body]");
      this.tutorialModalParent = this.tutorialModal ? this.tutorialModal.parentNode : null;

      this.showFlags = {
        faq: root.dataset.showFaq !== "false",
        video: root.dataset.showVideos !== "false",
        tutorial: root.dataset.showTutorials !== "false",
        troubleshooting: root.dataset.showTroubleshooting !== "false",
        manual: root.dataset.showManuals !== "false",
        firmware: root.dataset.showFirmware !== "false",
      };

      this.searchPlaceholder =
        root.dataset.searchPlaceholder || "Search";
      this.emptyText = root.dataset.emptyText || "No matching content found.";
      this.noProductsText =
        root.dataset.noProductsText || "No support products found.";
      this.productSupportHeading =
        root.dataset.productSupportHeading || "";

      const i18nNode = root.querySelector("[data-help-center-i18n]");
      this.i18n = i18nNode
        ? decodeI18n(JSON.parse(i18nNode.textContent || "{}"))
        : {};

      const productsNode = root.querySelector("[data-help-center-products]");
      const embeddedProducts = productsNode
        ? parseEmbeddedJson(productsNode.textContent, [])
        : [];

      this.productMap = Object.create(null);
      this.products = [];
      for (const product of Array.isArray(embeddedProducts) ? embeddedProducts : []) {
        const handle = String(product?.handle || "").trim();
        if (!handle || this.productMap[handle]) continue;
        const entry = {
          ...product,
          handle,
          title: String(product.title || "").trim() || handle,
          description: productDescription(product.description),
        };
        this.products.push(entry);
        this.productMap[handle] = entry;
      }
      this.products.sort((left, right) => left.title.localeCompare(right.title));
      this.resolveProduct = createProductResolver(this.products);

      const dataNode = root.querySelector("[data-help-center-entries]");
      this.items = dataNode ? parseEmbeddedJson(dataNode.textContent, []) : [];

      this.items.forEach((item, index) => {
        item.id = String(index);
        if (item.bodyHtml) item.bodyHtml = renderStoredText(item.bodyHtml);
        if (item.description) item.descriptionHtml = renderStoredText(item.description);
        const models = new Set();
        for (const token of parseModels(item.productModel, item.compatibleProducts)) {
          const product = this.resolveProduct(token);
          if (product) models.add(product.handle);
        }
        item.productModels = Array.from(models);
        const productText = item.productModels
          .map((handle) => {
            const product = this.productMap[handle];
            return `${product.title} ${product.sku || ""} ${handle}`;
          })
          .join(" ");
        item.categories = parseCategoryTags(item.category);
        item.category = item.categories.join(", ");
        item.searchText = normalize(
          `${item.searchText || ""} ${productText} ${item.category} ${item.typeLabel || ""} ${TYPE_SEARCH_ALIASES[item.type] || ""}`,
        );
      });

      this.items.sort(
        (left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0),
      );

      this.tabDefinitions = this.buildTabDefinitions();
      const handlesWithContent = new Set(
        this.items.flatMap((item) => item.productModels),
      );
      this.products = this.products.filter((product) =>
        handlesWithContent.has(product.handle),
      );
      this.productMap = Object.create(null);
      for (const product of this.products) {
        this.productMap[product.handle] = product;
      }
      this.resolveProduct = createProductResolver(this.products);
      this.supportProducts = this.products;
      this.featuredProduct = this.supportProducts[0]?.handle || "";
      this.readUrlState();
      this.renderProductSupport();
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
        });
      }

      if (this.showFlags.tutorial) {
        tabs.push({
          id: "tutorial",
          types: ["tutorial"],
          label: this.i18n.tabTutorials || "Operation & Features",
        });
      }

      if (this.showFlags.troubleshooting) {
        tabs.push({
          id: "troubleshooting",
          types: ["troubleshooting"],
          label: this.i18n.tabTroubleshooting || "Troubleshooting",
        });
      }

      if (this.showFlags.firmware) {
        tabs.push({
          id: "maintenance",
          types: ["firmware"],
          label: this.i18n.tabFirmware || "Maintenance",
        });
      }

      if (this.showFlags.faq) {
        tabs.push({
          id: "faq",
          types: ["faq"],
          label: this.i18n.tabFaq || "FAQs",
        });
      }

      if (this.showFlags.manual) {
        tabs.push({
          id: "manual",
          types: ["manual"],
          label: this.i18n.tabManuals || "User manual",
        });
      }

      return tabs;
    }

    productLabel(handle) {
      return this.productMap[handle]?.title || "";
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

    getSearchItems(query = this.searchQuery, tabId = this.activeTab) {
      const tab = this.tabDefinitions.find((entry) => entry.id === tabId);
      if (!tab) return [];

      return this.filterByQuery(this.items, query).filter((item) =>
        tab.types.includes(item.type),
      );
    }

    getDefaultSearchTab(query = this.searchQuery) {
      const matchedTab = this.tabDefinitions.find(
        (tab) => this.getSearchItems(query, tab.id).length > 0,
      );
      return matchedTab?.id || this.tabDefinitions[0]?.id || "video";
    }

    readUrlState() {
      const params = new URLSearchParams(window.location.search);
      const product = this.resolveProduct(params.get("product"))?.handle || "";
      const query = params.get("q");
      const tab = params.get("tab");

      if (product) {
        this.view = "product";
        this.selectedProduct = product;
        this.featuredProduct = product;
        if (tab && this.tabDefinitions.some((entry) => entry.id === tab)) {
          this.activeTab = tab;
        } else {
          this.activeTab = this.tabDefinitions[0]?.id || "video";
        }
        return;
      }

      if (query) {
        this.view = "search";
        this.searchQuery = query;
        if (this.heroSearch) this.heroSearch.value = query;
        if (this.detailSearch) this.detailSearch.value = query;
        if (tab && this.tabDefinitions.some((entry) => entry.id === tab)) {
          this.activeTab = tab;
        } else {
          this.activeTab = this.getDefaultSearchTab(query);
        }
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
      }

      if (this.view === "search" && this.searchQuery) {
        url.searchParams.set("q", this.searchQuery);
        url.searchParams.set("tab", this.activeTab);
      }

      window.history.replaceState({}, "", url);
    }

    productCardMarkup(product) {
      const imageMarkup = product.imageUrl
        ? `<img src="${escapeHtml(product.imageUrl)}" alt="" loading="lazy">`
        : `<div class="help-center__product-placeholder">${PLACEHOLDER_ICON}</div>`;
      const viewSupport = this.i18n.viewSupport || "View support";

      return `
        <button type="button" class="help-center__product-card" data-product="${escapeHtml(product.handle)}">
          <span class="help-center__product-card-media">${imageMarkup}</span>
          <span class="help-center__product-card-title">${escapeHtml(product.title)}</span>
          <span class="help-center__product-card-link">${escapeHtml(viewSupport)} ${helpIcon("arrow", "help-center__icon--stroke")}</span>
        </button>
      `;
    }

    bindProductCards(container) {
      container?.querySelectorAll("[data-product]").forEach((button) => {
        button.addEventListener("click", () => {
          this.openProduct(button.dataset.product || "");
        });
      });
    }

    renderProductSupport() {
      const products = this.supportProducts;

      if (products.length === 0) {
        if (this.productGrid) this.productGrid.innerHTML = "";
        if (this.productsEmpty) {
          this.productsEmpty.hidden = false;
          const emptyLabel = this.productsEmpty.querySelector("span");
          if (emptyLabel) emptyLabel.textContent = this.noProductsText;
          else this.productsEmpty.textContent = this.noProductsText;
        }
        return;
      }

      if (this.productsEmpty) this.productsEmpty.hidden = true;
      if (!this.productGrid) return;

      this.productGrid.innerHTML = products
        .map((product) => this.productCardMarkup(product))
        .join("");
      this.bindProductCards(this.productGrid);
    }

    openProduct(handle) {
      if (!handle || !this.productMap[handle]) return;

      this.view = "product";
      this.selectedProduct = handle;
      this.featuredProduct = handle;
      this.searchQuery = "";
      this.detailQuery = "";
      this.collapsedGroups = new Set();
      this.activeTab = this.tabDefinitions[0]?.id || "video";

      if (this.detailSearch) this.detailSearch.value = "";

      this.updateUrl();
      this.applyView();
      this.render();
      this.detailView?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    openSearch(query) {
      const trimmed = String(query || "").trim();
      if (!trimmed) return;

      this.view = "search";
      this.searchQuery = trimmed;
      this.selectedProduct = "";
      this.detailQuery = trimmed;
      this.collapsedGroups = new Set();
      this.searchProduct = "all";
      this.searchType = "all";
      this.activeTab = this.getDefaultSearchTab(trimmed);

      if (this.heroSearch) this.heroSearch.value = trimmed;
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
      this.closeVideoModal();
      this.closeTutorialModal();

      if (this.heroSearch) this.heroSearch.value = "";
      if (this.detailSearch) this.detailSearch.value = "";

      this.updateUrl();
      this.applyView();
      this.renderProductSupport();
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

        if (this.view === "search" && this.detailTitle) {
          this.detailTitle.textContent = interpolate(
            this.i18n.searchResultsFor || 'Search results for "{{ query }}"',
            { query: this.searchQuery },
          );
        }
      }

      this.renderBreadcrumb();
    }

    renderBreadcrumb() {
      if (!this.breadcrumbs?.length) return;

      const homeLabel = this.i18n.breadcrumbHome || "Home";
      const helpCenterLabel = this.i18n.breadcrumbHelpCenter || "Help Center";
      const crumbs = [];

      if (this.view === "home") {
        crumbs.push({ label: homeLabel, href: this.homeUrl });
        crumbs.push({ label: helpCenterLabel, current: true });
      } else if (this.view === "product") {
        const product = this.productMap[this.selectedProduct];
        crumbs.push({ label: helpCenterLabel, action: "home" });
        crumbs.push({
          label: product?.title || this.selectedProduct,
          current: true,
        });
      } else {
        crumbs.push({ label: helpCenterLabel, action: "home" });
        crumbs.push({
          label: this.i18n.breadcrumbSearchResults || "Search results",
          current: true,
        });
      }

      const markup = `
        <ol class="help-center__breadcrumb-list">
          ${crumbs
            .map((crumb, index) => {
              const separator =
                index === 0
                  ? ""
                  : `<span class="help-center__breadcrumb-sep" aria-hidden="true"></span>`;
              let content = "";
              if (crumb.current) {
                content = `<span class="help-center__breadcrumb-current" aria-current="page">${escapeHtml(crumb.label)}</span>`;
              } else if (crumb.href) {
                content = `<a class="help-center__breadcrumb-home" href="${escapeHtml(crumb.href)}">${escapeHtml(crumb.label)}</a>`;
              } else {
                content = `<button type="button" class="help-center__breadcrumb-link" data-help-crumb="${escapeHtml(crumb.action)}">${escapeHtml(crumb.label)}</button>`;
              }
              return `<li class="help-center__breadcrumb-item">${separator}${content}</li>`;
            })
            .join("")}
        </ol>
      `;

      this.breadcrumbs.forEach((node) => {
        node.innerHTML = markup;
      });
    }

    goToProductSupport() {
      this.goHome();
      this.root
        .querySelector("#help-center-products")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    renderEmptyState(message) {
      return `
        <div class="help-center__empty-state" role="status">
          ${helpIcon("search", "help-center__icon--empty")}
          <p class="help-center__empty-state-text">${escapeHtml(message)}</p>
        </div>
      `;
    }

    productSectionDefinitions() {
      const sections = [];
      const videoTab = this.tabDefinitions.find((tab) => tab.id === "video");
      const manualTab = this.tabDefinitions.find((tab) => tab.id === "manual");

      if (videoTab || manualTab) {
        sections.push({
          id: videoTab?.id || "video",
          types: [
            ...(videoTab ? videoTab.types : []),
            ...(manualTab ? manualTab.types : []),
          ],
          label: videoTab?.label || manualTab?.label || "Getting Started",
        });
      }

      this.tabDefinitions.forEach((tab) => {
        if (tab.id === "video" || tab.id === "manual") return;
        sections.push(tab);
      });

      return sections;
    }

    getProductSectionItems(handle, section) {
      return this.items.filter(
        (item) =>
          section.types.includes(item.type) &&
          item.productModels.some(
            (model) => normalize(model) === normalize(handle),
          ),
      );
    }

    renderProductHero() {
      if (!this.productHeroCopy || !this.productHeroMedia) return;
      const product = this.productMap[this.selectedProduct];
      if (!product) {
        this.productHeroCopy.innerHTML = "";
        this.productHeroMedia.innerHTML = "";
        return;
      }

      this.productHeroCopy.innerHTML = `
        <h1 class="help-center__product-hero-title">${escapeHtml(product.title)}</h1>
        ${product.description ? `<p class="help-center__product-hero-desc">${escapeHtml(product.description)}</p>` : ""}
      `;

      this.productHeroMedia.innerHTML = product.imageUrl
        ? `<img class="help-center__product-hero-image" src="${escapeHtml(product.imageUrl)}" alt="">`
        : `<div class="help-center__product-placeholder">${PLACEHOLDER_ICON}</div>`;
    }

    renderCategoryNav() {
      if (!this.categoryNav) return;

      const tabs = this.productSectionDefinitions().filter(
        (tab) => this.getProductSectionItems(this.selectedProduct, tab).length > 0,
      );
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
            class="help-center__tab${tab.id === this.activeTab ? " is-active" : ""}"
            data-category-tab="${escapeHtml(tab.id)}"
          ><span>${escapeHtml(tab.label)}</span></button>
        `,
        )
        .join("");

      this.bindCategoryTabs(this.categoryNav);
    }

    renderSearchCategoryNav() {
      if (!this.searchCategoryNav) return;

      const tabs = this.tabDefinitions;
      if (tabs.length === 0) {
        this.searchCategoryNav.innerHTML = "";
        return;
      }

      if (!tabs.some((tab) => tab.id === this.activeTab)) {
        this.activeTab = this.getDefaultSearchTab();
      }

      this.searchCategoryNav.innerHTML = tabs
        .map((tab) => {
          const count = this.getSearchItems(this.searchQuery, tab.id).length;
          return `
          <button
            type="button"
            class="help-center__tab${tab.id === this.activeTab ? " is-active" : ""}"
            data-category-tab="${escapeHtml(tab.id)}"
            aria-label="${escapeHtml(`${tab.label} (${count})`)}"
          >${helpIcon(TAB_ICONS[tab.id] || "faq")}<span>${escapeHtml(tab.label)}</span><span class="help-center__tab-count">${count}</span></button>
        `;
        })
        .join("");

      this.bindCategoryTabs(this.searchCategoryNav);
    }

    bindCategoryTabs(nav) {
      nav?.querySelectorAll("[data-category-tab]").forEach((button) => {
        button.addEventListener("click", () => {
          this.activeTab = button.dataset.categoryTab || "video";
          this.updateUrl();
          if (this.view === "product") {
            this.categoryNav?.querySelectorAll("[data-category-tab]").forEach((tabButton) => {
              tabButton.classList.toggle(
                "is-active",
                tabButton.dataset.categoryTab === this.activeTab,
              );
            });
            this.root
              .querySelector(`#help-topic-${this.activeTab}`)
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
            return;
          }
          this.collapsedGroups = new Set();
          this.render();
        });
      });
    }

    filterByQuery(items, query) {
      const normalized = normalize(query);
      if (!normalized) return items;
      return items.filter((item) => item.searchText.includes(normalized));
    }

    groupItems(items) {
      const groups = [];
      const map = new Map();
      const fallback = this.i18n.uncategorized || "General";

      for (const item of items) {
        const key = item.categories?.[0] || fallback;
        if (!map.has(key)) {
          const group = { title: key, items: [] };
          map.set(key, group);
          groups.push(group);
        }
        map.get(key).items.push(item);
      }

      return groups;
    }

    renderProductContent() {
      if (!this.results) return;

      this.renderProductHero();
      this.renderCategoryNav();

      const sections = this.productSectionDefinitions()
        .map((section) => ({
          section,
          items: this.filterByQuery(
            this.getProductSectionItems(this.selectedProduct, section),
            this.detailQuery,
          ),
        }))
        .filter((entry) => entry.items.length > 0);

      if (sections.length === 0) {
        this.results.innerHTML = this.renderEmptyState(
          this.detailQuery
            ? this.emptyText
            : this.i18n.noContentYet || "No content yet.",
        );
        return;
      }

      this.results.innerHTML = sections
        .map(
          ({ section, items }) => `
            <section class="help-center__topic" id="help-topic-${escapeHtml(section.id)}">
              <h2 class="help-center__topic-title">${escapeHtml(section.label)}</h2>
              ${this.renderTopicGroups(items)}
            </section>
          `,
        )
        .join("");
      this.bindItemRows(this.results);
    }

    renderTopicGroups(items) {
      return this.groupItems(items)
        .map((group) => {
          const countLabel =
            group.items.length === 1
              ? interpolate(this.i18n.itemCount || "{{ count }} item", {
                  count: group.items.length,
                })
              : interpolate(this.i18n.itemsCount || "{{ count }} items", {
                  count: group.items.length,
                });
          return `
            <section class="help-center__group">
              <h3 class="help-center__group-title">
                <span>${escapeHtml(group.title)}</span>
                <span class="help-center__group-count">${escapeHtml(countLabel)}</span>
              </h3>
              <div class="help-center__item-grid">
                ${group.items.map((item) => this.renderItemRow(item)).join("")}
              </div>
            </section>
          `;
        })
        .join("");
    }

    renderGroupedResults(container, items) {
      if (!container) return;
      container.innerHTML = this.renderTopicGroups(items);
      this.bindItemRows(container);
    }

    itemTypeIcon(type) {
      if (type === "video") return "video";
      if (type === "manual") return "manual";
      if (type === "faq") return "faq";
      if (type === "firmware") return "maintenance";
      if (type === "troubleshooting") return "troubleshooting";
      return "tutorial";
    }

    renderVideoCard(item) {
      const poster = getVideoThumbnail(item);
      const media = videoThumbMedia(item.videoUrl, item.title, poster);
      return `
        <button
          type="button"
          class="help-center__video-tile"
          data-video-url="${escapeHtml(item.videoUrl || "")}"
          data-video-title="${escapeHtml(item.title || "")}"
        >
          <span class="help-center__video-thumb">${media}<span class="help-center__video-play">${PLAY_ICON}</span></span>
          <span class="help-center__video-tile-title">${escapeHtml(item.title)}</span>
        </button>
      `;
    }

    renderFaqItem(item) {
      return `
        <div class="help-center__faq" data-faq="${escapeHtml(item.id)}">
          <button type="button" class="help-center__faq-toggle" data-faq-toggle aria-expanded="false">
            <span class="help-center__faq-question">${escapeHtml(item.title)}</span>
            <span class="help-center__faq-icon" aria-hidden="true"></span>
          </button>
          <div class="help-center__faq-panel" aria-hidden="true" inert>
            <div class="help-center__faq-panel-inner help-center__rich-text">
              ${item.bodyHtml || ""}
            </div>
          </div>
        </div>
      `;
    }

    renderItemRow(item) {
      return `
        <button type="button" class="help-center__item-row" data-item-id="${escapeHtml(item.id)}">
          ${helpIcon(this.itemTypeIcon(item.type), "help-center__icon--type help-center__icon--stroke")}
          <span class="help-center__item-title">${escapeHtml(item.title)}</span>
          <span class="help-center__item-arrow" aria-hidden="true">${helpIcon("arrow", "help-center__icon--stroke")}</span>
        </button>
      `;
    }

    bindAccordion(container = this.results) {
      container?.querySelectorAll("[data-accordion]").forEach((section) => {
        const groupId = section.getAttribute("data-accordion") || "";
        section.querySelectorAll("[data-accordion-toggle]").forEach((button) => {
          button.addEventListener("click", () => {
            const collapsed = !this.collapsedGroups.has(groupId);
            if (collapsed) {
              this.collapsedGroups.add(groupId);
            } else {
              this.collapsedGroups.delete(groupId);
            }
            section.classList.toggle("is-collapsed", collapsed);
            section.querySelector(".help-center__accordion-body")?.toggleAttribute("inert", collapsed);
            section.querySelectorAll("[data-accordion-toggle]").forEach((toggle) => {
              if (toggle.classList.contains("help-center__accordion-toggle")) {
                toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
              }
            });
            const collapseLabel = collapsed
              ? this.i18n.expand || "Expand"
              : this.i18n.collapse || "Collapse";
            section.querySelectorAll(".help-center__collapse-btn").forEach((toggle) => {
              toggle.textContent = collapseLabel;
            });
          });
        });
      });
    }

    bindFaqItems(container = this.results) {
      container?.querySelectorAll("[data-faq-toggle]").forEach((button) => {
        button.addEventListener("click", () => {
          const item = button.closest("[data-faq]");
          if (!item) return;
          const open = !item.classList.contains("is-open");
          item.classList.toggle("is-open", open);
          button.setAttribute("aria-expanded", open ? "true" : "false");
          const panel = item.querySelector(".help-center__faq-panel");
          if (panel) {
            panel.setAttribute("aria-hidden", open ? "false" : "true");
            panel.toggleAttribute("inert", !open);
          }
        });
      });
    }

    bindItemRows(container = this.results) {
      container?.querySelectorAll("[data-item-id]").forEach((button) => {
        button.addEventListener("click", () => {
          this.openItem(button.dataset.itemId || "");
        });
      });
    }

    openItem(itemId) {
      const item = this.items.find((entry) => entry.id === itemId);
      if (!item) return;

      if (item.type === "video" && item.videoUrl) {
        this.openVideoModal(item.videoUrl, item.title);
        return;
      }

      if (item.type === "manual" && item.fileUrl) {
        window.open(item.fileUrl, "_blank", "noopener");
        return;
      }

      if (item.type === "firmware") {
        this.openContentModal(item);
        return;
      }

      this.openContentModal(item);
    }

    searchTypeOptions() {
      return [
        { id: "all", label: this.i18n.searchAllContent || "All content", types: null },
        { id: "article", label: this.i18n.searchArticles || "Articles", types: ["tutorial", "troubleshooting"] },
        { id: "video", label: this.i18n.searchVideos || "Videos", types: ["video"] },
        { id: "manual", label: this.i18n.searchManuals || "Manuals", types: ["manual", "firmware"] },
        { id: "faq", label: this.i18n.tabFaq || "FAQs", types: ["faq"] },
      ].filter((option) => {
        if (!option.types) return true;
        return option.types.some((type) => {
          if (type === "tutorial") return this.showFlags.tutorial;
          if (type === "troubleshooting") return this.showFlags.troubleshooting;
          if (type === "video") return this.showFlags.video;
          if (type === "manual") return this.showFlags.manual;
          if (type === "firmware") return this.showFlags.firmware;
          if (type === "faq") return this.showFlags.faq;
          return true;
        });
      });
    }

    itemMatchesSearchFilters(item) {
      if (this.searchProduct !== "all") {
        const matchesProduct = item.productModels.some(
          (model) => normalize(model) === normalize(this.searchProduct),
        );
        if (!matchesProduct) return false;
      }

      const typeOption = this.searchTypeOptions().find((option) => option.id === this.searchType);
      if (typeOption?.types && !typeOption.types.includes(item.type)) return false;
      return true;
    }

    searchActionLabel(item) {
      if (item.type === "video") return this.i18n.watchVideo || "Watch video";
      if (item.type === "faq") return this.i18n.viewAnswer || "View answer";
      if (item.type === "manual") return this.i18n.downloadManual || "Download manual";
      return this.i18n.readArticle || "Read article";
    }

    searchSnippet(item) {
      const source = item.description || item.bodyHtml || "";
      const text = String(source)
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!text || item.type === "video") return "";
      return text.length > 160 ? `${text.slice(0, 157)}…` : text;
    }

    highlightQuery(text, query) {
      const safe = escapeHtml(text);
      const needle = String(query || "").trim();
      if (!needle) return safe;
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return safe.replace(new RegExp(escaped, "ig"), (match) => `<mark>${match}</mark>`);
    }

    renderSearchFilters(items) {
      const productCounts = this.supportProducts.map((product) => ({
        id: product.handle,
        label: product.title,
        count: items.filter((item) =>
          item.productModels.some((model) => normalize(model) === normalize(product.handle)),
        ).length,
      }));

      if (this.searchProductFilter) {
        this.searchProductFilter.innerHTML = `
          <legend>${escapeHtml(this.i18n.searchProducts || "Product")}</legend>
          <select class="help-center__search-select" data-help-search-product-select aria-label="${escapeHtml(this.i18n.searchProducts || "Product")}">
            <option value="all"${this.searchProduct === "all" ? " selected" : ""}>${escapeHtml(this.i18n.searchAllProducts || "All products")} (${items.length})</option>
            ${productCounts
              .map(
                (product) =>
                  `<option value="${escapeHtml(product.id)}"${this.searchProduct === product.id ? " selected" : ""}>${escapeHtml(product.label)} (${product.count})</option>`,
              )
              .join("")}
          </select>
          <div class="help-center__search-options">
            <label>
              <input type="radio" name="help-search-product" value="all"${this.searchProduct === "all" ? " checked" : ""}>
              <span>${escapeHtml(this.i18n.searchAllProducts || "All products")}</span>
              <small>${items.length}</small>
            </label>
            ${productCounts
              .map(
                (product) => `
                  <label>
                    <input type="radio" name="help-search-product" value="${escapeHtml(product.id)}"${this.searchProduct === product.id ? " checked" : ""}>
                    <span>${escapeHtml(product.label)}</span>
                    <small>${product.count}</small>
                  </label>
                `,
              )
              .join("")}
          </div>
        `;
        this.searchProductFilter.querySelectorAll("input").forEach((input) => {
          input.addEventListener("change", () => {
            this.searchProduct = input.value || "all";
            this.renderSearchContent();
          });
        });
        this.searchProductFilter.querySelector("select")?.addEventListener("change", (event) => {
          this.searchProduct = event.target.value || "all";
          this.renderSearchContent();
        });
      }

      if (this.searchTypeFilter) {
        this.searchTypeFilter.innerHTML = `
          <legend>${escapeHtml(this.i18n.searchContentType || "Content type")}</legend>
          <select class="help-center__search-select" data-help-search-type-select aria-label="${escapeHtml(this.i18n.searchContentType || "Content type")}">
            ${this.searchTypeOptions()
              .map((option) => {
                const count = option.types
                  ? items.filter((item) => option.types.includes(item.type)).length
                  : items.length;
                return `<option value="${escapeHtml(option.id)}"${this.searchType === option.id ? " selected" : ""}>${escapeHtml(option.label)} (${count})</option>`;
              })
              .join("")}
          </select>
          <div class="help-center__search-options">
            ${this.searchTypeOptions()
              .map((option) => {
                const count = option.types
                  ? items.filter((item) => option.types.includes(item.type)).length
                  : items.length;
                return `
                  <label>
                    <input type="radio" name="help-search-type" value="${escapeHtml(option.id)}"${this.searchType === option.id ? " checked" : ""}>
                    <span>${escapeHtml(option.label)}</span>
                    <small>${count}</small>
                  </label>
                `;
              })
              .join("")}
          </div>
        `;
        this.searchTypeFilter.querySelectorAll("input").forEach((input) => {
          input.addEventListener("change", () => {
            this.searchType = input.value || "all";
            this.renderSearchContent();
          });
        });
        this.searchTypeFilter.querySelector("select")?.addEventListener("change", (event) => {
          this.searchType = event.target.value || "all";
          this.renderSearchContent();
        });
      }
    }

    renderSearchResult(item) {
      const productHandle = item.productModels[0] || "";
      const productLabel = productHandle ? this.productLabel(productHandle) : "";
      const tab = this.tabDefinitions.find((entry) => entry.types.includes(item.type));
      const path = [productLabel, tab?.label, item.categories?.[0]].filter(Boolean).join(" › ");
      const snippet = this.searchSnippet(item);

      return `
        <button type="button" class="help-center__search-item" data-item-id="${escapeHtml(item.id)}">
          <span class="help-center__search-icon" aria-hidden="true">${helpIcon(this.itemTypeIcon(item.type), "help-center__icon--stroke")}</span>
          <span class="help-center__search-copy">
            <span class="help-center__search-path">${escapeHtml(path)}</span>
            <span class="help-center__search-title">${this.highlightQuery(item.title, this.searchQuery)}</span>
            ${snippet ? `<span class="help-center__search-snippet">${this.highlightQuery(snippet, this.searchQuery)}</span>` : ""}
          </span>
          <span class="help-center__search-open">
            <span>${escapeHtml(this.searchActionLabel(item))}</span>
            ${helpIcon("arrow", "help-center__icon--stroke")}
          </span>
        </button>
      `;
    }

    renderSearchContent() {
      if (!this.searchResults) return;

      const queried = this.filterByQuery(this.items, this.searchQuery);
      this.renderSearchFilters(queried);
      const filtered = queried.filter((item) => this.itemMatchesSearchFilters(item));

      if (this.detailTitle) {
        const countTemplate =
          filtered.length === 1
            ? this.i18n.searchResultCount || '{{ count }} result for “{{ query }}”'
            : this.i18n.searchResultsCount || '{{ count }} results for “{{ query }}”';
        this.detailTitle.textContent = interpolate(countTemplate, {
          count: filtered.length,
          query: this.searchQuery,
        });
      }

      if (filtered.length === 0) {
        this.searchResults.innerHTML = this.renderEmptyState(this.emptyText);
        return;
      }

      this.searchResults.innerHTML = filtered
        .map((item) => this.renderSearchResult(item))
        .join("");
      this.bindItemRows(this.searchResults);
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

      applyThemeVars(this.root, this.videoModal);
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

      if (this.videoModalParent && !this.videoModalParent.contains(this.videoModal)) {
        this.videoModalParent.appendChild(this.videoModal);
      }
    }

    openContentModal(item) {
      if (!this.tutorialModal || !this.tutorialBody || !item) return;

      const embedded = embeddedVideoSource(item.bodyHtml);
      const downloadLabel =
        item.type === "firmware"
          ? this.i18n.downloadFirmware || "Download SOP"
          : this.i18n.downloadManual || "Download manual";

      this.tutorialBody.innerHTML = `
        <h1 class="help-center__tutorial-title">${escapeHtml(item.title)}</h1>
        ${item.category ? `<p class="help-center__article-meta">${escapeHtml(item.category)}</p>` : ""}
        ${
          item.videoUrl
            ? videoCoverMarkup(item.videoUrl, item.title, { poster: getVideoThumbnail(item) })
            : embedded
              ? videoCoverMarkup(embedded.url, item.title, { poster: embedded.poster })
              : ""
        }
        ${item.bodyHtml ? `<div class="help-center__rich-content help-center__rich-text">${withVideoCovers(stripEmbeddedVideos(item.bodyHtml))}</div>` : ""}
        ${item.descriptionHtml ? `<div class="help-center__rich-text">${item.descriptionHtml}</div>` : ""}
        ${item.version ? `<p class="help-center__download-meta">v${escapeHtml(item.version)}</p>` : ""}
        ${
          item.fileUrl
            ? `<a class="help-center__download-btn" href="${escapeHtml(item.fileUrl)}" target="_blank" rel="noopener">${helpIcon("download")}<span>${escapeHtml(downloadLabel)}</span></a>`
            : ""
        }
      `;
      this.bindVideoCards(this.tutorialBody);

      applyThemeVars(this.root, this.tutorialModal);
      document.body.appendChild(this.tutorialModal);
      this.tutorialModal.hidden = false;
      document.body.style.overflow = "hidden";

      const url = new URL(window.location.href);
      url.searchParams.set("item", item.id);
      window.history.pushState({ isModalOpen: true }, "", url.toString());
    }

    closeTutorialModal() {
      if (!this.tutorialModal || !this.tutorialBody) return;

      this.tutorialModal.hidden = true;
      this.tutorialBody.innerHTML = "";
      document.body.style.overflow = "";

      if (this.tutorialModalParent && !this.tutorialModalParent.contains(this.tutorialModal)) {
        this.tutorialModalParent.appendChild(this.tutorialModal);
      }

      const url = new URL(window.location.href);
      if (url.searchParams.has("item") || url.searchParams.has("tutorial")) {
        url.searchParams.delete("item");
        url.searchParams.delete("tutorial");
        window.history.pushState({}, "", url.toString());
      }
    }

    openContactAction(action) {
      const command = String(action || "")
        .replace(/^javascript:/i, "")
        .trim();
      if (!/^zE\(\s*['"]messenger['"]\s*,\s*['"]open['"]\s*\)\s*;?$/.test(command)) {
        return;
      }
      this.openZendeskMessenger();
    }

    openZendeskMessenger() {
      if (typeof window.zE === "function") {
        window.zE("messenger", "open");
        return;
      }

      let attempts = 0;
      const timer = window.setInterval(() => {
        attempts += 1;
        if (typeof window.zE === "function") {
          window.clearInterval(timer);
          window.zE("messenger", "open");
          return;
        }
        if (attempts >= 20) {
          window.clearInterval(timer);
        }
      }, 250);
    }

    bindEvents() {
      const heroForm = this.root.querySelector("[data-help-search-form]");
      const detailForm = this.root.querySelector("[data-help-search-detail-form]");

      this.root.querySelectorAll("[data-help-back]").forEach((button) => {
        button.addEventListener("click", () => this.goHome());
      });

      this.root.addEventListener("click", (event) => {
        const button = event.target.closest("[data-help-crumb]");
        if (!button || !this.root.contains(button)) return;

        const action = button.dataset.helpCrumb;
        if (action === "home") {
          this.goHome();
          return;
        }
        if (action === "products") {
          this.goToProductSupport();
          return;
        }
        if (action === "product" && this.selectedProduct) {
          this.openProduct(this.selectedProduct);
          return;
        }
        if (action === "search" && this.searchQuery) {
          this.openSearch(this.searchQuery);
        }
      });

      this.root.querySelectorAll("[data-help-jump]").forEach((button) => {
        button.addEventListener("click", () => {
          const target = this.root.querySelector(`#${button.dataset.helpJump}`);
          target?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      });

      this.root.querySelectorAll("[data-help-contact-action]").forEach((button) => {
        button.addEventListener("click", () => {
          this.openContactAction(button.getAttribute("data-help-contact-action") || "");
        });
      });

      this.root.querySelectorAll("[data-help-popular-item]").forEach((button) => {
        button.addEventListener("click", () => {
          this.openSearch(button.getAttribute("data-help-popular-item") || "");
        });
      });

      if (this.heroSearch) {
        this.heroSearch.placeholder = this.searchPlaceholder;
      }

      heroForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        this.openSearch(this.heroSearch?.value || "");
      });

      if (this.detailSearch) {
        this.detailSearch.placeholder = this.searchPlaceholder;
        this.detailSearch.addEventListener("input", () => {
          this.detailQuery = this.detailSearch.value;
          if (this.view === "product") this.render();
        });
      }

      detailForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        this.detailQuery = this.detailSearch?.value || "";
        if (this.view === "search") {
          this.openSearch(this.detailQuery);
          return;
        }
        if (this.view === "product" && !this.detailQuery.trim()) {
          this.render();
          return;
        }
        if (this.view === "home") {
          this.openSearch(this.detailQuery);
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
      this.renderBreadcrumb();
      if (this.view === "home") return;

      if (this.view === "product") {
        this.renderProductContent();
        return;
      }

      this.renderSearchContent();
    }
  }

  function remoteContentUrl(root) {
    const source = root.dataset.helpCenterSource;
    if (!source) return "";
    if (/^https?:\/\//i.test(source)) return source;

    const home = String(root.dataset.homeUrl || "/").replace(/\/+$/, "");
    const path = source.startsWith("/") ? source : `/${source}`;
    return `${home}${path}`;
  }

  async function hydrateRemoteContent(root) {
    const source = remoteContentUrl(root);
    if (!source) return;

    const response = await fetch(source, { credentials: "same-origin" });
    if (!response.ok) {
      throw new Error("help_center_source_failed");
    }

    const payload = await response.json();
    const productsNode = root.querySelector("[data-help-center-products]");
    const entriesNode = root.querySelector("[data-help-center-entries]");
    if (productsNode) {
      productsNode.textContent = JSON.stringify(payload.products || []);
    }
    if (entriesNode) {
      entriesNode.textContent = JSON.stringify(payload.entries || []);
    }
  }

  document.querySelectorAll("[data-help-center-root]").forEach((root) => {
    hydrateRemoteContent(root)
      .catch(() => undefined)
      .then(() => {
        new HelpCenterApp(root);
      });
  });
})();
