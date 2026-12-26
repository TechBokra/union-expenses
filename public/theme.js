// Runs before the first paint, so a dark page never flashes white. The rest is in src/services/theme.ts.
(function () {
  var choice = null;
  try {
    choice = localStorage.getItem('union-theme');
  } catch {
    // storage is blocked: follow the phone
  }
  if (choice === 'dark' || (choice !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.dataset.theme = 'dark';
    document.querySelector('meta[name=theme-color]').content = '#0a3436';
  }
})();
