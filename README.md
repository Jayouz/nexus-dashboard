# NEXUS Orbital

A sci-fi-inspired, responsive Home Assistant dashboard card with a desktop command bridge and a compact mobile interface.

**Development preview v0.2.0-alpha.23.** The installed dashboard uses real Home Assistant entity states and explicit controls for assigned devices. The standalone demo remains simulated. Use a dedicated test dashboard; updates may need live testing on your installation.

## Features

- Responsive desktop and phone layouts
- Rotatable isometric habitat model, room selection and RGBW/WLED effect preview
- Live assigned lights, switches, climate and sensor readings in Home Assistant
- Browser-local dashboard layout preferences and shared device appearance
- Optional read-only entity monitor using the Home Assistant frontend

## Installation — Home Assistant Marketplace (2026.11+)

You must have administrator access to your own Home Assistant instance.

1. In Home Assistant, open Settings → Marketplace.
2. Select **Add from link**. Enter the URL of the public GitHub repository containing this project. Connect GitHub if prompted.
3. Add it; choose **Dashboard** if the repository type needs to be selected.
4. Open NEXUS Orbital and install a version. The Marketplace installs the compiled JavaScript file and registers its dashboard resource.
5. Reload the browser or Companion app frontend. Create a separate dashboard from scratch named **NEXUS Test**. Open its raw configuration editor and paste the following:

```yaml
title: NEXUS Test
views:
  - title: Command Bridge
    path: bridge
    type: panel
    cards:
      - type: custom:nexus-dashboard
```

Do not overwrite your main dashboard. Open the test dashboard from the desktop browser, Android or iPhone Companion app. The supplied `dashboard.yaml` contains the same setup.

### Optional read-only monitor

Add real entity IDs only if you want to see their current states. For example (replace the placeholders with actual IDs):

```yaml
      - type: custom:nexus-dashboard
        read_only_entities:
          - sensor.example_temperature
          - light.example_test_light
```

These entries show up to 12 selected states in a separate monitor. In Home Assistant, assigned live controls change actual devices; the monitor itself is read-only. Unknown and unavailable entities are shown as unavailable.

## Personalise the dashboard

- **Settings → Device names & icons**: shared display names/icons for assigned devices and sensors. Administrators can also open **Name & icon** directly from a selected light/device or floor-plan device status. Shared configuration requires a dedicated storage-mode dashboard with a single NEXUS panel.
- **Settings → Bridge panels · desktop**: show/hide panels, set width and order. Panel visibility is shared with the mobile settings on the same browser; layout order and size are independent.
- **Power → select a plug → Link power sensor / Change power sensor**: choose the actual power entity; no separate room sensor assignment is needed. Automatic linking is conservative; ambiguous installations can use a manual link. Energy totals in kWh are not instantaneous power.
- **Climate**: the setpoint display follows the reported HVAC mode, not a presumed service command outcome.

## Run the standalone demo

Download or clone this repository and open `demo/index.html` in a browser. No server or build tool is required. Demo state resets on reload, and separate sessions do not share it.

## Build and test

The committed distribution file is generated from the source files. Requires Python 3 and Node.js, with no NPM dependencies:

```sh
python3 build.py
node --check dist/nexus-dashboard.js
node --test tests/*.test.cjs
python3 tests/check_marketplace.py
```

The repository includes GitHub Actions for the build, automated tests and Marketplace validation. The Marketplace validation workflow must be run in GitHub; local tests do not certify compatibility or a successful install.

See [TESTING.md](TESTING.md) for acceptance tests, [CHANGELOG.md](CHANGELOG.md) for release history, [manual installation](docs/manual-install.md) for fallback, and [publishing guide](docs/publishing.md) for creating your first release. Automated browser testing uses mocked Home Assistant data; real device compatibility must be verified on your installation.

## Removal

Remove the test dashboard, then uninstall NEXUS from the Marketplace. Remove only its own resource if it remains. Reload the browser. Existing dashboards and automations are independent.

## References

- [Marketplace user guide](https://www.home-assistant.io/integrations/marketplace/)
- [Dashboard card publication](https://contributors.home-assistant.io/marketplace/guides/dashboard/)
- [Custom card developer guide](https://contributors.home-assistant.io/frontend/custom-ui/card/)

NEXUS is an independent development project, not a Home Assistant official integration.
