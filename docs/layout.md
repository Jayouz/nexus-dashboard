# Habitat layout — development preview

NEXUS starts with the fictional four-room demonstration. Existing lights remain mapped using their original room IDs. The new layout appears on the Rooms tab and, on desktop, the Bridge. Switch between 2D and 3D, choose a level or All floors, and rotate or hide low walls in 3D. On smaller screens the initial selection is a single level. All floors shows separate floor/building diagrams; it does not yet draw an exploded 3D building.

## Configure your own layout

1. Open the dedicated NEXUS storage dashboard as an administrator.
2. Select **Edit dashboard**, open the Rooms tab (or the desktop Bridge), then use the **Edit layout** cog on the floor-plan panel.
3. Rename the existing rooms and level, or add floors/buildings with **New floor / building** in the graphical toolbar. The new level is selected immediately; choose Floor or Detached building using the Level type selector.
4. Select the editing level above the grid. Use **Draw room** and drag between opposite corners, or **Draw outline** and tap each right-angle corner in sequence. Select **Finish outline** to close the shape. L-shaped rooms and other simple orthogonal polygons are supported (no diagonal edges or holes).
5. Use **Move** to drag a room, or **Resize** and drag a rectangular room's lower-right corner. For irregular rooms, select the room and use **Redraw room**; the same ID and light assignments are retained. Use the settings below the grid for exact numeric coordinates, room names and level assignment. Select **Fit grid** if rooms are outside the current view; **Expand grid** gives more space.
6. Use **Doorway** or **Divider** and drag along an existing room edge. Yellow indicates a doorway; a dashed red line is a room divider without an extruded wall. Both render in 2D and 3D. A mark follows its owning room if moved. If resizing or redrawing would invalidate a mark, remove it first. Marks cannot overlap.
7. To trace a sketch, choose a PNG, JPEG or WebP image (up to 8 MB and 8192 pixels per dimension). The image fits the current grid at import and stays fixed in grid coordinates while you draw. It is only an editor-local reference; it is never saved, uploaded or included in the dashboard.

8. Use **Save configuration**. Invalid geometry, overlapping rooms, unassigned level references and stale dashboard edits are refused. Cancel discards draft changes. At least one room and one level are required.
9. Select a room cog to add or remove its lights. Select a room and use **Delete room** above the drawing grid (or the numeric room settings). Remove assigned lights before deleting a room; at least one room must remain. Deleting a room also deletes its attached doorway/divider marks in the draft. Cancel discards changes. Move or remove rooms before deleting their level. Renaming a room does not change its ID.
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

Optional `points` is an array of [x,y] offsets relative to the room bounding box. Optional `features` is a layout-level list of {room, kind, a, b} entries with endpoints relative to the owning room and kind door or divider. Older alpha versions do not understand these fields; back up the dashboard configuration before downgrading.

For the initial migration, use the dashboard editor instead of replacing the layout via YAML if you have existing light assignments. Renaming and moving preserve stable room IDs; manual removal or alteration of IDs can invalidate mappings. The visual editor can assign lights to existing custom rooms. Layout editing currently requires a dedicated storage dashboard; YAML users can configure layout manually.

## Limitations

This is the graphical layout development milestone. Room shapes use orthogonal grid polygons (4–32 vertices), with no curves, holes or diagonal walls; stairs, furniture editing, device placement, independent wall drawing and exploded 3D rendering are not implemented yet. The trace image has fit-to-grid placement only, rather than independent pan, scale or rotation. Floor maps reflect simulation rather than real lighting states. View and floor selection are session-only. Original demo furniture and scenes are illustrative only. No device command is sent by layout editing.
