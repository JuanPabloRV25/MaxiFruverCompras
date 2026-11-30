import express from 'express';
import pg from 'pg';
import { fileURLToPath } from 'node:url';

const app = express();
const pool = new pg.Pool({ max: 4, connectionTimeoutMillis: 3000 });
const publicDirectory = fileURLToPath(new URL('./public/', import.meta.url));
const measures = new Set(['kilos', 'canastillas', 'bultos']);
const quantityPattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/;
const pricePattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;

class InvalidRequest extends Error {}

app.disable('x-powered-by');
app.use('/api', express.json({ limit: '512kb' }));
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

function checkDate(value) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new InvalidRequest('Elige una fecha válida.');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(value)) {
    throw new InvalidRequest('Elige una fecha válida.');
  }
  return value;
}

function checkPurchases(purchases) {
  if (!Array.isArray(purchases)) {
    throw new InvalidRequest('Envía los renglones de compra de la planilla.');
  }
  const products = new Set();
  for (const row of purchases) {
    if (!row || !Number.isInteger(row.productoId) || row.productoId < 1
        || row.productoId > 2147483647 || products.has(row.productoId)) {
      throw new InvalidRequest('Cada producto de la planilla debe tener un identificador válido y único.');
    }
    if (typeof row.cantidad !== 'string' || !quantityPattern.test(row.cantidad)
        || !/[1-9]/.test(row.cantidad) || !measures.has(row.medida)
        || typeof row.precioUnitario !== 'string' || !pricePattern.test(row.precioUnitario)) {
      throw new InvalidRequest('Revisa la cantidad, la medida y el precio de cada compra.');
    }
    products.add(row.productoId);
  }
  return purchases;
}

async function readPurchases(database, date) {
  const { rows } = await database.query(`
    SELECT c.producto_id AS "productoId", c.cantidad::text, c.medida,
      c.precio_unitario::text AS "precioUnitario",
      (c.cantidad * c.precio_unitario)::text AS total,
      sum(c.cantidad * c.precio_unitario) OVER ()::text AS "granTotal"
    FROM planillas p JOIN compras c ON c.planilla_id = p.id
    WHERE p.fecha = $1::date
    ORDER BY c.producto_id`, [date]);

  return {
    fecha: date,
    compras: rows.map(({ granTotal, ...row }) => row),
    granTotal: rows[0]?.granTotal ?? '0',
  };
}

app.get('/api/planillas/:fecha', async (request, response) => {
  const date = checkDate(request.params.fecha);
  const [catalog, sheet] = await Promise.all([
    pool.query('SELECT id, nombre FROM productos ORDER BY nombre, id'),
    readPurchases(pool, date),
  ]);
  response.json({ ...sheet, productos: catalog.rows });
});

app.put('/api/planillas/:fecha', async (request, response) => {
  const date = checkDate(request.params.fecha);
  const purchases = checkPurchases(request.body?.compras);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (purchases.length === 0) {
      await client.query('DELETE FROM planillas WHERE fecha = $1::date', [date]);
    } else {
      const sheet = await client.query(`
        INSERT INTO planillas (fecha) VALUES ($1::date)
        ON CONFLICT (fecha) DO UPDATE SET fecha = EXCLUDED.fecha
        RETURNING id`, [date]);

      const sheetId = sheet.rows[0].id;
      await client.query('DELETE FROM compras WHERE planilla_id = $1', [sheetId]);
      await client.query(`
        INSERT INTO compras (planilla_id, producto_id, cantidad, medida, precio_unitario)
        SELECT $1, entrada."productoId", entrada.cantidad, entrada.medida, entrada."precioUnitario"
        FROM jsonb_to_recordset($2::jsonb) AS entrada(
          "productoId" integer, cantidad numeric, medida text, "precioUnitario" numeric
        )`, [sheetId, JSON.stringify(purchases)]);
    }
    const saved = await readPurchases(client, date);
    await client.query('COMMIT');
    response.json(saved);
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23503') {
      throw new InvalidRequest('La planilla contiene un producto que ya no está en el catálogo.');
    }
    throw error;
  } finally {
    client.release();
  }
});

app.get('/api/historial', async (request, response) => {
  const { anio, mes } = request.query;
  if (typeof anio !== 'string' || !/^(?!0000)\d{4}$/.test(anio)
      || typeof mes !== 'string' || !/^(?:0?[1-9]|1[0-2])$/.test(mes)) {
    throw new InvalidRequest('Elige un año y un mes válidos.');
  }
  const first = `${anio}-${mes.padStart(2, '0')}-01`;
  const { rows } = await pool.query(`
    SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha
    FROM planillas
    WHERE fecha >= $1::date AND fecha < $1::date + interval '1 month'
    ORDER BY fecha DESC`, [first]);
  response.json({ fechas: rows.map((row) => row.fecha) });
});

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'Esta operación no está disponible.' });
});
app.use(express.static(publicDirectory));
app.use((error, _request, response, _next) => {
  if (error instanceof InvalidRequest) {
    return response.status(400).json({ error: error.message });
  }
  if (error.status === 400 || error.status === 413) {
    return response.status(error.status).json({ error: 'El contenido de la solicitud no es válido.' });
  }
  console.error('Error en MaxiCompras:', error.message);
  return response.status(500).json({ error: 'No se pudo completar la operación. Intenta de nuevo.' });
});

pool.on('error', (error) => console.error('PostgreSQL:', error.message));

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '8080');

try {
  await pool.query('SELECT 1 FROM planillas LIMIT 1');
  const server = app.listen(port, host, () => {
    console.log(`MaxiCompras en http://127.0.0.1:${port}`);
  });
  server.on('error', (error) => {
    console.error('No se pudo abrir el servidor:', error.message);
    process.exitCode = 1;
    void pool.end();
  });
} catch (error) {
  console.error('No se pudo iniciar MaxiCompras. Comprueba PostgreSQL y el esquema.', error.message);
  process.exitCode = 1;
  await pool.end();
}
