import { defineConfig } from 'vitest/config';

// The Redis and PostgreSQL drivers are covered by integration tests that run only when
// TEST_REDIS_URL and TEST_DATABASE_URL point to disposable services, as in CI. The gate is set
// about a point below what CI measures (96.5 / 91 / 95.4 / 98 in December 2026); without the services the drivers count as uncovered,
// so the local floor is lower.
const withServices = Boolean(process.env.TEST_REDIS_URL && process.env.TEST_DATABASE_URL);

// In CI a missing service must fail the build, not silently skip the integration suites.
if (process.env.CI && !withServices) {
    throw new Error('CI must set TEST_REDIS_URL and TEST_DATABASE_URL for the integration tests.');
}

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        // Spies and stubs never leak from one test into the next.
        restoreMocks: true,
        unstubEnvs: true,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            // The composition root only wires modules together (the shutdown sequence it uses is
            // tested in src/lifecycle.ts); types have no runtime code.
            exclude: ['src/index.ts', 'src/**/types.ts'],
            thresholds: withServices
                ? { statements: 95, branches: 90, functions: 94, lines: 97 }
                : { statements: 86, branches: 85, functions: 84, lines: 87 },
        },
    },
});
