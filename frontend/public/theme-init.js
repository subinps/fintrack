(function () {
  try {
    var stored = localStorage.getItem('theme');
    var dark =
      stored === 'dark' ||
      ((stored === 'system' || !stored) && window.matchMedia('(prefers-color-scheme: dark)').matches);
    // interactive-widget is Chromium-only; Safari logs a console error for
    // the unknown viewport key, so only add it where it is understood.
    if (/Chrome|Chromium|Edg\//.test(navigator.userAgent)) {
      var viewport = document.querySelector('meta[name="viewport"]');
      if (viewport && viewport.content.indexOf('interactive-widget') === -1) {
        viewport.content += ', interactive-widget=resizes-content';
      }
    }
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#06070A' : '#ECEFF4');
  } catch (e) {
    // ignore storage/media errors
  }
})();
