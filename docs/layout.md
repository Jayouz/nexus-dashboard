# Habitat layout — development preview

NEXUS starts with the fictional four-room demonstration. Existing lights remain mapped using their original room IDs. The new layout appears on the Rooms tab and, on desktop, the Bridge. Switch between 2D and 3D, choose a level or All floors, and rotate or hide low walls in 3D. On smaller screens the initial selection is a single level. All floors shows separate diagrams by default. Select **3D**, **All floors**, then **Exploded** to display house floors as a vertically separated stack. All floors share the same grid origin, scale and rotation; their order in the level list is bottom to top. Detached buildings remain separate. Rotation and wall visibility apply to the entire stack. Exploded is a view-only option, not a new saved layout.

## Configure your own layout

1. Open the dedicated NEXUS storage dashboard as an administrator.
2. Select **Edit dashboard**, open the Rooms tab (or the desktop Bridge), then use the **Edit layout** cog on the floor-plan panel.
3. Rename the existing rooms and level, or add floors/buildings with **New floor / building** in the graphical toolbar. The new level is selected immediately; choose Floor or Detached building using the Level type selector.
4. Select the editing level above the grid. Use **Draw room** and drag between opposite corners, or **Draw outline** and tap each right-angle corner in sequence. Select **Finish outline** to close the shape. L-shaped rooms and other simple orthogonal polygons are supported (no diagonal edges or holes).
5. Use **Move** to drag a room, or **Resize** and drag a rectangular room's lower-right corner. For irregular rooms, select the room and use **Redraw room**; the same ID and light assignments are retained. Use the settings below the grid for exact numeric coordinates, room names and level assignment. Select **Fit grid** if rooms are outside the current view; **Expand grid** gives more space.
6. Use **Doorway** or **Divider** and drag along an existing room edge. Yellow indicates a doorway; a dashed red line is a room divider without an extruded wall. Both render in 2D and 3D. A mark follows its owning room if moved. If resizing or redrawing would invalidate a mark, remove it first. Marks cannot overlap.
7. To trace a sketch, choose a PNG, JPEG or WebP image (up to 8 MB and 8192 pixels per dimension). The image fits the current grid at import and stays fixed in grid coordinates while you draw. It is only an editor-local reference; it is never saved, uploaded or included in the dashboard.

8. Use **Save configuration**. Invalid geometry, overlapping rooms, unassigned level references and stale dashboard edits are refused. Cancel discards draft changes. At least one room and one level are required.
9. Select a room cog to add or remove its lights. Select a room and use **Delete room** above the drawing grid (or the numeric room settings). Remove assigned lights before deleting a room; at least one room must remain. The confirmation names the room and counts attached doorway/divider marks and stair connections that would be deleted. Choose **Keep room** to return without deleting, or **Confirm delete** to remove the room and its attached marks/connections from the draft. Cancel configuration discards draft changes. Move or remove rooms before deleting their level. Renaming a room does not change its ID.
10. Select **Done**, open Rooms, and test both projections and floor selection. A new room starts with simulated lighting off. Real lighting still requires explicit live-mode opt-in.

The layout supports 16 levels, 64 rooms, and 256 doorway/divider marks, with positive integer dimensions inside a 1000 × 1000 grid. The coordinate system is intentionally unitless, not a measured architectural drawing. Layout is saved in the dedicated dashboard card configuration, not browser-local storage. The example below is fictional; do not publish your actual house layout or entity IDs.

```yaml
type: custom:nexus-dashboard
layout:
  version: 1
  levels:
    - id: floor-1
      name: Ground floor
      kind: floor
    - id: floor-2
      name: Studio
      kind: building
  rooms:
    - id: room-1
      name: Lounge
      level: floor-1
      x: 0
      y: 0
      w: 6
      h: 4
    - id: room-2
      name: Workspace
      level: floor-2
      x: 0
      y: 0
      w: 4
      h: 4
lights:
  room-1: light.example_lamp
```

Optional `points` is an array of [x,y] offsets relative to the room bounding box. Optional `features` is a layout-level list of {room, kind, a, b} entries with endpoints relative to the owning room and kind door, window or divider. Optional layout-level `stairs` contains {from, to}, each with room, x and y relative to that room. Older alpha versions do not understand these fields; back up the dashboard configuration before downgrading.

For the initial migration, use the dashboard editor instead of replacing the layout via YAML if you have existing light assignments. Renaming and moving preserve stable room IDs; manual removal or alteration of IDs can invalidate mappings. The visual editor can assign lights to existing custom rooms. Layout editing currently requires a dedicated storage dashboard; YAML users can configure layout manually.

## Stair connections

In Edit layout, select **Stairs**, tap a landing point inside a room, select a different house floor, and tap its destination landing. Use **Cancel stair connection** to discard an unfinished link. The first and second points can be on nonadjacent floors; the level list determines which direction is up. Landings snap to half-grid units so small rooms have usable interior points. Both points must be inside rooms on distinct house floors; detached buildings cannot be linked. Stair connections are markers and links, not architectural stair meshes.

In the standard 2D/3D views an arrow shows each landing and a **Stairs → [floor name]** button switches directly to the destination floor. In Exploded mode, a dashed green line connects the two landings. Stair links are room-relative, so moving a room moves its landing; if resizing or redrawing makes a landing invalid, remove the connection before changing the room. Remove links from the Stair connections list. Up to 128 links are supported.

## Layout workbench

The editor retains the NEXUS dark theme. Tools are grouped into Geometry, Connections and Devices, with a larger blueprint, colour key and active-tool inspector. The inspector stacks above the drawing on narrower screens. Numerical room settings and trace-image controls remain available.

## Individual light markers and live illumination

Assign lights with the room cog or directly in the layout editor. Open Edit dashboard → Edit layout, select a floor and room, choose **Place light**, select an assigned light and tap inside the room. Tap again to reposition it; **Remove marker** only removes its map position, not its assignment. Save configuration to persist the changes. Each marker uses half-grid, room-local coordinates, follows room movement, and must stay inside its room; remove or reposition a marker before shrinking/redrawing a room that would exclude it. The optional layout-level `markers` list contains {room, entity_id, x, y} entries. Removing a light assignment removes its marker. Up to 512 markers are supported.

The installed dashboard always shows a live floor plan beside the existing controls. Select a numbered marker on the map or a light in its legend to focus the matching individual controls. This cancels unsent adjustments to the previous selection; selection itself never sends a device command. Use the legend for keyboard access, unplaced lights or closely overlapping markers. Use View floor plan to return to the map. 2D, 3D, exploded floors and detached buildings use the same markers. The numbered legend lists each assigned light, including unplaced lights, with reported on/off, dimming percentage or unavailable status. The room uses a brightness-weighted blend of its on lights, plus local halos for placed lights. White temperature is approximated in RGB; on/off-only devices use neutral white with an indicative intensity. This is not a physical lighting simulation, and does not predict a service call or send any commands from the map. Demo remains simulated.

## Windows and read-only sensors

Choose **Window** and drag along an existing room edge. Windows use the same room-local geometry as doors, cannot overlap other openings, and follow room movement. Open the room configuration cog and assign a sensor first. In Edit layout → Openings and dividers, select a compatible assigned contact sensor for the window or door. Save configuration. A linked opening uses amber/O for open, teal/C for closed and dashed grey/? for unavailable. Unlinked windows are blue. Only binary sensors with a recognised contact device class are offered. Removing a link or sensor assignment leaves the window geometry intact.

The room cog also supports generic `sensor.*` and `binary_sensor.*` entities. Temperature, humidity and other numeric values retain the reported units; motion, occupancy and presence display Detected/Clear; recognised contacts display Open/Closed. Choose **Place sensor** and tap inside the room to place or move an optional S-numbered marker. The legend shows all assigned sensors, including those without markers. Live readings appear on the installed floor plan; the sensor path never sends commands. Unknown, missing or disconnected sensors are unavailable, not closed. Room deletion requires unassigning sensors first. The optional card-level `sensors` mapping uses arrays per room; layout-level `sensor_markers` stores room-local positions; a window or door feature can have an optional `sensor` binary entity ID.

## Switches, smart plugs and heating

Use the room configuration cog to add `switch.*` and `climate.*` entities, then **Place switch / heating** to position a D-numbered marker. A marker or its legend entry selects the device without sending a command. Its live state is readable and explicitly assigned devices are directly controllable when connected; edit mode and connection loss disable all device commands. No switch is inferred or assigned automatically. Room-wide lighting controls never target switches.

Assign a plug power sensor to the same room, then select it in the switch's Power sensor field. The reported value is read-only; unavailable readings are not interpreted as zero. Thermostats show reported temperature, operating state, advertised HVAC modes and single or dual target temperature when the device reports the capability, bounds and step. Temperature changes send the supported setpoint without changing mode; off or unsupported setpoint controls remain disabled. Each command uses the currently selected assigned entity only, and reported state is updated independently. The card-level `devices` and `device_power` mappings and layout-level `device_markers` are optional. Removing an assignment prunes its marker and power link.

## Limitations

This is the graphical layout development milestone. Room shapes use orthogonal grid polygons (4–32 vertices), with no curves, holes or diagonal walls; physical 3D stair meshes, furniture editing and independent wall drawing are not implemented yet. The trace image has fit-to-grid placement only, rather than independent pan, scale or rotation. Demo maps reflect simulation; live maps use reported light state and illustrative, not measured, illumination. View and floor selection are session-only. Original demo furniture and scenes are illustrative only. No device command is sent by layout editing.


### Direct assignment and whole devices (alpha.13)

In dashboard Edit mode, open the floor plan cog and select a room. **Place light**, **Place sensor** and **Place switch / heating** now list the room's existing assignments and entities not assigned to any NEXUS room. Selecting an unassigned entity and tapping inside the selected room assigns it and creates its marker in the same draft. Save configuration to retain both, or Cancel to discard both. An entity already assigned elsewhere can still be deliberately shared via the original room configuration.

Use **Place whole device** to select a device from Home Assistant's device registry, and tap inside a room to place its H marker. The entire device is associated with that room; removing that marker removes its NEXUS assignment, not the HA device. Device membership is resolved using registry IDs and is not inferred by name. Disabled/hidden registry entities and entities absent from the current user's state collection are excluded. Live status is read-only and updates from reported states; devices that are unavailable or missing are not treated as active. No HA area, entity registry or device registry changes are made.

Outside Edit mode, tap an H marker, sensor marker, contact icon, standalone preview light marker or switch/heating marker to open the Device status dialog. Accessible list entries provide alternatives to canvas taps. Live light markers continue to open the lighting controls directly. When supported entities are already explicitly assigned to the room, the dialog offers a shortcut to their existing controls. Whole-device assignment alone never enables or authorizes commands. To control an individual entity, assign it using the existing entity tools. The installed dashboard requires no separate activation switch.


## Move and remove placed devices (alpha.15)

Open Edit dashboard → the floor-plan cog. Choose **Move** or **Edit devices**, then tap a marker to select it. Its position is highlighted, and the selected-device inspector identifies the entity and room. Drag it inside a room to move it; half-grid snapping and room-boundary validation apply. Choose **Reposition**, select another floor if necessary, then tap inside the destination room. The Device marker dropdown is an alternative when markers overlap or for keyboard operation. Leaving the room blank or placing on an invalid border does not change the saved position.

Moving a marker into another room transfers just the selected entity's NEXUS room assignment; a duplicate destination marker is rejected. Power links are retained if compatible with the destination room, while window/contact links and power links incompatible with the new room are cleared. For a registered whole device, its marker and room assignment move together without moving any separately assigned individual entities or changing Home Assistant areas.

**Remove from map** removes the selected entity's marker but retains its assignment, so it can still be controlled or inspected in the room list. **Remove from room** asks for confirmation and removes the selected assignment and marker; it does not delete the entity or device from Home Assistant. Whole devices use a single combined assignment/marker, so only Remove from room appears for them. Save configuration to persist these draft edits. Cancel discards the whole draft without sending any device commands.

### Configure readings for a whole device (alpha.17)

Open a placed whole device on the floor plan and choose **Configure sensors** as a dashboard administrator. Check the sensor and binary sensor entities to show and uncheck unnecessary readings, then save configuration (or Cancel to discard). Newly registered sensors are visible by default. The dashboard stores hidden sensor IDs with each whole-device marker; moving the marker preserves the settings. The preferences affect the whole-device status popup and related grouped readings in that room, not individual sensor markers, assignments, controls, registry settings or automations. Other users of the dashboard see the same configured readings.

### Placement and whole-device controls (alpha.18)

In a placement tool, tapping a different room selects it without placing anything. Choose an entity and tap inside the selected room to place the marker. Whole-device markers now expose registered, enabled switch and climate/humidifier members as controls in the assigned room, unless an individual entity is explicitly assigned elsewhere. The marker does not modify HA areas or registry data.

### Switch visibility (alpha.19)

Open a whole-device marker and choose **Configure sensors**. The separate Switches section controls which registered switch members appear in the device popup and automatically discovered controls. Uncheck to hide and save, or recheck to restore. Independently assigned switches remain available in their own controls. Existing sensor preferences are preserved. This changes display preferences only, not switch power or Home Assistant configuration.

### Device controls and layout usability (alpha.20)

The floor plan cog is always visible to eligible administrators. Opening it enters edit mode; use Done after saving or cancelling. Search above the placement dropdown to narrow assigned and unassigned entity/device names. Tap the room first, select the matching result, and tap to place. Whole-device status contains supported climate and dehumidifier controls before readings. Configure sensors includes per-entity power protection; the device panel's Power protection cog manages all assigned controls. Protection is persisted independently of marker visibility and blocks NEXUS power commands, including climate HVAC off, across this dashboard. It is not a Home Assistant permission.

### Alpha.21 device picker and symbols

Click the placement field or chevron to open the combined searchable list. Type to filter friendly names, model or entity IDs, then select an assigned or unassigned result. Arrow keys and Enter work on keyboards. Device symbols are inferred from Home Assistant's reported domain, device class, climate capabilities and registry associations; unclassified devices use a generic symbol. Marker numbers and availability colours are retained.

### Alpha.22 personalisation

Open Settings → Shared dashboard configuration → Device names & icons to customise an assigned entity or placed whole device. Select Automatic to restore inferred icons; leave display name blank to restore the original name. Cosmetic overrides are shared in this dedicated dashboard's storage configuration and follow the stable entity/registry ID, independently of room location. Settings also provides direct access to the floor plan editor and power protection. No device commands or registry edits are sent.
