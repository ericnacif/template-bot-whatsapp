import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            // Ponto de montagem e drivers de banco. Os drivers têm testes de integração, que só
            // rodam com REDIS_URL e DATABASE_URL (na CI), então ficam fora da conta para o
            // número local bater com o da CI.
            exclude: [
                'src/index.ts',
                'src/utils/redisConnection.ts',
                'src/utils/redisSessionStore.ts',
                'src/utils/postgresLeadStore.ts',
                'src/database/**',
                'src/**/types.ts',
            ],
            // Perto do medido em 21/12/2026 (94,7 / 86,6 / 95,4 / 96,3): uma queda real quebra a CI.
            thresholds: {
                statements: 92,
                branches: 82,
                functions: 92,
                lines: 92,
            },
        },
    },
});
