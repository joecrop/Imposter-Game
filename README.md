# Imposter PWA
Static PWA, no build step. The site is the `public/` folder.

- Run locally: `python3 -m http.server 8765 -d public` then open http://localhost:8765
- Deploy: pushing to `main` publishes `public/` to GitHub Pages (`.github/workflows/deploy.yml`).
  One-time setup: repo Settings > Pages > Build and deployment > Source: **GitHub Actions**.
- Live site: https://joecrop.github.io/Imposter-Game/
