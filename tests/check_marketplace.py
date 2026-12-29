from pathlib import Path
import json

root = Path(__file__).resolve().parents[1]
metadata = json.loads((root / "hacs.json").read_text())
assert metadata["name"] == "NEXUS Orbital"
assert metadata["filename"] == "nexus-dashboard.js"
assert metadata["homeassistant"] == "2026.11.0"
assert not metadata.get("zip_release")
assert not metadata.get("content_in_root")
script = root / "dist" / metadata["filename"]
assert script.is_file() and script.stat().st_size > 0
assert "customElements.define('nexus-dashboard'" in script.read_text()
assert "type: custom:nexus-dashboard" in (root / "dashboard.yaml").read_text()
assert (root / "README.md").is_file()
print("Marketplace repository layout and metadata checks passed.")
