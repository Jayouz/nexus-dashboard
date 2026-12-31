# NEXUS Orbital

A sci-fi-inspired, responsive Home Assistant dashboard card with a desktop command bridge and a compact mobile interface.

**Development branch v0.2.0-alpha.24.** The installed Home Assistant dashboard uses reported live states by default; no live-mode switches are needed. The standalone demo remains simulated. Controls use explicitly selected Home Assistant entities and the signed-in user's existing connection. Rooms may contain multiple explicitly assigned light entities. Individual light power, supported brightness, RGB colour, native Kelvin presets and advertised device effects can send actions, as can room-wide on/off for available assigned lights. Brightness commits when released, colour on picker confirmation and effects on selection, without Apply buttons; rapid changes are serialized. Assigned switches and thermostats are also directly controllable. Sensors remain read-only. Whole-device markers expose verified switch and climate/humidifier controls. Editing and disconnection disable device commands without switching the layout to simulation. The original eight navigation tabs are available in live mode: Bridge, Rooms, Lights, Climate, Power, Security, Systems and AI. Climate and Power show assigned controls and matching readings; Security and Systems show real read-only sensors and devices. AI is explicitly not configured. Unsupported simulations remain exclusive to the standalone demo. Use the in-dashboard **Edit dashboard** button and individual configuration cogs to assign entities; saves are made to the dedicated storage dashboard. The original visual editor remains available. See [live lighting configuration and test instructions](docs/live-lighting.md). The screenshots below show the original simulation baseline.

The [layout development preview](docs/layout.md) adds configurable rooms, floors and detached buildings, stable room IDs, graphical grid editing, right-angle room outlines, doorway/divider markers, optional local-only image tracing and 2D/3D views. Existing light mappings are preserved. Use the floor-plan panel cog in dashboard Edit mode, with new-level and delete-room controls in the graphical toolbar. Optional exploded 3D views align house floors, and stair links connect room-local landing points across floors. Deleting a room requires confirmation. Place unassigned entities directly in rooms, add whole registered devices, drag or reposition existing markers between rooms and floors, and tap map markers to inspect their live readings. Remove a marker or explicitly unassign the device from its room in the layout editor. Open a whole-device marker and use Configure sensors to hide or restore sensor readings in the device popup. Preferences are saved with the marker and do not disable Home Assistant entities. Tap a room in a placement tool to select it, then choose a device and tap to place it. Use Arrange mobile to reorder Bridge panels and navigation tabs locally. The Configure sensors dialog also offers switch visibility. Hide a switch's grouped reading and automatically discovered controls without changing its state or separately assigned controls. No personal floor plan is stored in this repository.

## Desktop and mobile previews

Screenshots captured automatically from the standalone development build. All device values are simulated.

### Desktop command bridge

![NEXUS Orbital desktop dashboard](docs/images/desktop.png)

### Mobile dashboard

![NEXUS Orbital mobile dashboard](docs/images/mobile.png)

## Features

- Responsive desktop and phone layouts
- Configurable room and level model with 2D/3D projection, room selection and RGBW/WLED effect preview
- Simulated climate, scenes, power network, security and system telemetry
- Local text command simulator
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

These entries show up to 12 selected states in a separate monitor. The installed dashboard displays real reported readings; the standalone preview only changes simulated state. Unknown and unavailable entities are shown as unavailable.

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

See [TESTING.md](TESTING.md) for acceptance tests, [CHANGELOG.md](CHANGELOG.md) for release history, [manual installation](docs/manual-install.md) for fallback, and [publishing guide](docs/publishing.md) for creating your first release. Automated tests use mocked Home Assistant data; verify real-device compatibility on your installation.

## Removal

Remove the test dashboard, then uninstall NEXUS from the Marketplace. Remove only its own resource if it remains. Reload the browser. Existing dashboards and automations are independent.

## References

- [Marketplace user guide](https://www.home-assistant.io/integrations/marketplace/)
- [Dashboard card publication](https://contributors.home-assistant.io/marketplace/guides/dashboard/)
- [Custom card developer guide](https://contributors.home-assistant.io/frontend/custom-ui/card/)

NEXUS is an independent development project, not a Home Assistant official integration.

## Licence

NEXUS Orbital is released under the [MIT licence](LICENSE).

### Alpha.20 usability changes

Arrange mobile is always visible. The floor-plan cog is always available to administrators. Use Select all lights for shared supported room adjustments. Device popups expose supported climate and dehumidifier controls directly; power protection in Configure sensors or the device panel cog hides and blocks power controls throughout NEXUS without modifying Home Assistant permissions.

### Alpha.21

Choose the navigation bar position in Arrange mobile. Device symbols distinguish reported device and sensor types; layout placement uses a combined searchable selector. Smart plug power can be read from a uniquely associated power sensor on the same registered single-switch device. Climate and humidity controls use prominent setpoints, sliders and quick mode buttons.

### Alpha.22 personalisation

Settings includes navigation visibility and arrangement, independent desktop, tablet and phone Bridge layouts, panel sizes and floor-plan display preferences. Shared admin device names/icons use stable Home Assistant IDs and do not modify the registry or send actions. Browser layout settings are local and do not change the shared dashboard configuration.

### Alpha.23 live-test improvements

- Settings puts Device names & icons first. Administrators can also use Name & icon on selected lights, device controls and floor-plan device status.
- Show/hide Bridge panels directly in desktop settings. In Alpha 23 visibility was shared across screen sizes; Alpha 24 separates it by profile.
- On the Power tab, select a plug and choose Link power sensor or Change power sensor. The read-only link does not require a separate room sensor assignment. Power sensors reporting W, kW or mW can be recognised without a device class; energy totals in kWh are excluded.
- Climate target controls are centred and styled by the reported HVAC mode.

### Direct Bridge layout editing

Open **Edit dashboard** on the Command Bridge. Drag a panel by its Move handle; a floating preview follows your finger or mouse, the cyan insertion line shows where it will land, and panels glide into place on release. Desktop panels snap into the selected column grid, while phones use a separate vertical panel order. Use the arrow buttons or arrow keys on a focused handle as an alternative, and Undo last move and Redo to step through the current layout’s edit history. Desktop widths can be toggled on the panel toolbar. Moves save locally on release; Escape or a cancelled gesture discards the in-progress move. Press Done to exit. No Home Assistant device commands or shared configuration writes are made by arranging panels.

### Alpha.24 resizable Bridge grid

In Edit dashboard on desktop, choose 2, 3 or 4 columns, then drag a panel's Resize handle sideways for snapped column width or vertically for height. Arrow keys on the Resize handle adjust the size, and Home restores automatic height. Drag preview does not save until release; Undo restores the previous layout. Height enlarges the normal floor-plan canvas, or sets a minimum height for other panels so content never gets clipped. The active column count adapts to screen width. The phone layout remains a single column, with its own order. Existing two-column widths are migrated automatically.

### Independent desktop, tablet and phone layouts (Alpha 24)

The Bridge selects Phone (up to 650 px), Tablet (651–1099 px) or Desktop (1100 px and above) by dashboard width, not operating system. Tablet supports one or two columns; phones use one column and adjustable panel minimum heights in Settings. Each profile has its own hidden panels and tabs, order, navigation position and density, control spacing, floor plan height/view and selected floor. Existing browser preferences migrate to the three profiles. In Edit dashboard on the Bridge, use Auto / Desktop / Tablet / Phone to preview and edit profiles; Done returns to the actual screen layout. Settings edits the current profile. Undo and Redo retain up to 20 changes per profile during the edit session, and Reset requires confirmation and affects only the selected profile. Preferences are stored in the current browser, not shared across different devices. Shared room, entity and device configuration is unchanged.
