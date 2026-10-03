// ESLint flat config. Enforced fail-on-new by scripts/ci-eslint-new.mjs: only errors that a change
// adds to the files it touches fail CI, so the existing backlog doesn't block work. Rules are
// deliberately non-type-checked to keep CI fast; type-aware rules can be added later.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "build/**",
      "coverage/**",
      "uploads/**",
      "mlplatform/**",
      "inference-service/**",
      "voice-service/**",
      "voice-api/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // A leading underscore marks a deliberately unused binding (e.g. `_req` in a handler).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["client/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
);
