# Especificación de Seguridad — Sede Café (Inventario y Pedidos Internos)

## 1. Invariantes de Datos
1. **Aislamiento de PII**: El correo electrónico (`email`) vive exclusivamente en `/users_private/{userId}` y solo es legible por el propietario (`request.auth.uid == userId`) o personal autorizado de Almacén.
2. **Prevención de Auto-Promoción de Rol**: Un empleado recién autenticado solo puede crear su perfil público con `role == 'empleado'` y no puede modificar su propio `role` ni escribir en `/warehouse_staff/{userId}`.
3. **Catálogo Maestro Único**: Solo el personal de Almacén (`isWarehouseStaff()`) puede crear o actualizar registros en `/products/{productId}` (incluyendo `stock` y `minStock`). Los registros no se eliminan (`allow delete: if false`).
4. **Propiedad de Solicitudes**: Un empleado solo puede crear pedidos (`/orders/{orderId}`) con `requesterUid == request.auth.uid`, estado inicial `'Pendiente'` y `createdAt == request.time`.
5. **Transiciones de Estado y Bloqueo Terminal**: Solo Almacén puede cambiar el estado de un pedido (`Pendiente -> En proceso | Atendido | Rechazado`, `En proceso -> Atendido | Rechazado`). Una vez alcanzado `'Atendido'` o `'Rechazado'`, el pedido queda bloqueado ante nuevas transiciones.
6. **Bitácora Inmutable y Sincronía Atómica**: Toda entrada en `/orders/{orderId}/audit_logs/{logId}` es append-only (`update` y `delete` prohibidos) y exige mediante `getAfter()` que el pedido padre haya sido actualizado atómicamente al mismo `toStatus` y `request.time`.
7. **Consultas Seguras (`allow list`)**: Ninguna regla `allow list` usa `if isSignedIn();` ni ejecuta `get()`/`exists()` por documento. Los pedidos e ítems solo se listan filtrados por `requesterUid == request.auth.uid` o por el administrador de almacén verificado.

## 2. "Dirty Dozen" Payloads Adversarios (Deben retornar PERMISSION_DENIED)
1. **Auto-promoción en perfil**: `create /users_public/emp1` con `{ uid: "emp1", role: "almacen", ... }` por usuario no almacén.
2. **Cambio de rol en update**: `update /users_public/emp1` cambiando `role` de `"empleado"` a `"almacen"` por el mismo empleado.
3. **Inyección en `warehouse_staff`**: `create /warehouse_staff/emp1` por un empleado intentando otorgarse permisos de almacén.
4. **Fuga de PII entre empleados**: `get /users_private/emp2` ejecutado por `emp1`.
5. **Manipulación de inventario por empleado**: `update /products/prod1` cambiando `stock` por un usuario con perfil `empleado`.
6. **Shadow field en producto**: `create /products/prod1` por almacén incluyendo un campo fantasma `adminBypass: true`.
7. **Suplantación de solicitante**: `create /orders/ord1` por `emp1` con `requesterUid: "emp2"`.
8. **Salto de estado al crear pedido**: `create /orders/ord1` por `emp1` con `status: "Atendido"`.
9. **Reapertura de pedido terminal**: `update /orders/ord1` pasando de `status: "Atendido"` a `status: "Pendiente"`.
10. **Falsificación de bitácora sin actualizar pedido**: `create /orders/ord1/audit_logs/log1` con `toStatus: "Atendido"` sin actualizar `/orders/ord1` en la misma transacción.
11. **Modificación o borrado de bitácora**: `update` o `delete` sobre `/orders/ord1/audit_logs/log1`.
12. **ID Poisoning (>128 chars o caracteres inválidos)**: `create /products/<200-char-invalid-id>` o `get /orders/bad$id`.
