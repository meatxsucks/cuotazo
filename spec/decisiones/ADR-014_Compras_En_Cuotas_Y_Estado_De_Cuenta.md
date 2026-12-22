# ADR-014 — Compras en cuotas: compra estable, cronograma y estado de cuenta como foto

**Estado:** propuesta · **Fecha:** 2026-12-22 · **Modifica:** ADR-013 (declaración de cuotas), ADR-009 (estimación de tarjetas)

## Contexto

- Un banco informa las compras sin facturar con el monto total y sin número de cuotas. Al facturar, la glosa pierde el
  sufijo del tipo de compra, el monto pasa a ser la cuota y el id generado por hash cambia.
- Resultado: el gasto del mes cuenta la compra completa, luego cero y luego la cuota; la próxima tarjeta se sobreestima;
  la deuda en cuotas no incluye la compra hasta facturarla; las correcciones de categoría quedan huérfanas.
- Declarar cuotas a mano en Categorizar mezcla dos tareas y depende de que la persona recuerde el plan.
- Las compras "en cuotas comercio" traen una fila hermana de impuesto de timbres (DL 3475) y su primer estado de cuenta las
  informa como cuota 0/N sin cobro; las "cuotas precio contado" no traen impuesto y se cobran desde la cuota 1. La
  proporción del impuesto crece con el número de cuotas hasta un tope.
- Las reglas propias de cada banco y tarjeta viven en `reglas/bancos/*.yaml` (capa semántica), con su fuente y estado.

## Decisión

1. **Compra estable** (`dw.compra`, persistente): id asignado al verla por primera vez; `dw.compra_movimiento` vincula la
   fila provisional, las cuotas facturadas y el impuesto. Vínculo: banco, producto, comercio sin sufijo, ±3 días, monto
   igual o igual al total de la compra.
2. **Cuotas sin preguntar**: tipo y N desde el sufijo de la glosa; si no, desde la proporción del impuesto (bandas en
   `reglas/bancos`); `cuotas_fuente` y `confianza` explícitas. Con impuesto, la compra es diferida y no suma a la próxima
   tarjeta. El banco confirma N en el estado siguiente.
3. **Cronograma** (`dw.compra_cuota`): una fila por cuota con período de cobro y fuente (banco o estimada).
   - Gasto del mes: cuota k imputada a la fecha de compra + (k−1) meses, la misma regla antes y después de facturar; más
     una línea informativa de compras nuevas en cuotas por su total.
   - Próxima tarjeta: cuotas del cronograma del próximo período + contado e impuestos sin facturar + saldo vencido.
   - Deuda en cuotas: cuotas del cronograma posteriores al último estado.
4. **Estado de cuenta como foto**: `dw.estado_cuenta` y sus líneas, solo inserción al cerrar el período; una diferencia
   posterior del banco crea una revisión y una alerta de conciliación. La estimación de cada corrida se guarda; al facturar
   se muestra estimado, facturado y la explicación de la diferencia.
5. En Neon, la declaración de cuotas pasa a ser un ajuste por compra (solo para confianza baja o error), fuera de
   Categorizar; `movimiento_categorizado` deja de modificar montos.

## Opciones consideradas

| Opción | Veredicto |
|---|---|
| Declaración manual por movimiento (ADR-013) | Reemplazada: pide un dato que el banco ya insinúa y se pierde al cambiar el id |
| Gasto por compra completa | Descartada: rompe topes y no calza con lo que se paga; queda como línea informativa |
| Deducir desde la proyección de cuotas de la cabecera del estado | Descartada para estimar: está congelada en la facturación; se usa como verificación |
| Monto por facturar del portal | Descartada (ADR-009) |
| Cambiar el esquema de `movimiento_id` | Descartada: deja huérfanas las correcciones existentes; la compra estable resuelve el vínculo |
| Estimar en Neon | Descartada: la compra debe sobrevivir a la republicación |

## Consecuencias

- La estimación ya no baja al facturar salvo error de inferencia, y ese error se muestra como diferencia conciliada.
- Cambia una vez la imputación de las compras ya facturadas como cuota 0/N.
- Las bandas del impuesto se recalibran con cada estado facturado; en el tope N es ambiguo y queda con confianza baja.
- Depende de los sufijos de glosa del banco; uno desconocido cae a contado con aviso.
- Hay que migrar `cuota_declarada` y los ítems del plan de origen compra a `compra_id`.

## Validación pendiente

- Con los primeros estados de cuenta posteriores a la propuesta: las compras "cuota comercio" aparecen como 0/N y solo se
  cobra su impuesto; las "N cuotas precio contado" aparecen como 1/N.
