/* DARSTELLUNGSMODUS */

var DARK_KEY = 'ddd-theme-mode';
var themeMode = 'system';
var systemThemeQuery = window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function applyThemeMode() {
  var dark = themeMode === 'dark' ||
    (themeMode === 'system' && systemThemeQuery && systemThemeQuery.matches);
  document.body.classList.toggle('dark', !!dark);

  var button = document.getElementById('themeMode');
  if (button) {
    var icons = {system: '🌓', light: '☀️', dark: '🌙'};
    var labels = {system: 'Systemeinstellung', light: 'Hell', dark: 'Dunkel'};
    button.textContent = icons[themeMode];
    button.setAttribute('aria-label', 'Darstellung: ' + labels[themeMode]);
    button.title = 'Darstellung: ' + labels[themeMode];
  }
}

function setThemeMode(mode) {
  if (['system', 'light', 'dark'].indexOf(mode) === -1) mode = 'system';
  themeMode = mode;
  applyThemeMode();
  try { updateTrackerStorage({[DARK_KEY]: themeMode}); } catch(e) {}
}

function cycleThemeMode() {
  var modes = ['system', 'light', 'dark'];
  setThemeMode(modes[(modes.indexOf(themeMode) + 1) % modes.length]);
}

themeMode = normalizeTrackerTheme(readTrackerStorage()[DARK_KEY]) || 'system';

applyThemeMode();

if (systemThemeQuery) {
  var handleSystemThemeChange = function() {
    if (themeMode === 'system') applyThemeMode();
  };
  if (systemThemeQuery.addEventListener) {
    systemThemeQuery.addEventListener('change', handleSystemThemeChange);
  } else if (systemThemeQuery.addListener) {
    systemThemeQuery.addListener(handleSystemThemeChange);
  }
}
