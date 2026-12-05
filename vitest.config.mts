import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.{js,ts}'],
    coverage: {
      provider: 'v8',
      include: ['src/*.ts', 'media/native/draft-raster.ts'],
      exclude: ['**/*.d.ts'],
      reporter: ['text'],
    },
  },
})
