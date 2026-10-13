module.exports = {
  preset: 'jest-expo',
  roots: ['<rootDir>/src', '<rootDir>/../packages'],
  setupFiles: ['<rootDir>/test/no-network.cjs'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.cjs'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx'],
  // NodeNext-authored shared packages keep explicit .js specifiers in source;
  // Jest executes their TypeScript sources through the React Native condition.
  moduleNameMapper: {'^(\\.{1,2}/.*)\\.js$':'$1'},
  clearMocks: true,
  testTimeout: 15000,
};
