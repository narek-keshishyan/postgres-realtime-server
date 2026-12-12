/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>/test"],
  testMatch: ["**/*.test.ts"],
  setupFilesAfterEnv: ["<rootDir>/test/setup.ts"],
  transform: {
    // Tests live outside src/, so widen rootDir for ts-jest only.
    "^.+\\.ts$": ["ts-jest", { tsconfig: { rootDir: "." } }],
  },
};
