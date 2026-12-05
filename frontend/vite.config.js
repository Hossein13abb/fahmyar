import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// بک‌اند FastAPI روی پورت ۸۰۰۰ اجرا می‌شود؛ مرورگر هرگز مستقیم با 127.0.0.1 حرف نمی‌زند،
// بلکه درخواست‌های /api از طریق همین پروکسی به بک‌اند می‌رسند (هم در dev و هم در preview).
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // تنها ورودی: اپ کاربر. برگهٔ امتحانی با چاپِ استانداردِ مرورگر
      // (window.print) ساخته می‌شود و نقطهٔ ورودِ جداگانه‌ای لازم ندارد.
      input: {
        main: 'index.html',
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        // چانک‌بندی لایه‌ای — همهٔ خروجی‌ها زیر آستانهٔ ۵۰۰kB و بدون هشدار:
        // هستهٔ katex وابستگی خارجی ندارد و جدا نگه داشته می‌شود؛ بقیهٔ
        // node_modules در «vendor» می‌مانند. کد اپ هم بر اساس جهتِ ایمپورت‌ها
        // (که برگ‌جهت است: هیچ‌جا pages را ایمپورت نمی‌کند و context/print فقط
        // به api/utils/components ارجاع دارند) به چهار چانک بدون چرخه شکسته
        // می‌شود تا چانکِ ورودی سبک بماند و کشِ مرورگر بهتر کار کند:
        //   app-core        → api/ + utils/ + context/   (برگ: فقط axios)
        //   app-curriculum  → lib/curriculum (دادهٔ مفاهیم؛ بزرگ‌ترین دادهٔ اپ)
        //   app-components  → components/ + print/
        //   app-pages       → pages/ (فقط App آن‌ها را ایمپورت می‌کند)
        // App.jsx و main.jsx در چانک ورودی می‌مانند.
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('node_modules/katex/')) return 'vendor-katex'
            return 'vendor'
          }
          if (id.includes('/src/api/') || id.includes('/src/utils/') || id.includes('/src/context/')) return 'app-core'
          if (id.includes('/src/lib/')) return 'app-curriculum'
          if (id.includes('/src/components/') || id.includes('/src/print/')) return 'app-components'
          if (id.includes('/src/pages/')) return 'app-pages'
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
