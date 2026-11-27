# DSDPlus Monitor Remoto v2.0

Aplicación web para monitoreo en tiempo real de actividad **DSDPlus** (P25, DMR, NXDN, ProVoice, EDACS), visualización de ocupación de frecuencias, alertas configurables para señales de interés y soporte para nodos remotos.

## Características principales

- **Monitor en Vivo**: Tarjetas de transmisión activa (incluyendo doble timeslot TS1/TS2 en DMR), indicador RX, protocolo, algoritmo de cifrado, Talkgroup, Radio ID, frecuencia y filtro por categoría.
- **Ocupación y Tráfico**: Gráficos de porcentaje de ocupación por frecuencia (MHz), densidad temporal de llamadas, distribución por protocolo y matriz de canales.
- **Alertas Configurables**: Reglas por TGID, RID, frecuencia, emergencia, cifrado, NAC/CC o palabra clave con sonido Web Audio y notificaciones de escritorio.
- **Tema Claro / Oscuro / Sistema**: Selector en la barra superior sincronizado con la preferencia del sistema operativo.
- **Modo Híbrido (Local + Remoto)**:
  - **Carpetas locales (File System Access API)**: Lectura y edición directa de `.event`, `DSDPlus.radios`, `DSDPlus.groups`, `DSDPlus.networks`, `DSDPlus.frequencies`, `DSDPlus.P25data` y `DSDPlus.siteLoader` desde Chrome o Edge.
  - **Nodos remotos (Express + WebSockets)**: Ingesta remota autenticada mediante token `Bearer` con scripts listos para Windows PowerShell y Python.

## Desarrollo local

```bash
npm install
npm run dev
```

Abre `http://localhost:3000`.

## Producción (Full-Stack con monitoreo remoto)

```bash
npm install
npm run build
npm start
```

El servidor escucha en el puerto `3000` (o `PORT`) sirviendo `dist/`, la API `/api/*` y el stream WebSocket `/ws`.

### Despliegue con Docker

```bash
docker build -t dsdplus-monitor .
docker run -p 3000:3000 -v dsdplus_data:/app/.data dsdplus-monitor
```

## Despliegue en GitHub

El repositorio incluye `.nojekyll` en la raíz y la versión compilada lista para producción en la carpeta `docs/` (generada automáticamente junto con `dist/` en cada `npm run build`), por lo que puedes activar **GitHub Pages** de inmediato sin configurar flujos externos:

1. Ve a **Settings → Pages → Source: Deploy from a branch**.
2. Selecciona la rama **`main`** y la carpeta **`/docs`** (recomendado) o **`/ (root)`** (que redirige automáticamente a `/docs/`).
3. Guarda y abre el enlace publicado por GitHub Pages (`https://tu-usuario.github.io/tu-repositorio/`).

Para evitar errores de permisos OAuth (`workflow scope`) al subir el proyecto desde el panel de GitHub, el repositorio no incluye archivos pre-creados en `.github/workflows/`. Si además deseas activar **GitHub Actions** manualmente desde la web de GitHub (**Add file → Create new file**), usa estas plantillas:

### 1. `.github/workflows/ci.yml` (Verificación de tipos y compilación)

```yaml
name: CI Build & Typecheck

on:
  push:
    branches: [main, master]
  pull_request:
    branches: [main, master]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install
      - run: npm run lint
      - run: npm run build
```

### 2. `.github/workflows/pages.yml` (Publicación en GitHub Pages)

Habilita **Settings → Pages → Source: GitHub Actions** y crea este archivo:

```yaml
name: Deploy to GitHub Pages

on:
  workflow_dispatch:
  push:
    branches: [main]

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

En GitHub Pages la app detecta automáticamente el modo estático sin servidor y mantiene operativas las carpetas locales de DSDPlus, gráficos de ocupación, base de datos y alertas locales.

---

Desarrollado por **HP1CRM** · Contacto: [hp1crm@protonmail.com](mailto:hp1crm@protonmail.com)
