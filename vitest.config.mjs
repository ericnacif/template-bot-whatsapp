import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            // Ponto de montagem e driver Redis. O driver tem teste de integração, que só roda
            // com REDIS_URL definido (na CI), então fica fora da conta para o número local bater.
            exclude: ['src/index.ts', 'src/utils/redisSessionStore.ts', 'src/**/types.ts'],
            // Perto do medido em 21/12/2026 (92,4 / 83,5 / 94,0 / 94,8): uma queda real quebra a CI.
            thresholds: {
                statements: 90,
                branches: 80,
                functions: 90,
                lines: 90,
            },
        },
    },
});
