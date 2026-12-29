# NEXUS v0.1.0 test checklist

## Automated checks (executed)
- [x] Syntax validation of compiled JavaScript.
- [x] Simulation core: independent state, energy calculations, bounded sliders, scenes, command parser, read-only entity handling, thermostat limits.
- [x] Mocked component: custom element registration, all page templates, duplicate ID check, demo switch not invoking HA services.

## Manual checks pending
- [ ] Standalone demo: Chrome/Edge desktop, Firefox if used.
- [ ] Resize standalone demo to 390 × 844 and 360 × 800; no clipping or horizontal scrolling.
- [ ] Test bridge, room selector and LED preview; adjust brightness without jumps.
- [ ] Verify rotate/walls controls, camera selection and thermostat.
- [ ] All off / Cinema / Night / Focus scene updates.
- [ ] Text commands work; unknown commands do nothing.
- [ ] HA resource is served and NEXUS Test dashboard loads.
- [ ] Original dashboard remains usable.
- [ ] Android Companion app, portrait and landscape.
- [ ] iPhone Companion app, portrait and landscape.
- [ ] Optional real read-only entity monitor displays exact sensor states; unknown entities report Unavailable.
- [ ] Confirm no real device changes when using any demo control.
- [ ] Frontend performance and browser console review.
- [ ] Rollback in a test window if needed.

Report browser, model, orientation, console error text and steps to reproduce. Tests are not yet run on the reported HA OS version or physical phones; automated checks are not a substitute.
