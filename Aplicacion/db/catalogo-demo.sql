INSERT INTO productos (nombre)
VALUES ('Papa pastusa'), ('Tomate'), ('Cebolla')
ON CONFLICT (nombre) DO NOTHING;
