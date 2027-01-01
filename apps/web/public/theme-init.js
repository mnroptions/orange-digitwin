// Applies the saved colour mode before the first paint, so dark mode never flashes.
// Loaded as a classic script from index.html; CSP allows same-origin scripts.
(function () {
  try {
    var mode = localStorage.getItem('twin:colormode') || 'system'
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    if (dark) document.documentElement.classList.add('dark')
  } catch (e) {
    // Storage unavailable: stay on the light palette.
  }
})()