# Publish your own NEXUS repository

This archive is a complete repository starter, not an already-published GitHub project. Review the files before publishing. It contains example values and no device credentials or installation-specific configuration. Keep any future personal entity IDs, network addresses or secrets out of the public repository. Decide on a suitable license before inviting public contributions; no license is assigned in this starter.

## Suggested setup on GitHub

1. Create a new public repository named `nexus-dashboard` (or a unique alternative).
2. Extract the template. Upload the *contents* of the extracted folder to the root of the new repository; not the outer ZIP or parent folder. Keep the dot-prefixed `.github` and `.gitignore` entries. GitHub Desktop or Git can preserve them.
3. Set your description, for example: "A sci-fi-inspired responsive Home Assistant dashboard — development preview."
4. Ensure the default branch has `hacs.json`, `README.md`, and `dist/nexus-dashboard.js`. Review the Actions tab and run the workflows.
5. Create a GitHub Release with tag `v0.1.0`, title `NEXUS Orbital v0.1.0 — Development preview`. Attach `dist/nexus-dashboard.js` as a release asset. Publish it as a regular release (not a draft). Its README and release notes should make the experimental status clear.
6. Copy your actual public repository URL into Home Assistant Settings → Marketplace → Add from link. A GitHub connection is required for custom repositories; connect it from Home Assistant if prompted.

If Git is installed and you're creating an empty repo, open a terminal in the extracted project root:
```sh
git init -b main
git add .
git commit -m "Initial NEXUS Orbital development preview"
git remote add origin https://github.com/YOUR-USERNAME/nexus-dashboard.git
git push -u origin main
```
Replace YOUR-USERNAME and the repository name with your actual values; GitHub may prompt you to authenticate. Do not add real credentials to source code. The same files may be uploaded through the GitHub website or GitHub Desktop instead.

## Version updates

Change the visible version in the card if appropriate, update CHANGELOG.md, rebuild using `python3 build.py`, run the test commands, commit both the source and generated distribution files, then publish a numbered GitHub Release with the compiled JavaScript attached. Install it from Settings → Updates or the Marketplace repository page. A tag without a published Release is not enough for versioned Marketplace updates.

The included Marketplace validation workflow uses the official hacs/action with category plugin. The catalog review may additionally need real screenshots and other repository information; this initial repo intentionally targets **Add from link**, not inclusion in the public catalog. A repository made public on GitHub is visible to others but is not automatically listed in the Marketplace catalog.

If you want a reusable GitHub template repository, after uploading the files go to its Settings and enable **Template repository**. This setting is optional and not needed for Home Assistant installation.

References:
- https://contributors.home-assistant.io/marketplace/reference/hacs-json/
- https://contributors.home-assistant.io/marketplace/guides/dashboard/
- https://contributors.home-assistant.io/marketplace/guides/releases/
- https://www.home-assistant.io/integrations/marketplace/
