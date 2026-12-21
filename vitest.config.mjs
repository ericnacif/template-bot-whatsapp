import { defineConfig } from 'vitest/config';

// The Redis and PostgreSQL drivers are covered by integration tests that run only when
// REDIS_URL and DATABASE_URL point to real services, as in CI. The gate is set about a point
// below what CI measures; without the services the drivers count as uncovered, so the local
// floor is lower.
const withServices = Boolean(process.env.REDIS_URL && process.env.DATABASE_URL);

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            // The composition root only wires modules together; types have no runtime code.
            exclude: ['src/index.ts', 'src/**/types.ts'],
            thresholds: withServices
                ? { statements: 94, branches: 88, functions: 92, lines: 95 }
                : { statements: 86, branches: 85, functions: 84, lines: 87 },
        },
    },
});
