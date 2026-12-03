// Enforcement for the Noxen conventions in .claude/skills — every rule here backs a
// documented convention, so a violation cannot land as "just a suggestion".
import tseslint from "typescript-eslint";
import checkFile from "eslint-plugin-check-file";

/** Prefixes a boolean name must carry (`typescript` skill). */
const BOOLEAN_PREFIXES = [
  "is", "has", "can", "should", "will", "must", "needs",
  "disabled", "enabled", "show", "hide", "toggle",
];

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", ".keelson/**"] },
  {
    files: ["src/**/*.ts", "tests/**/*.ts"],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "check-file": checkFile },
    rules: {
      // typescript: unused params are marked with a leading underscore
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],

      // The TicketProvider/GitProvider contracts return Promises, so an implementation
      // with nothing to await is still correctly `async` — conformance, not a mistake.
      "@typescript-eslint/require-await": "off",

      // code-constraints: file size + comment discipline
      "max-lines": ["error", { max: 200, skipBlankLines: false, skipComments: false }],

      // code-constraints: kebab-case filenames
      "check-file/filename-naming-convention": [
        "error",
        { "**/*.ts": "KEBAB_CASE" },
        { ignoreMiddleExtensions: true },
      ],
      "check-file/folder-naming-convention": ["error", { "src/**/": "KEBAB_CASE" }],

      // typescript: never `any`, explicit return types on exports, no bare assertions
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-non-null-assertion": "error",

      // typescript: `import type`, never mixed into a value import
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],

      // typescript: boolean names always carry a prefix
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "variable", types: ["boolean"], format: ["PascalCase"], prefix: BOOLEAN_PREFIXES },
        {
          selector: ["classProperty", "typeProperty", "parameterProperty"],
          types: ["boolean"],
          format: ["PascalCase"],
          prefix: BOOLEAN_PREFIXES,
        },
        { selector: "typeLike", format: ["PascalCase"] },
      ],

      // architecture: always the `@/` alias, never a deep relative path
      "no-restricted-imports": ["error", { patterns: ["../*", "../../*"] }],

      // code-constraints: readability rules that are errors, not warnings
      "no-nested-ternary": "error",
      "no-unneeded-ternary": "error",
    },
  },
  {
    // Tests build their own fixtures, so indexing a literal they just defined is safe.
    files: ["tests/**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
);
