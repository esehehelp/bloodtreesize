const {copyFileSync, writeFileSync} = require('node:fs');
for (const name of ['index.html', 'app.css']) copyFileSync('ui/' + name, 'dist/ui/' + name);
writeFileSync('dist/ui/package.json', '{"type":"module"}\n');
