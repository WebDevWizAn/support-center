(() => {
  function icon(name) {
    return `<svg class="help-center__icon help-center__icon--stroke" aria-hidden="true" focusable="false"><use href="#hc-icon-${name}" xlink:href="#hc-icon-${name}"></use></svg>`;
  }

  window.HelpCenterIcons = {
    html: icon,
  };

  window.HelpCenterCategoryIcons = {
    video: icon("video"),
    faq: icon("faq"),
    tutorial: icon("tutorial"),
    troubleshooting: icon("troubleshooting"),
    download: icon("download"),
    maintenance: icon("maintenance"),
    manual: icon("manual"),
  };
})();
