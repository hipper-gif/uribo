import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** デモ版（--mode demo）: うりぼーの名前・アイコン・manifest を index.html から外す */
function demoHtml(): Plugin {
  return {
    name: 'demo-html',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html
          .split('\n')
          .filter(line => !line.includes('/uribo/') && !line.includes('apple-mobile-web-app-title'))
          .join('\n')
          .replace(/<title>.*<\/title>/, '<title>売上管理デモ</title>\n    <meta name="robots" content="noindex,nofollow" />')
      },
    },
  }
}

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo'
  return {
    plugins: [react(), tailwindcss(), ...(demo ? [demoHtml()] : [])],
    // デモ版はどのフォルダに置いても動くよう相対パスで出す
    base: demo ? './' : '/uribo/',
    // デモ版は public/（index.php＝Nicolio のログイン関所・うりぼーのアイコン）を持ち出さない
    publicDir: demo ? false : 'public',
    // デモ版は分けた束のファイル名に社内の名前（元のファイル名）が出ないよう、番号だけにする
    build: demo
      ? { outDir: 'dist-demo', rolldownOptions: { output: { chunkFileNames: 'assets/c-[hash].js' } } }
      : { outDir: 'dist' },
  }
})
