import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            // Composition root and database drivers. The drivers have integration tests that only
            // run with REDIS_URL and DATABASE_URL (in CI), so they stay out of the count and the
            // local number matches CI.
            exclude: [
                'src/index.ts',
                'src/utils/redisConnection.ts',
                'src/utils/redisSessionStore.ts',
                'src/utils/postgresLeadStore.ts',
                'src/database/**',
                'src/**/types.ts',
            ],
            // Close to what was measured; a real drop fails CI.
            thresholds: {
                statements: 92,
                branches: 82,
                functions: 92,
                lines: 92,
            },
        },
    },
});
