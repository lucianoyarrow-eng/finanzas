// Pone en docs/sw.js una versión calculada del contenido de la app. Con --revisar solo comprueba.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const docs = path.join(__dirname, '../docs'), sw = path.join(docs, 'sw.js');
const archivos = fs.readdirSync(docs, { recursive: true }).filter((a) => fs.statSync(path.join(docs, a)).isFile()).sort();
const texto = fs.readFileSync(sw, 'utf8'), linea = /const VERSION = '.*';/;
const h = crypto.createHash('sha256');
for (const a of archivos) h.update(a).update(a === 'sw.js' ? texto.replace(linea, '') : fs.readFileSync(path.join(docs, a)));
const nuevo = texto.replace(linea, `const VERSION = '${h.digest('hex').slice(0, 10)}';`);
exports.alDia = nuevo === texto;
if (require.main === module) fs.writeFileSync(sw, nuevo);
