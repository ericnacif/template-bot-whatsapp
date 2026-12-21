import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            // Pontos de montagem e drivers externos, cobertos pela fase de integração do plano.
            exclude: ['src/index.ts', 'src/utils/redisSessionStore.ts', 'src/**/types.ts'],
            thresholds: {
                statements: 75,
                branches: 70,
                functions: 75,
                lines: 75,
            },
        },
    },
});
