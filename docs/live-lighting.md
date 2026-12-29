# v0.2.0-alpha.4 — First live lighting test

This branch is experimental. The main branch still contains v0.1.0. Do not install this alongside the old JavaScript resource: the custom-element name is the same.

## Configure

1. Install the development version when it is made available through Marketplace, or use the documented manual resource replacement method.
2. Refresh the frontend and open **NEXUS Test**. It must be a storage-mode dashboard with one panel view and a single NEXUS card.
3. As a Home Assistant administrator, use the **Edit dashboard** button inside NEXUS. Tap the cog on a room (or the Lighting array cog), select one or more lights and press **Save configuration**. Choose **Done** when finished. Select a low-risk test lamp first; leave other rooms unassigned. The picker lists the light entities visible to the signed-in Home Assistant user. The standard card editor remains a fallback.
4. NEXUS starts in simulation and cannot send lighting actions while its editor is open.
5. Press **Enable live lighting**. Only the live lighting panel is visible; simulated scenes, security, heating, assistant and power controls are not available in this mode.
6. Select your mapped room, then the individual light. Room lights on/off affects only its available assigned lights. Check the friendly name and exact entity ID before pressing Turn on or Turn off. State is read from Home Assistant.
7. If supported by the light, change brightness (sent on slider release), select RGB colour, a supported white-temperature preset or choose a listed device effect. These changes are applied automatically and may turn on the light. Rapid adjustments are coalesced and serialized. Merely choosing a room or opening a picker does not send an action.
8. Return to simulation. Reopening the dashboard or losing the connection disarms the live session.

Home Assistant authorizes calls through the signed-in user's existing session. No token, external network request, area-wide command or direct WLED API is used. RGB colour is sent as RGB, not as separate RGBW white-channel values. Effects come from the entity's effect list; WLED-specific speed and intensity controls are not implemented.

## Optional YAML fallback

```yaml
type: custom:nexus-dashboard
lights:
  Living room: light.example_test_lamp
```

Replace the example with a real entity ID. Remove the mapping to disable its live controls. A visual-editor selection changes dashboard configuration only, not device state.

## Acceptance checks

- Open with no mappings: simulation works, no commands sent.
- Assign one test light: no device state changes from saving or enabling mode.
- On/off and each supported action target that exact light; HA reports state separately.
- Unavailable/unassigned lights are disabled; unsupported controls are omitted.
- Returning to simulation, disconnecting and refreshing disarm live controls.
- Confirm behavior on desktop, Android and iPhone. Test only intentionally selected lights. Confirm automatic adjustments and verify that returning to simulation drops any unsent adjustment.
- Errors surface in the live panel; no automatic retries.

If anything is unexpected, return to simulation, remove the mapping, and reinstall the working baseline. A command already sent cannot be undone by switching modes.

## Direct dashboard editing

The in-dashboard edit mode is administrator-only. Room, lighting and read-only monitor cogs open scoped configuration dialogs. Save verifies the dedicated storage dashboard, refetches its configuration and refuses stale changes. The server saves the card configuration for use across devices. Avoid simultaneous configuration edits in multiple tabs. No other dashboard is written. YAML or multiple-card dashboards must use the standard card editor.

## Multiple lights and white temperature

Each room accepts a single existing light ID or a YAML list of light IDs. Duplicate IDs are removed. Use either individual entities or a Home Assistant light group; avoid assigning a group alongside its members. Room on/off actions skip unavailable devices and report the skipped count. Brightness, colours, temperature and effects apply to the selected device only.

White-temperature presets are 2200, 2700, 3000, 4000, 5000 and 6500 K, visible only if the light advertises native color_temp support. Values outside the reported range are disabled. RGB-only, fixed-white and on/off lights do not get physical temperature controls.
