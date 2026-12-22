# ADR-013 — Categorización propia, topes de gasto, comprometido del próximo ciclo y plan de deudas

**Estado:** aceptada · **Fecha:** 2026-12-22

## Contexto

- Una parte importante del gasto llega `sin_categoria` y las reglas de la bodega no alcanzan. La persona necesita corregir
  un movimiento o un comercio completo desde la app, y la corrección tiene que sobrevivir a cada publicación: la Lambda
  reescribe `movimiento`, `gasto_diario` y el resto de las tablas publicadas.
- Las compras "en cuotas comercio" que aún no se facturan llegan sin número de cuotas. Hoy se cuentan completas en el gasto
  del mes y en la estimación de la tarjeta del próximo ciclo.
- Un único tope diario no sirve: hay gastos que no son diarios (combustible, ropa, salidas). Hacen falta topes por grupos
  de categorías y por día, semana, mes o año para medir en tiempo real.
- La persona quiere ver lo que ya quedó comprometido para el próximo ciclo de sueldo mientras va pactando compras.
- `credito_mes` mostraba carga 0% en el mes en curso: `deuda_cuota_mes` empieza en el mes del próximo pago, nunca en el
  mes actual.
- Para salir de deudas se necesita un orden explícito (qué se paga primero), cuánto avanza cada una, cuánto sobra para
  abonar, un colchón y avisos que pidan acción.

## Decisión

### 1. Categorización sobre las tablas publicadas, sin tocar la Lambda

- Tres tablas editables, **sin FK a `movimiento`** (la Lambda borra y reinserta filas):
  `categoria_movimiento` (corrección de un movimiento), `categoria_comercio` (regla por comercio) y `cuota_declarada`.
- `comercio_clave(comercio, glosa)` normaliza el comercio: mayúsculas, sin tildes, sin signos ni números sueltos y sin
  los sufijos o prefijos con que el banco marca el tipo de compra ("compra normal", "cuota comercio", "cuotas sin
  interés", etc.). Si falta el comercio usa la glosa. Las mayúsculas se calculan con la intercalación `C` y las tildes se
  quitan con una tabla explícita, así que el resultado no depende del `LC_CTYPE` de la base (Neon usa `C.UTF-8`, la base
  local `en_US.utf8`); da lo mismo en Neon, en la base local y sobre los movimientos de la bodega.
- `movimiento.comercio_clave` es una columna generada (`stored`) con esa función: Postgres la calcula en cada upsert de la
  Lambda, que no cambia porque inserta con lista de columnas explícita. Calcularla en cada lectura costaba unos 40 µs por
  fila (cinco expresiones regulares) y se repetía en cada vista que lee el gasto.
- Prioridad de la categoría: corrección del movimiento > corrección huérfana recuperada > regla del comercio > banco.
  Una corrección queda huérfana cuando su `movimiento_id` ya no existe (el id cambió al republicar). Se recupera en un
  movimiento del mismo banco y producto, con el mismo `comercio_clave`, el mismo monto (o monto total de la compra) y a
  ±3 días (la misma holgura de `compra_en_cuotas`). Entre varios candidatos se queda con el más cercano que no tenga
  corrección propia; si dos huérfanas apuntan al mismo, gana la más cercana y luego la más reciente, así que una
  corrección nunca se aplica a dos movimientos. Volver a categorizar el movimiento borra la huérfana que le correspondía.
- Las correcciones y declaraciones guardan banco y producto para que el hogar las lea con la misma visibilidad que el
  movimiento (punto 8).
- Las reglas de comercio solo cambian movimientos `gasto`; una categoría de ingreso solo se aplica a abonos.
- `categorizar_movimiento` no deja que un abono quede en una categoría de gasto (salvo que el banco ya lo tratara como
  gasto, por ejemplo una devolución): un abono solo puede ser ingreso, traspaso, pago o `sin_categoria`.
- La detección de pagos (`pagos_ciclo` para créditos y `estimacion_tarjeta` para lo pagado a la tarjeta) usa la categoría
  del banco sobre `movimiento`, no la corregida. Recategorizar un pago cambia cómo se ve en el gasto, pero no hace que un
  pago deje de contarse ni que aparezca uno nuevo.
- Si la categoría cambia, `tipo_flujo` se deriva de ella (pago de tarjeta o crédito, traspaso, ingreso o gasto).
- `movimiento_categorizado` y `gasto_diario_categorizado` exponen las mismas columnas que `movimiento` y `gasto_diario`
  con las correcciones aplicadas. Las vistas que leían gasto (`gasto_referencia`, `plan_ajuste_categoria`,
  `estado_presupuesto`, `presupuesto_sugerido`, `estado_sobre`, `resultado_mensual`, `libro`) se recrean leyendo de ahí;
  solo cambia la fuente. `libro` conserva los montos del banco porque es un saldo corrido de cuenta.
- `categoria_sugerida` propone una categoría para lo que sigue sin categoría: primero la que la persona ya usó en ese
  comercio, si no la más frecuente del comercio. `categorizacion_pendiente` cuenta lo pendiente por mes.

### 2. Cuotas declaradas

- Solo para cargos con tarjeta, `gasto`, sin cuotas informadas por el banco y en estado `no_facturado` o `pendiente`.
- La compra se presenta como cuota 1 de N: `monto` = total / N, `monto_total_compra` = total, y `monto_banco` guarda el
  original. Así el gasto del mes y la estimación de la tarjeta cuentan una cuota. Ejemplo: 360.000 en 36 cuotas cuenta
  10.000.
- Cuando el banco factura la compra trae sus propias cuotas y la declaración deja de aplicar sola; no hay que limpiarla.
- Una declaración huérfana se recupera como una corrección (mismo banco, producto, comercio y monto exacto, ±3 días, el
  candidato elegible más cercano).
- N = 1 significa "revisada, es al contado": apaga el aviso de cuotas por declarar sin cambiar montos.

### 3. Topes de gasto (`tope_gasto`)

- **Por qué no se extienden los sobres:** el sobre tiene una sola categoría, su período `mes` es el ciclo de sueldo (lo
  usa la pantalla Mes), de él cuelgan anotaciones y el carro, y el agente valida `semana`/`mes`. Pasarlo a días, años y mes
  calendario rompe esa semántica. Tampoco se extiende `presupuesto` (ADR-006): es mensual, de una categoría y con umbrales.
  El tope es una entidad nueva que convive con ambos.
- Un tope tiene nombre, período (`dia`, `semana`, `mes`, `anio`), monto y de 1 a 16 categorías de gasto (no se permiten
  pagos, traspasos, ingresos ni `sin_categoria`). Una categoría puede estar en más de un tope y cuenta en cada uno.
- Períodos en `America/Santiago`, sin arrastre de saldo: hoy; lunes a domingo; mes calendario; año calendario.
- Gastado = `gasto_diario_categorizado` del período hasta hoy (gasto e intereses, con correcciones, compras en cuotas por
  su cuota, declaradas incluidas; sin pagos de tarjeta, de crédito ni traspasos propios).
- Ritmo = gastado − monto × días transcurridos / días del período. En `anio`, ese proporcional es lo devengado a la fecha.
- Estado: `excedido` si gastado > monto; si no, `sobre_ritmo` si va sobre el proporcional (salvo en `dia`); si no, `ok`.
- Equivalente diario: mes / 30, semana / 7, año / 365. `tope_gasto_hoy` suma esos equivalentes como referencia del día y
  lo compara con el gasto variable de hoy (`gasto_dia`: sin cuotas de compras anteriores, fijos ni intereses).
- `estado_tope_gasto` agrega siempre una fila "Sin categoría" del mes calendario, que no cae en ningún tope.
- Cada tope suma su propio período, así que una semana que empezó en diciembre cuenta sus días de diciembre aunque hoy sea
  1 de enero.
- `estado_tope_gasto` y `tope_gasto_hoy` muestran solo al titular del hogar (`titular_de_mi_hogar()`): una fila por
  hogar, sin duplicados para el miembro, que ve los topes del titular con el gasto de los productos compartidos. Sin
  sesión de usuario (rol de servicio) no devuelven filas.

### 4. Comprometido del próximo ciclo

- `estimacion_tarjeta` extrae la estimación que `pagos_ciclo` ya hacía para el ciclo siguiente y la desglosa: contado sin
  facturar + cuota 1 de las cuotas declaradas + cuotas del mes (`deuda_cuota_mes` del mes siguiente al vencimiento) + saldo
  vencido. `pagos_ciclo` pasa a leerla, así que la pantalla Mes y el comprometido muestran la misma cifra.
- Resguardo contra el doble conteo de una cuota declarada: si `cuotas_mes` supera en $1.000 o más a la próxima cuota de las
  compras en cuotas que el banco ya facturó, se asume que el banco ya proyecta parte de lo declarado y esa diferencia se
  descuenta de `cuotas_declaradas` (sin bajar de 0). Con los datos actuales la proyección del banco coincide con las
  cuotas ya facturadas (diferencia de $1 por redondeo), así que hoy no se descuenta nada.
- `comprometido_proximo` son las filas del ciclo siguiente de `pagos_ciclo` con ese desglose; `comprometido_proximo_resumen`
  da un total por origen y `margen` = ingreso de referencia − total. No se usa `monto_por_facturar` (ADR-009).

### 5. Carga de cuotas del mes en curso

- `credito_mes.cuotas_mes` del mes en curso suma, por producto, `deuda_cuota_mes` del primer mes con cuotas de ese
  producto desde el actual (el mes de su próximo pago); `mes_cuotas` informa el menor de esos meses. Los meses pasados usan
  el mes exacto. Las compras en cuotas del mes se
  cuentan desde `movimiento_categorizado`, con las declaradas.

### 6. Plan de deudas y colchón

- `plan_deuda` guarda la lista que ordena la persona (`orden` explícito). Cada ítem apunta a:
  - `producto`: un producto de `deuda_producto` (banco, tipo, nombre); saldo = `saldo_deuda_clp`.
  - `compra`: una compra en cuotas (banco, producto, `comercio_clave`, monto de la compra, número de cuotas, instancia y
    fecha con ±3 días de holgura, porque el banco mueve la fecha un día entre el no facturado y el facturado); saldo =
    cuotas aún no facturadas × cuota (en una declarada, la proporción del total). `compra_en_cuotas` lista las compras con
    su última fila publicada. Dos compras iguales del mismo comercio, el mismo día y con las mismas cuotas se separan por
    `instancia` (1, 2, …), y `movimientos` trae los ids de todas las filas de cada una; `agregar_deuda_plan` acepta
    cualquiera de esos ids.
  - `manual`: una `deuda_manual` del mismo usuario (FK compuesta); saldo = el que la persona edita a mano.
- Al agregarla se guarda `saldo_inicial`. Avance = (saldo inicial − saldo) / saldo inicial, acotado entre 0 y 100.
- Meta actual = la primera del orden con saldo > 0.
- **Sobrante del mes** = ingreso de referencia − pagos del ciclo en curso (`pagos_ciclo.comprometido`) − topes llevados a
  mes (día × 365/12, semana × 52/12, mes, año / 12). Es el balance de la pantalla Mes (ingreso − pagos − sobres) con topes
  en lugar de sobres. Es conservador: el estado de cuenta del ciclo trae el gasto con tarjeta del período anterior y los
  topes reservan el de este. `sobrante_sugerido` = max(0, sobrante) y `abono_sugerido` = min(sobrante sugerido, saldo de
  la meta). No se reparte con el colchón: lo decide la persona.
- Colchón: `perfil.colchon_objetivo` y `perfil.colchon_actual`, ambos manuales.
- `plan_deuda_resumen` es una fila por hogar, la del titular, como los topes.

### 7. Avisos que piden acción (`aviso`)

| tipo | fuente | prioridad |
|---|---|---|
| `pago_con_linea` | `caja_resumen` del ciclo en curso (la alerta que ya usa la caja del ciclo) | 1 |
| `pago_minimo` | tarjeta facturada de `pagos_ciclo` con estado `minimo`; monto = lo que queda sin pagar | 1 |
| `tope_excedido` | `estado_tope_gasto`; monto = exceso | 2 |
| `cuotas_por_declarar` | compras "en cuotas" sin cuotas del banco ni declaradas | 2 |
| `sin_categoria` | `categorizacion_pendiente` del mes calendario | 3 |

Cada aviso trae una `clave` estable para que la app recuerde cuáles se descartaron. La de `cuotas_por_declarar` incluye
el id de la compra pendiente más reciente, así que cambia (y el aviso vuelve) cuando llega una compra nueva.

### 8. Permisos

- Solo el titular escribe sus correcciones, declaraciones, topes y plan (RLS por dueño).
- La lectura del hogar sigue la visibilidad del dato que describe (ADR-010): correcciones y declaraciones con
  `producto_visible` (como `movimiento`); reglas por comercio solo con `agregado_visible`, porque nombran comercios de
  cualquier producto; ítems del plan de origen `producto` o `compra` con `producto_visible` y los `manual` con el hogar;
  los topes con el hogar. Un miembro que no ve todos los productos tampoco ve las reglas, así que sus vistas aplican solo
  las correcciones por movimiento.
- Las funciones son `security invoker`: corren con los permisos de quien llama y validan que el movimiento, la deuda o el
  ítem sean suyos. `anon` no tiene acceso.

## Opciones consideradas

| Opción | Veredicto |
|---|---|
| Aplicar las correcciones en la bodega y republicar | Descartada: habría que llevar datos de la app a la bodega y cada publicación dependería de ellos |
| Correcciones con FK a `movimiento` | Descartada: la Lambda borra y reinserta; las correcciones se perderían |
| **Vistas nuevas sobre las tablas publicadas** | **Elegida**: sin overrides dan exactamente lo publicado |
| Un tope diario en `perfil` | Reemplazada por topes por período y grupo de categorías |
| Extender `sobre` o `presupuesto` | Descartada: rompe el ciclo de sueldo de los sobres o el modelo de alertas mensuales |
| Sobrante restando solo el mínimo de las tarjetas | Descartada: empuja a pagar el mínimo, que es justo lo que se quiere evitar |
| Estimar el próximo ciclo con `monto_por_facturar` | Descartada (ADR-009) |
| Calcular `comercio_clave` en cada lectura | Descartada: con correcciones y topes las vistas leen el gasto varias veces y el costo se multiplicaba |
| Bloquear la recategorización de pagos | Descartada: la detección de pagos usa la categoría del banco, así que corregir un pago mal clasificado no rompe los pagos del ciclo |

## Consecuencias

- La app debe leer `movimiento_categorizado` y `gasto_diario_categorizado` en vez de `movimiento` y `gasto_diario`; si no,
  no ve las correcciones.
- Sin correcciones ni declaraciones, las vistas recreadas devuelven lo mismo que antes (probado contra los datos actuales).
  La única diferencia esperada es la carga de cuotas del mes en curso, que deja de ser 0, así que el presupuesto
  `carga_cuotas` puede pasar a `excedido`.
- Las reglas por comercio dependen de que la bodega normalice el comercio igual entre corridas; si cambia, una regla deja
  de calzar y lo afectado vuelve a aparecer sin categoría (visible en el aviso).
- El saldo de una compra del plan se mueve con cada estado de cuenta publicado. Si el banco deja de informar una compra,
  su última fila queda con saldo residual (`ultima_imputacion` lo deja ver).
- `gasto_dia` reconoce los pagos fijos por monto exacto de `pago_fijo`; con montos que varían (UF) se cuentan como
  variables.
- Si cambia `comercio_clave`, hay que recalcular la columna generada (`alter table ... alter column comercio_clave set
  expression`, Postgres 17 o superior) y revisar las reglas guardadas con la clave anterior.
- `ciclo_actual()` se declara con una fila estimada (antes el planificador suponía 1000). Con eso y con meses generados
  por un `generate_series` entero, ninguna vista nueva o recreada supera el umbral de JIT de Neon (`jit_above_cost`
  100000); con una copia de los datos actuales todas responden en menos de 100 ms en la base local.
- Quedan pendientes en [[TODO]]: `agente_leer` entrega `movimiento` sin correcciones, y `plan_ajuste` (que ya toma el
  gasto corregido desde `gasto_referencia`) sigue buscando `deuda_cuota_mes` del mes en curso.
