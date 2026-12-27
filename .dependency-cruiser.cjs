/**
 * Architecture rules from docs/1-plan.md, enforced. Run: pnpm check:deps
 */
module.exports = {
  forbidden: [
    {
      name: 'engine-not-game',
      comment: 'The engine has no game knowledge: it never imports features or content.',
      severity: 'error',
      from: { path: '^src/engine/' },
      to: { path: '^src/(features|content)/' },
    },
    {
      name: 'features-independent',
      comment: "Features don't import each other; share through the engine (events, hit system).",
      severity: 'error',
      from: { path: '^src/features/([^/]+)/' },
      to: { path: '^src/features/', pathNot: '^src/features/$1/' },
    },
    {
      name: 'content-readers',
      comment: 'Only the city and house features read profile content.',
      severity: 'error',
      from: { path: '^src/', pathNot: ['^src/features/(city|house)/', '^src/content/', '^src/main\\.ts$'] },
      to: { path: '^src/content/' },
    },
    {
      name: 'content-is-data',
      comment: 'Content is plain data: it imports nothing from the game.',
      severity: 'error',
      from: { path: '^src/content/' },
      to: { path: '^src/(engine|features)/' },
    },
    {
      name: 'no-unresolvable',
      comment: 'Import of something that does not exist or is not a declared dependency.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)dist/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'types', 'default'],
      mainFields: ['module', 'main', 'types'], // Rapier only has "module"
      extensions: ['.ts', '.js', '.mjs', '.json'],
    },
  },
};
