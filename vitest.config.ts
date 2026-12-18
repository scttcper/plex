import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    tags: [{ name: 'unit', description: 'Runs without a Plex account or server' }],
    fileParallelism: false,
    // Agent worktrees live under .claude/worktrees and carry their own copy of the tests.
    exclude: ['./node_modules/**', './dist/**', './.claude/**'],
  },
});
