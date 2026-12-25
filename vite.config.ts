import path from 'path'
import { fileURLToPath } from 'url'
import vue from '@vitejs/plugin-vue'
import ui from '@nuxt/ui/vite'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    // Nuxt UI ships the Tailwind CSS v4 plugin itself
    ui({ router: false, ui: { colors: { primary: 'indigo', neutral: 'slate' } } }),
    viteSingleFile(),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
})
