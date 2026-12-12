// Alinea la base de pruebas con los modelos de prisma/schema: crea los tipos
// enum y las columnas que falten. Es un parche de entorno (base desechable):
// no se ejecuta contra la base del sistema.
//
// Uso: node test/functional/support/alignTestSchema.cjs
// Requiere TEST_DATABASE_URL en el entorno.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const schemaDir = path.join(__dirname, '..', '..', '..', 'prisma', 'schema');
const scalarSQL = {
  String: 'TEXT',
  Int: 'INTEGER',
  BigInt: 'BIGINT',
  Float: 'DOUBLE PRECISION',
  Decimal: 'DECIMAL(65,30)',
  Boolean: 'BOOLEAN',
  DateTime: 'TIMESTAMP(3)',
  Json: 'JSONB',
};

function parseSchema() {
  const models = [];
  const enums = new Map();
  for (const file of fs.readdirSync(schemaDir)) {
    if (!file.endsWith('.prisma')) continue;
    const text = fs.readFileSync(path.join(schemaDir, file), 'utf8');

    const enumRe = /enum\s+(\w+)\s*\{([\s\S]*?)\n\}/g;
    let e;
    while ((e = enumRe.exec(text))) {
      const values = e[2]
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('//') && !l.startsWith('@@'));
      enums.set(e[1], values);
    }

    const modelRe = /model\s+(\w+)\s*\{([\s\S]*?)\n\}/g;
    let m;
    while ((m = modelRe.exec(text))) {
      const [, name, body] = m;
      const mapMatch = /@@map\("([^"]+)"\)/.exec(body);
      const table = mapMatch ? mapMatch[1] : name;
      const fields = [];
      for (const raw of body.split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
        const fm = /^(\w+)\s+([\w\[\]\?]+)/.exec(line);
        if (!fm) continue;
        const [, field, rawType] = fm;
        const type = rawType.replace(/[\[\]\?]/g, '');
        if (/@relation/.test(line) || /\[\]/.test(rawType)) continue;
        if (!scalarSQL[type] && !enums.has(type)) continue;
        const mapCol = /@map\("([^"]+)"\)/.exec(line);
        fields.push({ column: mapCol ? mapCol[1] : field, type });
      }
      models.push({ name, table, fields });
    }
  }
  return { models, enums };
}

(async () => {
  const { models, enums } = parseSchema();
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();

  // 1) Tipos enum declarados en el schema pero ausentes en la base.
  for (const [name, values] of enums) {
    const list = values.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ');
    await client.query(`DO $$ BEGIN
      CREATE TYPE "${name}" AS ENUM (${list});
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  }

  // 2) Columnas faltantes.
  const { rows } = await client.query(
    `select table_name, column_name from information_schema.columns where table_schema='public'`,
  );
  const existing = new Map();
  for (const r of rows) {
    if (!existing.has(r.table_name)) existing.set(r.table_name, new Set());
    existing.get(r.table_name).add(r.column_name);
  }

  const aplicados = [];
  for (const model of models) {
    const cols = existing.get(model.table);
    if (!cols) continue;
    for (const f of model.fields) {
      if (cols.has(f.column)) continue;
      const tipo = scalarSQL[f.type] ? scalarSQL[f.type] : `"${f.type}"`;
      await client.query(
        `ALTER TABLE "${model.table}" ADD COLUMN IF NOT EXISTS "${f.column}" ${tipo};`,
      );
      aplicados.push(`${model.table}.${f.column} ${tipo}`);
    }
  }

  console.log(`enums revisados: ${enums.size} | columnas agregadas: ${aplicados.length}`);
  for (const a of aplicados) console.log('  +', a);
  await client.end();
})();
