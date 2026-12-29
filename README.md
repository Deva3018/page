# Tra-main — GitHub Pages deployment

This is the React + TypeScript source project. GitHub Actions builds the production static site into `dist/` and deploys it to GitHub Pages whenever you push to `main`.

## Deploy
1. Upload/commit the project files to the repository's `main` branch.
2. Open **Settings → Pages** and select **GitHub Actions** as the build and deployment source.
3. Open the **Actions** tab and wait for **Deploy static site to GitHub Pages** to finish.
4. The workflow creates the production `dist/` directory and publishes it. You do not need to upload `node_modules`.

## Build locally
```bash
npm install
mkdir -p src
mv App.tsx Chart.tsx Panels.tsx main.tsx data.ts trade.ts store.ts style.css src/
npx vite build --base="/<repository-name>/"
```

The generated static website is in `dist/`.
