import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default tseslint.config(
  {
    ignores: [
      '**/out/**',
      '**/dist/**',
      'release/**',
      'build/**',
      '.venv/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: { ...hooks.configs.recommended.rules },
  },
  {
    files: [
      'apps/desktop/src/renderer/src/App.tsx',
      'apps/desktop/src/renderer/src/shell/**/*.{ts,tsx}',
      'apps/desktop/src/renderer/src/study-chat/**/*.{ts,tsx}',
      'apps/desktop/src/renderer/src/foundation/**/*.{ts,tsx}',
      'apps/desktop/src/renderer/src/transfer/**/*.{ts,tsx}',
      'apps/desktop/src/renderer/src/ontology/OntologyMainlinePage.tsx',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportSpecifier[imported.name="useEffect"]',
          message:
            'Bare useEffect imports are forbidden in guarded renderer UI layers; encapsulate lifecycle effects inside hooks/.',
        },
        {
          selector: 'CallExpression[callee.name="useEffect"]',
          message:
            'Bare useEffect calls are forbidden in guarded renderer UI layers; encapsulate lifecycle effects inside hooks/.',
        },
        {
          selector: 'CallExpression[callee.property.name="useEffect"]',
          message:
            'Bare React.useEffect calls are forbidden in guarded renderer UI layers; encapsulate lifecycle effects inside hooks/.',
        },
      ],
    },
  },
)
