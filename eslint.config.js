import js from '@eslint/js';
import globals from 'globals';
export default [
  { ignores: ['dist/**', 'coverage/**', '.agents/**', '.husky/**'] },
  js.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: { 'no-unused-vars': ['error', { args: 'after-used' }] },
  },
];
