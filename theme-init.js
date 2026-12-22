// ── Theme Initialization ──
// This script runs before page render to prevent theme flash
(function() {
  const savedTheme = localStorage.getItem('medipulse-theme');
  if (savedTheme === 'light') {
    document.documentElement.classList.add('light-theme');
  }
})();

// ── Update theme icon if on page ──
function initThemeIcon() {
  const isLight = document.documentElement.classList.contains('light-theme');
  const themeIcon = document.getElementById('themeIcon');
  if (themeIcon) {
    themeIcon.textContent = isLight ? '☀️' : '🌙';
  }
}

// Call when DOM is ready or use in init
window.addEventListener('DOMContentLoaded', initThemeIcon);
