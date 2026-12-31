# Live lighting and direct device control (alpha.14)

This branch is experimental. The main branch still contains v0.1.0. Do not install this alongside the old JavaScript resource: the custom-element name is the same.

## Configure

1. Install the development version when it is made available through Marketplace, or use the documented manual resource replacement method.
2. Refresh the frontend and open **NEXUS Test**. It must be a storage-mode dashboard with one panel view and a single NEXUS card.
3. As a Home Assistant administrator, use the **Edit dashboard** button inside NEXUS. Tap the cog on a room (or the Lighting array cog), select one or more lights and press **Save configuration**. Choose **Done** when finished. Select a low-risk test lamp first; leave other rooms unassigned. The picker lists the light entities visible to the signed-in Home Assistant user. The standard card editor remains a fallback.
4. The installed card always displays real Home Assistant states. All device commands are disabled while the editor is open.
5. Choose **Done** to finish configuration. Explicitly assigned lights, switches and thermostats are directly controllable. Unsupported simulated systems are not shown in the installed dashboard.
6. Select your mapped room, then the individual light. Room lights on/off affects only its available assigned lights. Check the friendly name and exact entity ID before pressing Turn on or Turn off. State is read from Home Assistant.
7. If supported by the light, change brightness (sent on slider release), select RGB colour, a supported white-temperature preset or choose a listed device effect. These changes are applied automatically and may turn on the light. Rapid adjustments are coalesced and serialized. Merely choosing a room or opening a picker does not send an action.
8. Reopening the dashboard or reconnecting restores reported states and available controls without sending device commands. While offline, controls are disabled and readings are marked unavailable.

Home Assistant authorizes calls through the signed-in user's existing session. No token, external network request, area-wide command or direct WLED API is used. RGB colour is sent as RGB, not as separate RGBW white-channel values. Effects come from the entity's effect list; WLED-specific speed and intensity controls are not implemented.

## Optional YAML fallback

```yaml
type: custom:nexus-dashboard
lights:
  Living room: light.example_test_lamp
```

Replace the example with a real entity ID. Remove the mapping to disable its live controls. A visual-editor selection changes dashboard configuration only, not device state.

## Acceptance checks

- Open with no mappings: real floor plan and unassigned status, no commands sent.
- Assign one test light: no device state changes from saving or opening the card.
- On/off and each supported action target that exact light; HA reports state separately.
- Unavailable/unassigned lights are disabled; unsupported controls are omitted.
- Editing and disconnecting disable commands; reconnecting or finishing editing restores controls without sending actions.
- Confirm behavior on desktop, Android and iPhone. Test only intentionally selected lights. Confirm automatic adjustments and verify that entering Edit mode or disconnecting drops any unsent adjustment.
- Errors surface in the live panel; no automatic retries.

If anything is unexpected, enter Edit dashboard to pause controls, remove the mapping, and reinstall the working baseline if needed. An already sent command cannot be undone by editing or disconnecting.

## Direct dashboard editing

The in-dashboard edit mode is administrator-only. Room, lighting and read-only monitor cogs open scoped configuration dialogs. Save verifies the dedicated storage dashboard, refetches its configuration and refuses stale changes. The server saves the card configuration for use across devices. Avoid simultaneous configuration edits in multiple tabs. No other dashboard is written. YAML or multiple-card dashboards must use the standard card editor.

## Multiple lights and white temperature

Each room accepts a single existing light ID or a YAML list of light IDs. Duplicate IDs are removed. Use either individual entities or a Home Assistant light group; avoid assigning a group alongside its members. Room on/off actions skip unavailable devices and report the skipped count. Brightness, colours, temperature and effects apply to the selected device only.

White-temperature presets are 2200, 2700, 3000, 4000, 5000 and 6500 K, visible only if the light advertises native color_temp support. Values outside the reported range are disabled. RGB-only, fixed-white and on/off lights do not get physical temperature controls.

## Live navigation

The installed dashboard keeps the original eight tabs. Bridge contains the combined floor plan, lighting and assigned switch/heating controls. Rooms contains the interactive floor plan and room/layout configuration cogs. Lights opens the lighting controls. Climate and Power show assigned thermostat or switch controls and matching, reported sensor readings. Security shows assigned contact, motion and safety sensors; Systems shows assigned sensor and whole-device readings and the optional entity monitor. Assistant is not configured and does not simulate commands. Navigating does not send a device command. On narrow screens the navigation is arranged in two rows.

## Alpha.18 climate and mobile controls

Use **Arrange mobile** on narrow screens to reorder the Bridge panels and navigation tabs. The settings are stored in the current browser per dashboard path, not in Home Assistant.

Tap a device status popup to command assigned switches directly. A placed whole registered device supplies its visible, enabled switch, climate and humidifier entity members to the related page, without changing persisted individual mappings. Individual explicit assignments take precedence. Climate controls display actual advertised HVAC, fan, preset, swing and target settings; humidifier and dehumidifier entities use on/off, supported humidity ranges and modes. No unsupported or unavailable device command is sent. If an integration only exposes a switch, it has power controls only. Colour changes commit on native input or inline RGB slider movement, with a short debounce. Presets are also available.

## Select all lights (alpha.20)

Select all lights in a multi-light room to control available assigned lights together. Only controls supported by every available member appear; temperature bounds and effects are intersected. Mixed reported values are shown as unknown rather than a single device's reading. Unavailable lights are skipped. Selecting one light or changing room returns to individual control. Arrange mobile is now visible at every size and preferences apply when the dashboard is at most 850px wide.

## Alpha.21 device and navigation updates

Arrange mobile includes a bar position setting (Automatic, Top, Bottom, Left, Right), saved per browser. Climate controls use setpoint dials and bounded sliders where a single temperature or humidity target is advertised. Slider changes send only on commit; mode and speed buttons send explicit selections. Power readings use manually linked sensors first. If no explicit link exists, a unique power-class sensor belonging to the same registered single-switch device is read automatically, including when the sensor is not separately placed on the map. Ambiguous multi-switch or multi-power-sensor devices need a manual association.

## Alpha.22 dashboard preferences

Settings replaces the Arrange mobile button; existing browser ordering is retained. Choose which Bridge panels and navigation tabs are visible, independent desktop/mobile panel order, half/full desktop panel widths, and desktop floor plan height. Navigation order and visibility apply on all screens. Compact screens can use icons only and opt into sticky navigation. Hidden panels are temporarily revealed in edit mode, and the Bridge tab remains accessible. Visibility is cosmetic, not an access control; direct shortcuts can still open the relevant page. Layout preferences are saved locally to each browser, while device names/icons are shared per dashboard. Reset layout resets the entire local layout preference set, but not shared device customisations.
