module.exports = {
  root: true,
  extends: ['expo'],
  rules: {
    'react-hooks/rules-of-hooks': 'error',
  },
  overrides: [
    {
      // Test helpers such as useTestBackend are plain functions, not hooks.
      files: ['**/__tests__/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
      rules: {
        'react-hooks/rules-of-hooks': 'off',
      },
    },
  ],
};
