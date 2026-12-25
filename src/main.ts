import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ui from '@nuxt/ui/vue-plugin'
import VueKonva from 'vue-konva'
import './index.css'
import App from './App.vue'

createApp(App).use(createPinia()).use(ui).use(VueKonva).mount('#root')
