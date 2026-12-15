export function securityAppFonts() {
  return { postcssPlugin: 'security-app-local-fonts', AtRule: { import(rule) {
    if (rule.params.includes('fonts.googleapis.com')) rule.remove();
  } } };
}
