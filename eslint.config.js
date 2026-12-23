import neostandard from 'neostandard'
import undocumentedAcronymRule from './eslint-rules/no-undocumented-service-acronyms.js'

export default [
  ...neostandard({
    env: ['node', 'vitest'],
    ignores: [...neostandard.resolveIgnoresFromGitignore()],
    noJsx: true,
    noStyle: true
  }),
  {
    rules: {
      curly: ['error', 'all'],
      // RA-941: the date-fns barrels load hundreds of modules (~1.4 s per
      // vitest worker, every test file re-imports the server graph).
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'date-fns',
              message:
                "Import each function from its own path, e.g. 'date-fns/format'."
            },
            {
              name: 'date-fns/locale',
              message:
                "Import each locale from its own path, e.g. 'date-fns/locale/cy'."
            }
          ]
        }
      ]
    }
  },
  {
    // The rule's own source necessarily contains the literal strings it
    // bans, so it can't lint itself.
    ignores: ['eslint-rules/**']
  },
  {
    plugins: {
      local: {
        rules: { 'no-undocumented-service-acronyms': undocumentedAcronymRule }
      }
    },
    rules: { 'local/no-undocumented-service-acronyms': 'error' }
  }
]
