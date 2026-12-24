/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  // Integration tests create real databases; leave room for slow CI machines.
  testTimeout: 15_000,
  roots: ['<rootDir>/apps', '<rootDir>/packages'],
  testMatch: ['**/src/**/*.test.{ts,tsx}'],
  modulePathIgnorePatterns: ['/dist/'],
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  // Tests run against package sources, so no build is needed first.
  moduleNameMapper: {
    '^@orkivo/(shared|db)$': '<rootDir>/packages/$1/src/index.ts',
    '^@orkivo/db/testing$': '<rootDir>/packages/db/src/testing.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      '@swc/jest',
      {
        jsc: {
          target: 'es2023',
          parser: { syntax: 'typescript', tsx: true, decorators: true },
          transform: {
            legacyDecorator: true,
            decoratorMetadata: true,
            react: { runtime: 'automatic' },
          },
        },
        module: { type: 'es6' },
      },
    ],
  },
};
