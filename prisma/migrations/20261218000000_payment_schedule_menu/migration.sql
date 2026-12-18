-- Registra en el catálogo técnico el menú Programación de pagos, ruta que
-- ya existe en el frontend y en el sidebar. Mantiene el fallback por roles de
-- MenuPermissionsService (el menú no se agrega solo a empresas existentes).
INSERT INTO "permission_menu_catalog" ("menu_code", "module_code", "path_pattern")
VALUES ('MENU_PURCHASES_PAYMENT_SCHEDULE', 'M8', '/purchases/payment-schedule')
ON CONFLICT ("menu_code") DO NOTHING;
