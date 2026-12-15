import test from 'node:test';
import assert from 'node:assert/strict';
import postcss from 'postcss';
import { securityAppFonts } from '../scripts/lib/security-app-css.mjs';

test('removing Google Fonts preserves the stylesheet when font URLs contain semicolons', async () => {
  const input = '@import url("https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap");.security-shell{display:grid;color:#183750}';
  const result = await postcss([securityAppFonts()]).process(input, { from: undefined });
  assert.equal(result.css, '.security-shell{display:grid;color:#183750}');
  assert.equal(postcss.parse(result.css).nodes[0].selector, '.security-shell');
});

test('local styles and unrelated imports remain intact', async () => {
  const input = '@import "local.css";.security-sidebar{background:#101b2b}';
  const result = await postcss([securityAppFonts()]).process(input, { from: undefined });
  assert.equal(result.css, input);
});
