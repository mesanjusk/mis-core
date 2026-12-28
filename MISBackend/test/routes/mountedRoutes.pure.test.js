// Every router index.js loads must exist and be mounted, and every route file
// must be used — so a removed feature cannot leave a stray half behind.
const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, '../../src');
const index = fs.readFileSync(path.join(srcDir, 'index.js'), 'utf8');

const imports = [...index.matchAll(/^const (?:\{ )?(\w+)[^\n]*= require\("(\.\/routes\/[^"]+)"\)/gm)];

test.each(imports.map((m) => [m[1], m[2]]))('%s is loaded and mounted', (name, file) => {
  expect(() => require.resolve(path.join(srcDir, file))).not.toThrow();
  expect(index).toMatch(new RegExp(`app\\.use\\([^\\n]*\\b${name}\\b`));
});

test('every route file is loaded by index.js or another router', () => {
  const loaded = imports.map((m) => path.basename(m[2], '.js'));
  const files = fs.readdirSync(path.join(srcDir, 'routes'))
    .filter((f) => f !== '__tests__')
    .map((f) => path.basename(f, '.js'));
  const nested = files.map((f) => {
    const file = path.join(srcDir, 'routes', `${f}.js`);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  }).join('\n');
  const used = (f) => loaded.includes(f) || index.includes(`require("./routes/${f}")`) || nested.includes(`require('./${f}')`) || nested.includes(`require("./${f}")`);
  expect(files.filter((f) => !used(f))).toEqual([]);
});
