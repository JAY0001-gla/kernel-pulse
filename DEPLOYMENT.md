# Static deployment

## Easiest route — no build or package install
1. Extract `kernel-pulse-deploy.zip` (or use `dist/index.html` from the full project). It contains a standalone website. Open index.html locally first.
2. Create a GitHub repository, upload the index.html file at the repository root, and commit.
3. In Vercel, import that GitHub repository. Select the Other framework preset. Leave Build Command empty and set Output Directory to `.` (repository root), if the dashboard asks. No environment variables or backend are required. Deploy.
4. Alternatively, use GitHub Pages to serve the repository root. There are no client-side routes or asset path dependencies.

## Full source route
Upload the contents of the full project folder to GitHub. The supplied vercel.json selects a TypeScript production build with output `dist`. Vercel needs internet access to install the TypeScript development dependency. Set `npm run build` and `dist` if requested. To avoid a remote build, use the deploy-only version above.

The application stores state in the current browser tab's memory; reload starts a new seeded demo. No real files or system settings are modified. Free hosting is subject to the provider's terms and usage limits. Deployment has not been performed from this environment.
