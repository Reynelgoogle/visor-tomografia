import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ command }) => ({
  // Rutas relativas en build: el portable de Windows carga dist/index.html
  // con file://, donde las rutas absolutas /assets/... no funcionan.
  base: command === 'build' ? './' : '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom']
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'lucide-react',
      '@tauri-apps/api/core',
      'dicom-parser',
      'jpeg-lossless-decoder-js',
      'jszip'
    ]
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    // Tauri carga siempre http://localhost:3000 (devUrl). Sin strictPort,
    // Vite arranca en 3001 si 3000 está ocupado y la ventana nativa queda
    // apuntando a un servidor viejo o a un puerto vacío.
    strictPort: true,
    allowedHosts: true
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /preload-helper|node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30
            },
            {
              name: 'vendor-dicom',
              test: /node_modules[\\/](dicom-parser|jpeg-lossless-decoder-js)[\\/]/,
              priority: 20
            },
            {
              name: 'vendor-icons',
              test: /node_modules[\\/]lucide-react[\\/]/,
              priority: 20
            },
            {
              name: 'vendor-jszip',
              test: /node_modules[\\/]jszip[\\/]/,
              priority: 10
            },
            {
              name: 'vendor-jspdf',
              test: /node_modules[\\/]jspdf[\\/]/,
              priority: 10
            }
          ]
        }
      }
    }
  }
}));
