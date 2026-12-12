// Elimina empresas de prueba residuales creadas por las suites funcionales
// ("Empresa Functional %") y sus datos, respetando las FK por pasadas.
//
// Uso: node test/functional/support/purgeTestCompanies.cjs
require('dotenv').config();
const { Client } = require('pg');

(async () => {
  const client = new Client({
    connectionString:
      process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL,
  });
  await client.connect();

  const { rows: empresas } = await client.query(
    `select id, legal_name from companies where legal_name like 'Empresa Functional %'`,
  );
  console.log('empresas de prueba encontradas:', empresas.length);

  const { rows: cols } = await client.query(
    `select table_name from information_schema.columns
     where column_name='company_id' and table_schema='public'`,
  );
  const tablas = cols.map((c) => c.table_name).filter((t) => t !== 'companies');

  let total = 0;
  for (const empresa of empresas) {
    for (let pasada = 0; pasada < 6; pasada += 1) {
      let borrados = 0;
      for (const tabla of tablas) {
        try {
          const res = await client.query(
            `delete from "${tabla}" where company_id = $1`,
            [empresa.id],
          );
          borrados += res.rowCount ?? 0;
        } catch {
          // FK pendiente: se reintenta en la pasada siguiente.
        }
      }
      if (borrados === 0) break;
    }
    try {
      await client.query(`delete from company_roles where company_id = $1`, [
        empresa.id,
      ]);
      const res = await client.query(`delete from companies where id = $1`, [
        empresa.id,
      ]);
      total += res.rowCount ?? 0;
    } catch (err) {
      console.log('no se pudo borrar', empresa.id, err.message);
    }
  }

  console.log('empresas eliminadas:', total);
  await client.end();
})();
