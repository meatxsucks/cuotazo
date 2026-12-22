# Reglas de negocio por banco

Capa semántica de cada banco: qué productos entrega, cómo factura la tarjeta, qué estados tiene un movimiento, qué
cambia al facturar y cómo leer el tipo de compra y sus cuotas. Hoy solo documenta y se valida; el normalizador la
leerá en la fase de compras en cuotas (ADR-014). Mientras tanto, el comportamiento lo define el código.

| Archivo | Contenido |
|---|---|
| `comun.yaml` | Política de doble conteo de la carga, emparejamiento provisional → definitivo, orden de inferencia de cuotas |
| `santander.yaml` | Productos, facturación, estados, tipos de compra por sufijo y bandas del impuesto DL 3475 |
| `falabella.yaml` | Productos, facturación de CMR, estados y cambios de id al facturar |
| `bci.yaml` | Cuentas y líneas; sin tarjeta de crédito |
| `esquema.json` | JSON Schema que valida los cuatro archivos |

## Cómo se edita

1. Cambiar el YAML del banco. Cada regla lleva:
   - `fuente`: `codigo` (lo hace hoy el extractor o el normalizador), `medido` (observado en datos reales) o
     `supuesto` (hipótesis sin datos).
   - `estado`: `vigente` o `por_validar`. Una regla `por_validar` no debe mover cifras sin un aviso visible.
   - Opcionales: `confianza` (`alta`, `media`, `baja`), `casos` (cuántos casos la respaldan; `null` si no se contó) y
     `nota`.
2. Al validar una regla con un estado de cuenta, subir `casos`, ajustar `confianza` y pasarla a `vigente`.
3. Correr la prueba:

   ```sh
   python3 scripts/test_reglas_bancos.py
   ```

   Verifica el esquema, que las bandas del impuesto no se solapen (con su tolerancia) y que no haya números de
   tarjeta, RUT ni montos. Usa PyYAML; si el intérprete no lo tiene, lo informa y sale con código 2.
4. Registrar el cambio en `spec/CHANGELOG.md`.

Reglas de contenido: el repo es público. Nada de RUT, números ni terminaciones de tarjetas o cuentas, montos ni
comercios reales. Los porcentajes y los días sí van.

## Glosario

| Término | Significado |
|---|---|
| Pendiente | Autorización aún no contabilizada por el banco. Provisional. |
| No facturado | Compra contabilizada que todavía no entra a un estado de cuenta ("por facturar"). Provisional: se reemplaza en cada corrida. |
| Facturado | Movimiento de un estado de cuenta ya cerrado. Definitivo: es la foto que se paga. |
| Contable | Movimiento de una cuenta (corriente, vista, Prima). Definitivo. |
| Cuota k/N | Cuota k de una compra en N cuotas. |
| Cuota 0/N | El primer estado informa la compra sin cobrarla; la cuota 1 llega en el estado siguiente. |
| Cuota diferida | Compra en cuotas cuyo primer cobro cae un estado después (se ve como 0/N). |
| Impuesto DL 3475 | Impuesto de timbres y estampillas sobre operaciones de crédito. En compras en cuotas aparece como fila hermana y se cobra al contado en el primer estado; su porcentaje crece con el plazo hasta un tope, por eso sirve para inferir N. |
| Fecha de cierre (facturación) | Día en que el banco corta el período y emite el estado de cuenta. |
| Vencimiento | Último día para pagar el estado sin mora; unos días después del cierre. |
| Ciclo de sueldo | Período del día de corte del sueldo (25 por defecto) al día anterior del mes siguiente (ADR-007). |
| Comercio base | `comercio_clave` de ADR-013: comercio normalizado sin el sufijo con que el banco marca el tipo de compra. |
| Provisional / definitivo | Una compra se ve primero como pendiente o no facturada y después como facturada; el emparejamiento evita contarla dos veces. |

## Cómo se usará cada clave

| Clave | Uso previsto |
|---|---|
| `productos` | Contrato entre extractor y normalizador: id del producto, tipo y de dónde sale. Base para avisar si un banco entrega un producto sin soporte. |
| `facturacion.cierre`, `facturacion.vencimiento` | Estimar el próximo cierre y vencimiento cuando el banco no los trae, y decidir a qué estado (y ciclo de sueldo) cae una compra no facturada. |
| `facturacion.cuotas_proximos_meses`, `cuotas_proyectadas` | Fuente de `cuota_mes`; documenta qué proyección del banco se usa. |
| `estados_movimiento` | Qué estados entrega el banco, cómo se arma el `movimiento_id` y qué trae la glosa en cada uno. |
| `transicion_facturacion` | Qué cambia al facturar (id, glosa, monto, fecha); define qué se puede comparar al emparejar. |
| `tipos_compra` | Clasificar un no facturado por el sufijo de la glosa: contado, cuotas sin interés, cuotas con impuesto, diferida o impuesto. Quitar el sufijo para obtener el comercio base. |
| `impuesto_dl3475` | Inferir N de una compra en cuotas con impuesto a partir de la fila hermana; si cae fuera de banda o en la banda ambigua, pedir declararlo. |
| `inferencia_cuotas` | Orden de prioridad para decidir N: banco, declarada, sufijo, impuesto, aviso. |
| `doble_conteo` | Lo que hace hoy `02_cargar.sql` y sus límites. |
| `match_provisional` | Claves para reconocer que un facturado es la misma compra que un provisional (banco, producto, comercio base, ±3 días, monto o total). Un banco ajusta las comunes en su archivo. |
| `pendientes` | Lo que falta medir o confirmar en ese banco. |
