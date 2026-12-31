from pathlib import Path
import json
p=Path(__file__).resolve().parent
bundle=(p/'src/core.js').read_text()+'\n'+(p/'src/live.js').read_text()+'\n'+(p/'src/config.js').read_text()+'\nconst NEXUS_STYLE='+json.dumps((p/'src/style.css').read_text())+';\n'+(p/'src/card.js').read_text()
(p/'dist/nexus-dashboard.js').write_text(bundle)
(p/'demo/index.html').write_text('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NEXUS Demo</title><style>html{background:#070e16}body{margin:0 auto;padding:12px;max-width:1440px}@media(max-width:650px){body{padding:0}}</style></head><body><nexus-dashboard></nexus-dashboard><script>'+bundle.replace('</script','<\\/script')+'</script></body></html>')
