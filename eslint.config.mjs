import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['dist/', 'coverage/'] },
    js.configs.recommended,
    {
        files: ['**/*.ts'],
        extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
            ],
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
            '@typescript-eslint/no-confusing-void-expression': [
                'error',
                { ignoreArrowShorthand: true },
            ],
            // Implementações assíncronas de interfaces (ex.: store em memória) não precisam de await.
            '@typescript-eslint/require-await': 'off',
            // Em variáveis de ambiente, texto vazio também significa "não definido".
            '@typescript-eslint/prefer-nullish-coalescing': [
                'error',
                { ignorePrimitives: { string: true } },
            ],
        },
    },
    {
        files: ['tests/**/*.ts'],
        rules: {
            // Mocks do Vitest são passados por referência nas asserções.
            '@typescript-eslint/unbound-method': 'off',
        },
    },
    {
        files: ['**/*.mjs'],
        languageOptions: { globals: globals.node },
    },
    prettier,
);
