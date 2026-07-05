// ESLint flat config. Kept light on purpose: typescript-eslint recommended
// (non-type-checked, so it stays fast), the react-hooks correctness rules,
// plus one structural rule — the domain-purity boundary from CLAUDE.md.
// No style/formatting rules.
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  {
    ignores: [
      "node_modules/",
      "ios/",
      "android/",
      ".expo/",
      "scripts/",
      "assets/",
      "babel.config.js",
      "jest.config.js",
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat["recommended-latest"],
  {
    rules: {
      // Deliberately-empty catches guard fire-and-forget platform calls
      // (audio/haptics) that must never crash the game.
      "no-empty": ["error", { allowEmptyCatch: true }],
      // React Native resolves static assets via require().
      "@typescript-eslint/no-require-imports": "off",
      // A leading underscore marks intentionally-unused args/vars.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // React-Compiler rule that flags Reanimated's `sharedValue.value = x`
      // as mutating React state. Shared values are mutable by design; the
      // rule can't model them.
      "react-hooks/immutability": "off",
    },
  },
  {
    // The golden rule: the pure simulation imports nothing from React, Skia,
    // Expo, or any platform layer. Applies to today's domain files and to
    // src/game/domain/** once logic.ts is split.
    files: [
      "src/game/logic.ts",
      "src/game/types.ts",
      "src/game/constants.ts",
      "src/game/domain/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "react",
                "react-*",
                "react-native",
                "react-native-*",
                "expo",
                "expo-*",
                "@shopify/*",
              ],
              message:
                "domain code is platform-free (CLAUDE.md golden rule): no React, Skia, Reanimated, or Expo imports in the simulation.",
            },
          ],
        },
      ],
    },
  }
);
