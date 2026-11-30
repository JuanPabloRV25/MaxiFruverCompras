BEGIN;

CREATE TABLE IF NOT EXISTS productos (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre text NOT NULL UNIQUE CHECK (btrim(nombre) <> '')
);

CREATE TABLE IF NOT EXISTS planillas (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha date NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS compras (
    planilla_id bigint NOT NULL REFERENCES planillas (id) ON DELETE CASCADE,
    producto_id integer NOT NULL REFERENCES productos (id),
    cantidad numeric(15, 3) NOT NULL CHECK (cantidad > 0 AND cantidad <> 'NaN'::numeric),
    medida text NOT NULL CHECK (medida IN ('kilos', 'canastillas', 'bultos')),
    precio_unitario numeric(14, 2) NOT NULL CHECK (precio_unitario >= 0 AND precio_unitario <> 'NaN'::numeric),
    PRIMARY KEY (planilla_id, producto_id)
);

COMMIT;
