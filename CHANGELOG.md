## v0.2.0-alpha.4 — Multiple lights and white-temperature presets

- Existing room mappings support either one light ID or a list of IDs. Individual device selection and availability/state summaries.
- Explicit room-wide on/off actions target only available configured lights, reporting skipped devices.
- Six common Kelvin presets for native tunable-white lights; unsupported values disabled using reported limits.
- Direct configuration and standard HA editor allow adding/removing multiple lights.
- Includes alpha.3 direct adjustment behaviour; alpha.3 is not intended for publication.

## v0.2.0-alpha.3 — Direct lighting controls

- Brightness commits on slider release (rapid changes coalesce), RGB colour on picker confirmation and effects on selection.
- Removed Apply buttons; serialized adjustment commands, minimum 180 ms between starts.
- Pending adjustments are dropped when switching rooms, disarming, editing, disconnecting or changing configuration. An already-sent command cannot be canceled.
- Preserve input focus and show reported state separately from requested values.

## v0.2.0-alpha.2 — Direct dashboard configuration

- In-dashboard Edit dashboard / Done toolbar and per-room, lighting, and read-only monitor cogs.
- Configuration dialogs save to the dedicated Home Assistant storage dashboard, not local browser storage.
- Admin-only, single-card panel guard, stale-config rejection, explicit Save/Cancel, live controls disarmed during editing.

## v0.2.0-dev — Live lighting preview

- Visual mapping of four existing example rooms to explicitly selected Home Assistant light entities.
- Session-only opt-in to live lighting; simulation remains the default.
- Single-target on/off, brightness, RGB colour and advertised device effects; unsupported features disabled.
- No live scenes, climate, security, assistant or other controls.
- Mocked action, failure, reconnect, editor and responsive browser tests.

# NEXUS release history

## v0.1.0 – initial test release
- Custom element for Home Assistant Panel dashboard and standalone demo.
- Shared responsive desktop and mobile interface; phone layout prioritises room tiles and bottom navigation.
- Local simulated isometric habitat, RGBW/WLED controls, scenes, climate, energy, security and homelab.
- Bounded text command simulator; no voice or AI service.
- Optional explicitly configured read-only entity monitor. No actual device controls, streams, or external connections.
- Test harness, build script, installation/rollback and acceptance checklist.
