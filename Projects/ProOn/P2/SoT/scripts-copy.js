// Web build: copies www/ to dist-web/ (static site, ready to host)
const fs = require('fs');
fs.rmSync('dist-web', { recursive: true, force: true });
fs.cpSync('www', 'dist-web', { recursive: true });
console.log('Web build ready in dist-web/');
