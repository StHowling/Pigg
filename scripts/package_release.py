"""Package the static app without private data or development output."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root=Path(__file__).resolve().parents[1]
output=root/'release'/'lifelog-phase1-preview.zip'
output.parent.mkdir(exist_ok=True)
files=[root/name for name in ['.nojekyll','index.html','update.html','manifest.json','sw.js','icon.svg','icon-192.png','icon-512.png','README.md']]
for folder in ['css','js','schemas','examples']:
    files.extend(p for p in (root/folder).rglob('*') if p.is_file())
files.extend(root/'doc'/name for name in ['data-format.md','llm-workflow.md','validation-checklist.md','exercise-library.md','phase-i-progress.md'])
with ZipFile(output,'w',ZIP_DEFLATED) as archive:
    for path in sorted(files):archive.write(path,path.relative_to(root))
print(output)
