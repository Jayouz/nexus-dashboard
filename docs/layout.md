# Habitat layout — development preview

NEXUS starts with the fictional four-room demonstration. Existing lights remain mapped using their original room IDs. The new layout appears on the Rooms tab and, on desktop, the Bridge. Switch between 2D and 3D, choose a level or All floors, and rotate or hide low walls in 3D. On smaller screens the initial selection is a single level. All floors shows separate floor/building diagrams; it does not yet draw an exploded 3D building.

## Configure your own layout

1. Open the dedicated NEXUS storage dashboard as an administrator.
2. Select **Edit dashboard** then **Edit layout**.
3. Rename the existing rooms and level, or add floors/buildings with **Add floor / building**. Choose the level type.
4. Select **Add room** on the desired level. Set a name, level and X/Y/width/depth in whole grid units. A new room starts beside existing rooms on the level; the map fits the occupied area automatically.
5. Use **Save configuration**. Invalid geometry, overlapping rooms, unassigned level references and stale dashboard edits are refused. Cancel discards draft changes. At least one room and one level are required.
6. Select a room cog to add or remove its lights. Remove assigned lights before deleting a room; move or remove its rooms before deleting a level. Renaming a room does not change its ID.
7. Select **Done**, open Rooms, and test both projections and floor selection. A new room starts with simulated lighting off. Real lighting still requires explicit live-mode opt-in.

The layout supports 16 levels and 64 rooms, with positive integer dimensions inside a 1000 × 1000 grid. The coordinate system is intentionally unitless, not a measured architectural drawing. Layout is saved in the dedicated dashboard card configuration, not browser-local storage. The example below is fictional; do not publish your actual house layout or entity IDs.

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

For the initial migration, use the dashboard editor instead of replacing the layout via YAML if you have existing light assignments. Renaming and moving preserve stable room IDs; manual removal or alteration of IDs can invalidate mappings. The visual editor can assign lights to existing custom rooms. Layout editing currently requires a dedicated storage dashboard; YAML users can configure layout manually.

## Limitations

This is the first layout development milestone. Rectangular rooms are edited through numeric fields; L-shaped polygons, dividers, doorways, stairs, device placement, drag-and-drop and exploded 3D rendering are not implemented yet. Floor maps reflect simulation rather than real lighting states. View and floor selection are session-only. Original demo furniture and scenes are illustrative only. No device command is sent by layout editing.
