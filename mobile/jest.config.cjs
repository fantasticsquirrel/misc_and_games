module.exports = {
  preset: 'jest-expo',
  roots: ['<rootDir>/src', '<rootDir>/../packages'],
  setupFiles: ['<rootDir>/test/no-network.cjs'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.cjs'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  clearMocks: true,
  testTimeout: 15000,
};
