## v0.2.0-alpha.24 — Responsive dashboard customisation (unpublished)

- Independent desktop, tablet and phone layouts with per-profile panel order, visibility, sizes, navigation, control spacing and floor-plan view. Existing preferences migrate without changing Home Assistant room or device configurations.
- Edit previews constrain the dashboard to actual phone/tablet widths. Undo and redo up to twenty changes per profile during an edit session; confirmed reset affects only the selected profile.
- Choose a two-, three- or four-column desktop grid; narrower dashboards automatically cap the visible column count.
- Resize panels directly via mouse or keyboard, with live snapped width and height previews. Height expands the floor-plan canvas or sets a non-clipping minimum for other panels.
- Keep separate desktop and mobile order, retain old half/full settings, and restore the previous geometry with Undo.
- Panel dragging now uses a lightweight pointer-following preview, steadier drop targeting, frame-synchronised updates and animated panel placement (with reduced-motion support).
- Resize changes are browser-local; no Home Assistant configuration writes or service calls.

## v0.2.0-alpha.23 — Live-test usability fixes

- Put shared device name and icon configuration first in Settings; add direct shortcuts on light and device controls and floor-plan device status.
- Add visibility buttons alongside desktop panel ordering and sizing. Visibility remains shared across screen sizes within the browser.
- Recognise power sensors reporting W, kW or mW even if no device class is supplied; exclude registry configuration/diagnostic switches when identifying a unique outlet.
- Add an administrator-only manual power link on the Power tab; works for placed whole devices without separate sensor assignment, with read-only links and no device commands.
- Centre thermostat setpoints and distinguish heat, cooling, auto, dry, fan and off modes using colour and text.
- Preserve existing layout, device and power protection configuration.
- Direct drag-and-drop Bridge panel arrangement in edit mode, with mouse/touch handles, insertion preview, independent responsive orders, keyboard moves, undo and local persistence.

## v0.2.0-alpha.22 — Dashboard personalisation

- Settings centre: navigation position, tab order and visibility; compact icon-only and sticky navigation options.
- Independently reorder Bridge panels on desktop and mobile. Desktop panels support half/full widths and optional floor-plan height presets.
- Hide Bridge panels and navigation tabs per browser. Bridge and Settings remain accessible; edit mode reveals hidden panels.
- Shared per-device and per-entity aliases and a curated icon library, saved to dashboard configuration using the existing guarded admin editor.
- Existing configurations and browser preferences are migrated without changing device assignments, power protection or Home Assistant registry entries.

## v0.2.0-alpha.21 — Navigation, device symbols and climate controls (unpublished)

- Move the navigation bar to top, bottom, left or right, or retain automatic placement. Preferences are browser-local.
- Distinct device and sensor symbols in the floor plan, legend and placement picker.
- Automatically display a unique registered power sensor for a smart plug with a single switch; manual links override discovery and ambiguous readings are never guessed.
- Combined searchable placement dropdown with keyboard support, grouped assigned/unassigned results and no-match feedback.
- Refreshed climate controls with prominent setpoints, bounded sliders, larger step buttons and quick mode/fan/preset choices.

## v0.2.0-alpha.20 — Device controls and mobile usability (unpublished)

- Always expose Arrange mobile and apply compact ordering up to 850px dashboard width.
- Put dedicated power toggles before device readings; preserve per-marker visibility and add dashboard-wide per-entity power protection.
- Show climate and dehumidifier controls directly in device status, including advertised fan, mode, thermostat and humidity controls.
- Select all room lights for power and shared supported adjustments; skip unavailable lights and never target another room.
- Keep the floor plan configuration cog visible to administrators and add searchable placement choices.
- Power protection affects NEXUS commands only, not Home Assistant permissions or automations.

## v0.2.0-alpha.19 — Switch visibility (unpublished)

- Configure sensors now includes separate sensor and switch sections for placed whole devices.
- Hide switch readings and direct controls from the device popup and automatically discovered control lists; explicitly assigned switch controls remain available.
- Visibility is saved with the whole-device marker, persists across reloads and movement, and never changes switch state, device registry or automations.
- Added regression tests for cancellation, persistence, re-enabling and independent assignments.

## v0.2.0-alpha.18 — Mobile arrangement, placement and climate controls (unpublished)

- Reorder Bridge panels and navigation tabs on narrow screens using Arrange mobile; preferences are local to the browser/dashboard.
- Tap another room in any placement tool to select that room first; choose a device and tap to place it.
- Show friendly entity names in normal views without raw entity ID subtitles.
- RGB input is committed without Enter, with debounced requests, inline RGB sliders and colour presets.
- Switches have direct on/off buttons in the device status popup. Placed whole devices expose verified registered switch and climate entities, with explicit individual assignments taking precedence.
- Climate control supports advertised fan, preset and swing modes; humidifier/dehumidifier entities support power, target humidity and available modes. No automatic commands.
- Add regression coverage for mobile layout arrangement, room selection, RGB input, registered switch and climate controls.

## v0.2.0-alpha.17 — Per-device sensor visibility (unpublished)

- Open a placed whole device and choose Configure sensors to show or hide individual sensor and binary sensor readings in its status popup.
- Save and cancel use guarded dashboard storage; preferences persist across reloads and marker movements. New sensors are visible by default.
- Read-only users see the configured readings; entity assignments, separate map markers, Home Assistant device/entity registry and automations are unaffected.
- Includes desktop and mobile regression tests for hiding, cancelling, saving, reopening and re-enabling readings.

## v0.2.0-alpha.16 — Restore live navigation (unpublished)

- Restore the desktop navigation rail and all eight mobile tabs while keeping the installed dashboard always live.
- Bridge retains the existing live plan and controls. Rooms and Lights provide dedicated views; Climate and Power filter actual mapped devices; Security and Systems show assigned read-only readings.
- Keep the Assistant tab visible but indicate it is not configured rather than presenting simulated commands.
- Map light shortcuts open Lights from Rooms, and device shortcuts open the appropriate controls; page changes never send a service command.
- Include direct marker editing from alpha.15; extend responsive navigation and marker-selection regression coverage.

## v0.2.0-alpha.15 — Direct marker editing (unpublished)

- Select a placed light, sensor, switch/heating or whole-device marker by tapping it in Move or Edit devices; drag to reposition with half-grid snapping.
- Select from the marker picker for a keyboard/touch-friendly alternative; Reposition allows moving to another floor or room.
- Cross-room movements transfer the selected NEXUS assignment, retain compatible power links and clear incompatible room links; duplicates are rejected.
- Remove from map preserves an entity's room assignment; Remove from room confirms and removes only that NEXUS assignment and its marker. Whole devices use their marker as their assignment.
- All changes are draft-only until Save configuration; Cancel restores the persisted map and assignments.
- Added transaction and responsive pointer regression tests.

## v0.2.0-alpha.14 — Always-live Home Assistant dashboard (unpublished)

- Remove manual lighting and switch/heating activation switches; explicitly mapped entities are immediately controllable when Home Assistant is connected.
- Keep the real floor plan and reported states visible while editing, with device commands disabled. Connection loss shows unavailable states rather than reverting to demo data.
- Clear pending, unsent adjustments on connection loss, editor entry, configuration changes and target selection; reconnection never sends commands automatically.
- Standalone preview remains simulated. No automatic assignment, service call on load, or permission changes.
- Keep configuration cogs in the same real room and lighting panels.

## v0.2.0-alpha.13 — Direct placement & whole-device inspection (unpublished)

- Place existing or globally unassigned light, sensor, switch and climate entities directly in a selected room; persist assignment and geometry together in the guarded layout save.
- Add a whole Home Assistant registered device with one H marker; inspect all its visible enabled readable entities without assigning each sensor individually.
- Tap sensor, contact, switch/thermostat, whole-device and demo light markers to open live status; live light markers retain their direct lighting-controls shortcut.
- Registry lookup is read-only and uses existing HA connection; a whole-device marker does not change HA areas or grant control permissions. Existing entity mappings are preserved.
- Added unit and responsive browser coverage for assignment and device statistics.

## v0.2.0-alpha.12 — Switches, smart plugs and heating (unpublished)

- Assign and place switch and climate entities; select their individual controls from the map.
- Independent explicit live-control opt-in for switches and thermostats, preserving light-only mode and read-only sensor monitoring.
- Optional power sensor link for smart plugs, reported HVAC modes and bounded single/range setpoints.
- Added configuration, geometry, service validation and desktop/mobile browser tests.

## v0.2.0-alpha.11 — Windows and live sensors (unpublished)

- Draw windows on room edges in the graphical editor; link assigned binary contact sensors to windows or doors.
- Assign and place read-only temperature, humidity, motion, contact and other sensor entities in rooms. Live sensor legends and marker states work even in demo lighting mode.
- Use reported open/closed/unavailable states for connected openings; preserve window geometry when removing a sensor.
- Guard sensor mappings and room deletion; validate coordinates; expand desktop and mobile regression tests.

## v0.2.0-alpha.10 — Interactive map and layout workbench (unpublished)

- Tap a light marker on 2D, 3D or exploded plans to select and focus its individual live lighting controls without changing device state.
- Accessible legend selection, selected-marker highlight and a return-to-map shortcut.
- Refined dark sci-fi layout editor with grouped tools, larger blueprint, grid guides, colour key and active-tool inspector; responsive phone layout.
- Added selection and desktop/mobile pointer regression tests.

## v0.2.0-alpha.9 — Live floor plan and light placement (unpublished)

- Place, reposition and remove individual assigned light markers in the layout editor.
- View reported brightness, RGB/white temperature and availability on 2D, 3D and exploded plans; unplaced lights contribute to room colour.
- Keep map navigation and editing read-only with respect to device services; remove stale markers with mapping changes.
- Added validation, persistence, live glow and responsive browser regression tests.

## v0.2.0-alpha.8 — Exploded house and stair links (unpublished)

- Room deletion requires named confirmation from either toolbar or numeric settings; cancel keeps the room.
- Optional exploded 3D house view aligns all floors to a shared grid, scale and rotation; detached buildings remain separate.
- Graphically place two linked stair landings on distinct house floors, with half-grid snapping, validated room-relative positions, and cancellation.
- Landing markers and destination floor buttons appear in the ordinary map; exploded view draws the connection between floors.
- Removing a room removes attached links only after confirmation; configuration Save/Cancel remains unchanged.
- No physical stair mesh, device positioning or live map illumination yet.

## v0.2.0-alpha.7 — Layout editor toolbar refinements

- Layout configuration opens from the floor-plan panel cog in dashboard Edit mode.
- New floor / building in the graphical toolbar automatically selects the new level; choose its type at the top of the editor.
- Delete the selected room directly from the toolbar. Rooms with assigned lights and the last room are protected; deleted rooms' attached marks are removed from the draft.
- Opening the editor from a specific floor selects that floor. Save and Cancel continue to use the guarded dashboard configuration transaction.

## v0.2.0-alpha.6 — Graphical layout editor (unpublished)

- Snap-to-grid pointer drawing, moving, rectangular resizing and orthogonal room outlines; redraw a selected room without changing its ID.
- Doorway and open-divider markers along room edges, rendered in both 2D and 3D, with validation and room-relative positioning.
- Local-only reference image tracing; no image data is saved to Home Assistant or sent to GitHub.
- Geometry validation rejects self-intersection, overlapping rooms, invalid marks and stale configuration saves; existing light mappings remain intact.
- Mobile-friendly graphical controls with numeric editing as a fallback. Exploded floors, stairs, device placement and live map visualisation remain future work.

## v0.2.0-alpha.5 — Configurable habitat foundation (unpublished)

- Dedicated dashboard layout editor: create, rename and remove floors, detached buildings and rectangular rooms; move rooms between levels and set grid coordinates.
- Stable room IDs preserve legacy lighting mappings when names change; deleting a room with assigned lights is blocked.
- 2D / 3D map toggle, level picker and all-level overview; map accessible on the Rooms page on phones.
- Configurable maps are simulated, with simple rectangular room shapes and low walls. The original demonstration retains its furniture.
- Layout saves are admin-only, conflict-checked and persistent in Home Assistant dashboard configuration.
- No personal floor-plan data is included. Free-form rooms, doors, open dividers, graphical dragging and a fully exploded 3D house are future work.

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
