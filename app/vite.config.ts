import { defineConfig, loadEnv } from 'vite'

// GitHub Pages project site: https://<user>.github.io/chimera-menagerie/
// __FIXTURE__ is true only in the test build (VITE_FIXTURE=1); in the production
// build it is the literal false, so the fixture bootstrap is dead code and is not bundled.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const fixture = (process.env.VITE_FIXTURE ?? env.VITE_FIXTURE) === '1'
  return {
    base: '/chimera-menagerie/',
    define: { __FIXTURE__: JSON.stringify(fixture) },
  }
})
