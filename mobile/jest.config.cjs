module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/test/no-network.cjs'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.cjs'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  clearMocks: true,
  testTimeout: 15000,
};
