import { defineConfig } from 'vite'
// base './' so the packed zip works when ME Pass loads it from any path
export default defineConfig({ base: './', build: { target: 'es2018' } })
