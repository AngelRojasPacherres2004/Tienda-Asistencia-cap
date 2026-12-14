import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import react from "eslint-plugin-react";

export default [
  {
    ignores: [
      "**/dist/**",
      "apps/security-admin/app/src/main/assets/web/**",
      "apps/security-admin/**/build/**",
      "supabase/functions/security-admin/runtime.js",
      "**/node_modules/**",
      "**/.angular/**",
      ".etl_work/**",
      ".venv/**",
      "venv/**",
      "dashboard-web/**",
      "Tienda-Asistencia-cap/**",
      "capa1/**",
      "capa2/**",
      "input/**",
      "**/__pycache__/**",
    ],
  },
  {
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: "detect" } },
    plugins: { react, "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
];
