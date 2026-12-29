# Manual installation (fallback)

Prefer the Marketplace for routine updates. If necessary, use Home Assistant's File editor app or another authorized file transfer method to put `dist/nexus-dashboard.js` into `www/nexus/` under your configuration directory. If you just created the top-level `www` directory, restart Home Assistant once.

In Settings → Dashboards → Resources register `/local/nexus/nexus-dashboard.js?v=0.1.0` as a JavaScript module. Add a separate test dashboard using the supplied `dashboard.yaml`. Do not overwrite any existing resources or dashboards.

Do not register manual and Marketplace copies simultaneously. When migrating, remove the manually registered module before installing via Marketplace. No direct host or Proxmox access is necessary if you can access the File editor from Home Assistant.

To roll back, delete the test dashboard and resource, remove just the manually installed file, and refresh the browser.

See https://contributors.home-assistant.io/frontend/custom-ui/resources/.
