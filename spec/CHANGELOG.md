# CHANGELOG

Versión pública: sin montos, comercios, números de producto ni identificadores de cuentas en la nube. El detalle
personal de cada entrada vive en `spec/privado/` (ignorado por git).

## 2026-12-22

- Despliegue en el proyecto de Vercel `cuotazo` (el que se usa) desde la raíz, con `.vercelignore` que sube solo `web/`; el despliegue anterior del día había ido por error a otro proyecto enlazado en `web/.vercel`.
- Web, *Mis pagos del mes*: el Resumen muestra "Pagado X de Y" con barra, lo vencido primero y los próximos 3
  vencimientos del ciclo, con enlace a `/mes`. En `/mes` la sección Pagos pasa a ser una línea de tiempo del ciclo por
  fecha (o agrupada en Fijos, Créditos y Tarjetas), con total, pagado y falta arriba, estado por ítem (pagado, solo
  mínimo, pendiente, vencido; insignia *Auto* si se detecta con el banco), marcar pagado a un toque y rótulo de tarjeta
  *Facturado* o *Estimado · se confirma el día X* (próxima facturación informada por el banco o la última más un mes).
  La lógica vive en `web/src/lib/pagos.ts`, con pruebas. Sin migraciones: lee `pagos_ciclo` y `deuda_producto`.
- Web, gasto promedio diario: gasto del mes calendario / días transcurridos, contra el mes anterior completo y el promedio
  de los últimos 12 meses completos con datos. Una línea en "Hoy puedes gastar" y una sección en `/mes` con barras de 13
  meses (12 completos y el en curso), total del mes al tocar y línea del promedio de 12 meses. Gasto = filas de
  `gasto_diario_categorizado` (gasto e intereses) sin categorías de ingreso, pago de tarjeta o crédito ni traspaso; las
  compras en cuotas sin facturar se cuentan completas hasta ADR-014. Lógica en `web/src/lib/promedio.ts`, con pruebas.
- Demo: la historia sintética cubre 12 meses atrás y lo vencido del ciclo viene marcado como pagado salvo el último pago
  manual, que queda vencido.

- Capa semántica de reglas de negocio por banco en `reglas/bancos/` (`comun`, `santander`, `falabella`, `bci` en YAML,
  `esquema.json` y README con glosario): productos y cómo se identifican, cierre y vencimiento de la tarjeta, estados de
  movimiento, qué cambia al facturar, tipos de compra por sufijo de glosa, bandas del impuesto DL 3475 para inferir
  cuotas, política de doble conteo de la carga y claves propuestas para emparejar provisional → definitivo. Cada regla
  marca `fuente` y `estado`; las de cuotas diferidas y bandas quedan `por_validar`. `scripts/test_reglas_bancos.py`
  valida esquema, bandas y ausencia de datos sensibles. El pipeline todavía no las lee.
- 0014–0017 aplicadas en Neon: respaldo `pg_dump` del esquema `finanzas`, ensayo en una transacción revertida comparando todas las vistas (solo cambian las filas de carga de cuotas, como se esperaba), aplicación en una transacción y recarga del esquema. Web desplegada en Vercel producción y trabajador reactivado.
- Migraciones `0014_categorizacion_y_cuotas`, `0015_topes_de_gasto`, `0016_comprometido_proximo` y `0017_plan_deudas`
  ([[ADR-013_Categorizacion_Topes_Y_Plan_De_Deudas]]): categorización propia por movimiento y por comercio que sobrevive a
  cada publicación, cuotas declaradas para compras en cuotas aún no facturadas, topes de gasto por día, semana, mes o año
  con fila fija de sin categoría, comprometido del próximo ciclo con desglose por tarjeta, plan de deudas ordenado con
  meta, sobrante y colchón, y vista de avisos. La Lambda no cambia.
- `credito_mes`: la carga del mes en curso toma las cuotas del mes del próximo pago (antes daba 0%); nueva columna
  `mes_cuotas`. `pagos_ciclo` lee la estimación de tarjetas desde `estimacion_tarjeta`, con las mismas cifras.
- Probadas en una base local desechable (Postgres 16) con las 13 migraciones previas y una copia de los datos de Neon: las
  16 vistas previas coinciden fila a fila con las de Neon salvo la carga de cuotas del mes en curso; RLS probada con
  titular, miembro del hogar, un usuario ajeno y `anon`. Pendientes de aplicar en Neon.
- Revisión de `0014`–`0017` antes de aplicarlas: la lectura del hogar de correcciones, declaraciones, reglas por comercio
  e ítems del plan sigue la visibilidad del dato (`producto_visible` o `agregado_visible`; correcciones y declaraciones
  guardan banco y producto); las correcciones y declaraciones huérfanas se recuperan a ±3 días en el candidato más
  cercano, sin aplicarse dos veces; `credito_mes` busca por producto el próximo mes con cuotas; cada tope suma su propio
  período (una semana que cruza el año ya no pierde sus días de diciembre); `estimacion_tarjeta` descuenta de las cuotas
  declaradas lo que el banco ya proyecte (hoy nada); `categorizar_movimiento` no deja un abono como gasto y la detección
  de pagos usa la categoría del banco; la clave del aviso `cuotas_por_declarar` cambia con cada compra nueva;
  `estado_tope_gasto`, `tope_gasto_hoy` y `plan_deuda_resumen` devuelven solo la fila del titular del hogar;
  `compra_en_cuotas` separa compras iguales (`instancia`, `movimientos`), `plan_deuda` guarda `cuotas_total` e
  `instancia` y `plan_deuda_estado` los expone al final; `comercio_clave` no depende del `LC_CTYPE` (mismo resultado en
  Neon, local y bodega) y queda como columna generada de `movimiento`. Rendimiento: índice `(usuario_id, fecha_imputacion)`, `ciclo_actual()` con una fila estimada y
  sin CTE materializados en `estimacion_tarjeta` ni `pagos_ciclo`; ninguna vista supera el umbral de JIT de Neon y todas
  responden en menos de 100 ms con la copia local. Vuelto a probar todo en una base desechable con la copia de datos.
- `aplicar_migraciones_neon.sh`: `--desde`/`--hasta` aplica solo ese rango en una transacción; la URL sale de
  `NEON_DB_URL`, de `~/.fpc/secretos/NEON_DB_URL` o del Llavero y llega a psql por variables de entorno, no como argumento.
- `trabajador_actualizacion.py`: la corrida programada pasa de una vez al día a tres franjas, desde las 7:00, 13:00 y
  20:00, cada una con un desfase de menos de 15 minutos que sale de la fecha y la hora (estable entre revisiones, distinto
  entre días). Un equipo que despierta tarde corre solo la franja vigente y una franja fallida se reintenta cada 30
  minutos. `scripts/test_franjas.py` prueba las franjas y el desfase sin red ni base; `instalar_actualizacion.sh`,
  [[OPERACION]] y [[ADR-011_Actualizacion_Y_Contabilidad]] actualizados.
- Contrato de presentación actualizado con tablas, vistas, funciones y fuentes de cada bloque del Resumen.
- Web, capa de datos: `movimientos` y `gastoDiario` leen `movimiento_categorizado` y `gasto_diario_categorizado` (si la
  vista falta, vuelven a `movimiento` y `gasto_diario`). Métodos nuevos en `FuenteDatos` para topes (`tope_gasto`,
  `estado_tope_gasto`, `tope_gasto_hoy`), comprometido del próximo ciclo, plan de deudas (`plan_deuda_estado`,
  `plan_deuda_resumen`, `agregar_deuda_plan`, `ordenar_plan_deuda`), avisos, sugerencias y pendientes de categorización,
  compras en cuotas, colchón y las RPC `categorizar_movimiento`, `categorizar_comercio` y `declarar_cuotas`. En un hogar
  las vistas por usuario se filtran por el titular. El modo demo replica las vistas en `src/lib/demo/categorizacion.ts` y
  `src/lib/demo/plan.ts` con datos sintéticos (gastos sin categoría, una compra en cuotas por declarar, topes y plan).
- Web, Resumen: en orden, "Hoy puedes gastar" con semáforo y ritmo del mes contra el plan, topes de gasto (solo los
  excedidos, sobre ritmo o sobre 80%, más "ver todos" y la fila fija de sin categoría que enlaza a `/categorizar`), plan
  de deudas (meta, abono sugerido, tarjetas que se pagan este ciclo y colchón), próximo ciclo comprometido con desglose
  plegable y avisos accionables que se pueden descartar (se recuerdan en el navegador). Sale la proyección al cierre.
- Web: la caja del ciclo (parámetro `?caja=aaaa-mm`), plata disponible, lo que viene y el consumo del mes con top de
  categorías pasan a `/mes` (pestaña "Este mes"); compras a crédito, carga de cuotas, topes de crédito y el plan de deudas
  pasan a `/deudas`, cuyas tarjetas muestran el estado del pago con `estadoTarjeta`. Nueva pantalla `/ajustes` ("Topes y
  plan") para crear, editar, pausar y ordenar topes, ordenar el plan de deudas y fijar el colchón; las deudas manuales
  siguen en `/deudas/anotadas`. La lista para sumar al plan oculta solo la compra en cuotas que ya está, con la identidad
  de `agregar_deuda_plan` (tarjeta, comercio, monto, cuotas, instancia y fecha a ±3 días; `src/lib/deudas/plan.ts`, con
  pruebas), y el modo demo replica `instancia`, `movimientos` y el cruce de `plan_deuda_estado`.
- Web, `/categorizar` ([[ADR-013_Categorizacion_Topes_Y_Plan_De_Deudas]]): pestaña "Sin categoría" con los gastos sin
  categoría del mes (selector de mes y atajos a meses anteriores con pendientes), ordenados por comercio; la sugerencia se
  acepta en un toque y otra categoría se elige en dos (la lista guarda al cambiar). "Aplicar a todos los de este comercio"
  crea una regla (`categorizarComercio`, viene marcada cuando el comercio tiene 2 o más pendientes) e informa cuántos
  movimientos quedaron con ella; si no, corrige solo ese movimiento. Cada cambio deja un aviso con "Deshacer", que repone
  el estado anterior (corrección o regla previa, o ninguna). Pestaña "Cuotas" (`?ver=cuotas`): compras "en cuotas" sin
  número de cuotas con botones Al contado, 3, 6 y 12 y una lista de 2 a 60 que muestran la cuota mensual (total / N), más
  las ya declaradas con opción de quitar. Pestaña "Reglas": cambiar o borrar reglas por comercio.
- Web: `/movimientos`, `/diario` y `/categorias` muestran la categoría con su origen (del banco, corregida o regla del
  comercio) y permiten cambiarla con el mismo editor (`CambiarCategoria`, `EditorCategoria`), con la opción de todo el
  comercio y "Quitar corrección". Un miembro del hogar solo ve la categoría. Menú con "Categorizar" y contador de gastos sin
  categoría del mes más cuotas por declarar. `FiltroMovimientos` admite `cuotas_por_declarar`. Lógica pura en
  `src/lib/categorizar.ts` con pruebas; `caja.test.ts` usa montos redondos sintéticos.
- `03_reglas.sql`: patrones genéricos nuevos para streaming, hosting y dominios, pañaleras, emporios, restaurantes y bares
  con palabra completa (`\mBAR\M`, `\mCAFE\M`, bistró, parrilla, waffles, buffet, pollos), cadenas de comida, vestuario
  deportivo y uniformes, jardinería y viveros, mascotas (`PETS?\M`), matrícula y bencina. Solo pasan movimientos de
  `sin_categoria` a una categoría; ningún movimiento ya categorizado cambió. Cuadraturas OK.
- Reglas por usuario (privadas): reclasifican como `pago_credito` / `pago_deuda`, fuera del gasto, un pago que la regla
  global trata como impuesto, y asignan categoría a algunos comercios propios.

## 2026-11-08

- MCP server de Cuotazo habilitado para escritura (ADR-012): tools `anotar_gasto`, `crear_sobre`, `registrar_ingreso`, `registrar_pago` y `deshacer`. Lectura y escritura usan tokens separados; el rol de escritura solo ejecuta funciones `finanzas.agente_*` correspondientes.
- Generado token de escritura y configurado su hash SHA-256 en Vercel (`AGENTE_ESCRITURA_SHA256`) junto con la URL del rol `agente_mcp_escritura` (`AGENTE_ESCRITURA_DB_URL`). Token guardado en `~/.fpc/secretos/` con permiso 600.
- Actualizado `~/.hermes/config.yaml` con el token de escritura y un User-Agent de navegador para evitar el challenge de Vercel Security Checkpoint en las llamadas del agente Orión.
- Deploy de `web/` en Vercel con root directory `web` y framework SvelteKit; verificado que `tools/list` expone las 15 herramientas y `registrar_ingreso` devuelve éxito. Dato de prueba deshecho con `agente_deshacer`.
- Hermes gateway reiniciado para recargar el MCP server.

## 2026-09-28

- Creado el repo `finanzas-personales-chile` con el vault `spec/`: README, AGENTS, ARQUITECTURA, TODO, DUDAS y fuentes/Fuentes_de_Datos.
- Revisada la documentación de Fintoc: cubre cuentas corrientes y vista de Santander y BCI para personas; no cubre Banco Falabella ni tarjetas de crédito; precio y acceso para personas sin confirmar.
- `.env` desde `.env.example` (permisos 600, ignorado por git) para las claves de prueba de Fintoc.
- `.mcp.json` con el servidor MCP de documentación de Fintoc. El de la API queda para la fase 7: solo opera en modo live y expone escritura.
- DUDAS 3 resuelta: SQS en lugar de Kinesis entre el webhook y la extracción (ADR-001).
- DUDAS 12 resuelta: el código puede vivir en una carpeta sincronizada, pero los datos de floci van a `~/.fpc/floci-data`, fuera de la sincronización.
- Claves de prueba de Fintoc probadas: `GET /v1/links` respondió HTTP 200 con 0 links.
- Clave de seudonimización y clave de Postgres generadas al azar.
- Fase 1: `docker-compose.yml` (floci, contenedor `fpc-floci`, persistencia hybrid en `~/.fpc/floci-data`) e `infra/terraform` (providers, datos, secretos, bodega).
- `terraform apply` creó 12 recursos: buckets fpc-raw, fpc-analytics y fpc-sensible; colas fpc-extraccion y fpc-extraccion-fallidos (redrive a los 5 intentos); secretos fpc/fintoc, fpc/seudonimo y fpc/bodega; RDS Postgres 16 fpc-bodega. Verificado con AWS CLI y `psql` dentro del contenedor; todo persiste tras reiniciar floci y `terraform plan` queda sin cambios.
- Planes de Fintoc: no son públicos (la página de precios es un formulario de contacto para empresas). En modo live la organización puede listar links y movimientos.
- ADR-002: datos reales por sondeo antes del webhook.
- Lambda `fpc-extractor-movimientos` (recorre los links registrados en Secrets Manager, pide cuentas y movimientos con paginación y reintentos ante 429, escribe en `fpc-raw/fintoc/movimientos/usuario=/fecha_carga=` y guarda la última `post_date` por cuenta) y schedule `fpc-extractor-movimientos-15min` en `infra/terraform/extraccion.tf`. Invocada sin links: responde `{"resultados": []}`.
- `scripts/registrar_link.py` (lee el link token sin mostrarlo), `requirements-dev.txt` y `.venv`. Variables nuevas: FINTOC_SECRET_KEY_LIVE y FPC_USUARIO_ID.
- Links reales de Santander y BCI creados desde el dashboard y registrados en Secrets Manager con `registrar_link.py --modo live`. Fintoc programa la siguiente actualización una hora después de la anterior: la frescura real con este plan es de ~1 hora.
- Descartados los correos de Falabella como fuente: no hay correo por compra, solo notificación push de la app. CMR pasa a estado de cuenta PDF y exportación Excel; DUDAS 7 resuelta y fase 4 redefinida.
- Alternativas a Fintoc para Falabella revisadas: Kashio (cobranza B2B), Prometeo y Floid (piden correo corporativo), Emisso Connect (catálogo sin Banco Falabella ni banca de personas), Penso (descartado). Ver [[Fuentes_de_Datos]].
- Encontrado `kaihv/open-banking-chile` (MIT): scraper open source con Banco Falabella y CMR (cuotas, facturado y no facturado). Código revisado: solo se conecta a dominios de bancos.
- ADR-003: scraper open-banking-chile como fuente. `extractores/bancos` (Node, librería fijada en `085faaf`, parches con patch-package) escribe en `fpc-raw/scraper/`.
- Credenciales bancarias en el Llavero de macOS (servicio `fpc`), fuera del `.env`.
- Falabella: el sitio cambió el campo de RUT (`#document`) y muestra `#modal-message`; parchado. Tras un rechazo de credenciales el extractor crea `~/.fpc/bloqueos/<banco>` y deja de intentar, para no bloquear la clave.
- Falabella: la causa del rechazo era el scraper, no la clave: el Enter tras el RUT enviaba la clave vacía. Parchado en la librería; el extractor espera a que el botón Ingresar se habilite y nunca presiona Enter.
- BCI: login OK pero 0 movimientos con la librería (ver abajo).
- `extractores/bancos/comun.mjs`: credenciales del Llavero, bloqueo, navegador, registro de red solo con formas y ocultamiento de datos.
- `productos/falabella.mjs` (cuenta, CMR con facturado, no facturado, estados anteriores, cuotas vigentes, cupos, intereses y comisiones) y `spec/fuentes/Falabella.md`. Auditado: solo se conecta a bancofalabella.cl y no escribe a disco.
- `productos/bci.mjs` y `spec/fuentes/BCI.md`: la librería devolvía 0 porque BCI muestra "Registra tu Dispositivo de confianza" tras el login; el extractor pulsa "Omitir". Corrida real OK con cuentas corrientes y Prima. Auditado: solo dominios de BCI.
- Falabella: el sitio mostró "En estos momentos no lo podemos atender" también al entrar a mano (caída o bloqueo temporal). El bloqueo local se mantuvo hasta que el titular entró a mano.
- Santander: descubrimiento completo de endpoints, unidades y límites en `spec/fuentes/Santander.md`. Un primer extractor propio quedó a medias; Santander siguió con la librería mientras tanto.
- Falabella completado con las APIs internas (`massiveSelectCustomerOperation`, `movement-cc/v2.0/credit-card`, `projected-billing-statements`, `personal-loan/v1/details`) y clic real de Playwright en "Movimientos facturados": facturados, estados anteriores, compras en cuotas, cuotas vigentes, facturación proyectada, cupos (compras, avance, súper avance), último y próximo estado, línea y crédito de consumo. `extractores/bancos/correr.mjs` guarda el resultado completo en `fpc-raw/productos/<banco>/` e imprime solo conteos.
- `productos/santander.mjs` reescrito: navega la banca como un usuario y lee las respuestas JSON que el sitio ya recibe (sin reenviar llamadas con el token). La banca privada carga en la página principal tras el login; el menú usa `#menu-uid-0010` (Inicio), `#back-lvl2` (Volver) y paneles `mat-expansion-panel` de la portada. Corrida real: cuenta corriente con saldo, tarjetas (por facturar y último estado, cuadrado contra la cabecera con tolerancia de $1), línea de crédito e hipotecario en UF con pagos.
- `spec/CONTRATO_PRESENTACION.md`: contrato de tablas entre bodega (`presentacion`), Supabase (`finanzas`) y la app web; catálogo de categorías y reglas de seguridad. Tres frentes en paralelo: bodega (raw → dw → presentacion), publicación (migración Supabase + Lambda `fpc-publicar-supabase`) y app SvelteKit en `web/` (modo demostración con datos sintéticos).
- Publicación: `supabase/migrations/0001_finanzas.sql` (esquema `finanzas`, RLS, `mi_usuario_id()`, sin acceso `anon`), Lambda `fpc-publicar-supabase` (Postgres directo por el pooler, una transacción por usuario, nunca toca `presupuesto`), `scripts/empaquetar_lambda.sh`, `infra/terraform/publicacion.tf` (secreto `fpc/supabase`, schedule horario deshabilitado por defecto) y ADR-005. Probado en Postgres local con datos sintéticos: RLS, idempotencia y rollback por usuario. Sin `fpc/supabase` falla con mensaje claro.
- Bodega: `sql/bodega/01_ddl.sql`, `02_cargar.sql`, `03_reglas.sql`, jobs `glue/jobs/fpc_*` (DDL, indicadores UF, carga, categorización, cuadratura), `utils/` y `scripts/cargar_bodega.sh`. Carga real de los tres bancos: cuadraturas OK por banco y producto, 0 duplicados, idempotente; UF desde mindicador. Las reglas que contienen nombres de personas viven solo en la bodega local, no en el repo.
- Contrato: `fecha_imputacion`, categoría `transferencia_interna`, `meses_completos`, montos `numeric` en deuda, glosas con dígitos enmascarados y seudónimos de personas, criterios de flujo (dividendo = gasto de vivienda; consumo y línea = pago de deuda).
- Publicación adaptada al contrato nuevo (tabla `finanzas.publicacion`); un usuario con error ya no corta la corrida de los demás. Conteos idénticos entre `presentacion` y `finanzas`, idempotente.
- Glosas de transferencias con seudónimo estable por persona y ninguna con 5 o más dígitos seguidos. Productos con el mismo nombre se desambiguan con la terminación (solo interna). Pendientes: tasa BCI sin unidad; cuota de un crédito Falabella en 0; marketplaces provisorios en `hogar`.
- App web `web/` (SvelteKit 2, Svelte 5, adapter-vercel, @supabase/ssr): Resumen, Diario, Categorías, Presupuestos, Deudas (tarjetas, línea, consumo, hipotecario en UF, deuda comprometida 12 meses, intereses), Movimientos, login por enlace mágico. Modo demostración con datos sintéticos si faltan las variables de Supabase. `check` y `build` sin errores; 40 capturas con Playwright (móvil/escritorio, claro/oscuro) sin errores de consola ni overflow.
- Nombre de la app: **Cuotazo**. Categoría nueva `pago_credito` (cuotas de consumo y pagos de línea) en contrato, bodega, migración y app.
- Supabase: un primer proyecto quedó creado en una organización equivocada (la sesión de la herramienta apuntaba a otra cuenta); se pausó y se recreó en una organización propia. Lección: verificar la organización activa antes de crear recursos.
- Vercel: mismo problema con el equipo activo de la CLI; el proyecto se eliminó, la carpeta se desvinculó y el token local se borró. Se volvió a crear en la cuenta propia.
- Supabase propio: aplicada `0001_finanzas`. Contraseña y cadena del pooler en el Llavero; `scripts/cargar_secreto_supabase.sh` las pasa a `fpc/supabase` en floci sin tocar `.env` ni Terraform (`ignore_changes` en el secreto). Lambda `fpc-publicar-supabase` invocada y conteos verificados en Supabase. Asesor de seguridad sin hallazgos en `finanzas`.
- Usuario vinculado en Supabase (`finanzas.usuario.auth_user_id`) tras su primer login; esquema `finanzas` expuesto en la Data API.
- Vercel: proyecto `cuotazo` con `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_ANON_KEY` (pública por diseño) y desplegado en producción. Token de Vercel borrado tras el despliegue.
- Alertas de presupuesto estilo AWS Budgets y Plan: migración `0002_alertas_presupuesto.sql` (presupuesto con tipos, umbrales, pronóstico y recurrencia; `perfil`; vistas `estado_presupuesto`, `presupuesto_sugerido`, `plan_ajuste`, `plan_ajuste_categoria`, `liberacion_cuotas`, `credito_mes`, `ingreso_referencia`, `gasto_referencia`), pantallas `/presupuestos` y `/plan`, bloques nuevos en el Resumen, ADR-006. 90 pruebas locales OK. Aplicada en una transacción con recarga del esquema.
- Login con Google (`?/google`, PKCE vía `/auth/confirmar`) y aviso claro ante el límite de correos (429) de Supabase.
- Asesor de seguridad: `finanzas.mi_usuario_id()` invocable por usuarios autenticados (solo devuelve su propio id).
- Supuesto a revisar: la facturación proyectada de CMR en `deuda_cuota_mes` podría incluir compras al contado del próximo estado.
- Decisión: migrar la app a React con Expo (una base para web y, después, iOS/Android), empezando por web, en `app/` con paridad de pantallas, modo demo y exportación web estática; `web/` (Svelte) sigue en producción hasta aprobar la nueva.
- Sueldo a fin de mes: `dw.dim_usuario.dia_corte_sueldo` (25 por defecto) y regla final en `03_reglas.sql` que imputa al mes siguiente el sueldo recibido desde ese día.
- Plan (web Svelte): el gráfico de liberación de cuotas mostraba ~240 meses (hasta el fin del hipotecario) y se salía de la pantalla; ahora muestra hasta 24 meses, etiqueta uno de cada tres y avisa hasta cuándo siguen los compromisos largos.
- Hallazgo: el "flujo neto" de consumo podía salir positivo con saldos reales cercanos a cero, porque no cuenta los pagos de tarjeta, y muy negativo en meses sin el sueldo visible. Decisión: el número principal pasa a ser plata real. Contrato: "Caja y tarjetas" (`caja_ciclo`, `caja_resumen` por ciclo de sueldo 25→24, columnas de facturación en `deuda_producto`).
- Pagos fijos manuales (`finanzas.pago_fijo`, editables en la app) y vista `lo_que_viene`; extractor de servicios al backlog.
- Conciliación contra estados de cuenta reales (leídos fuera del repo, sin copiarlos): el facturado y el pago mínimo de CMR cuadran con el PDF con diferencias de redondeo de $1 a $3.
- Corregidas las compras en cuotas "0/N" (primera cuota el mes siguiente): Santander las descartaba como informativas (faltaban compras en el estado) y CMR las duplicaba con su fila 1/N. Regla en `utils/normalizar_productos.py` (`cuota_cero`, `compras_conocidas`, `cargar_cuota_cero`): se descarta si ya viene con cuota 1; si no, se carga como compra con imputación al mes siguiente. `fpc_cuadrar.py` adaptado; cuadraturas OK.
- Conciliación de un estado de cuenta Santander: `productos/santander.mjs` cruzaba nombres y estados cuando hay dos tarjetas (nombres en el orden del servicio de dispositivos, estados en el orden de visita). Corregido: cada grupo se etiqueta con la tarjeta visitada en la portada y el cupo se cruza por valor. Verificado contra el PDF (cupo, facturado y fecha de pago). Queda un estado que no cuadra con su cabecera.
- BCI: lo que `productos/bci.mjs` leía como "créditos" (cambiaba entre sesiones) eran ofertas o simulaciones del portal. El normalizador ya no los carga (deja un aviso).
- Corrida nocturna de Santander sin detalle del hipotecario (servicio caído de noche): `fpc_cargar_productos.py` reutiliza el último detalle bueno (`completar_creditos`). Corregido además un error que usaba la ruta del archivo raw como clave de seudonimización (la variable se reutilizaba en el ciclo).
- `~/.fpc` restringida a 700. Revisión de seguridad del equipo: cifrado de disco, secretos restantes en `.env`, regla para que las herramientas no lean `.env*`, corrida diaria y recategorización manual quedan como pendientes.
- La descarga del proveedor `archive` de Terraform se cortó una vez (connection reset, posiblemente por la VPN); el reintento funcionó.
- Preparado para publicar como repositorio público: README, LICENSE (MIT), DISCLAIMER, CONTRIBUTING, CI mínimo, `.gitignore` revisado (incluye `spec/privado/`) y vault reescrito sin datos personales.

## 2026-09-30

- Caja por ciclo de sueldo en la bodega ([[ADR-007_Caja_Por_Ciclo]]): `dw.caja_movimiento`, `presentacion.caja_ciclo` y `presentacion.caja_resumen` (saldo de hoy, compromisos conocidos, disponible para vivir y próximo sueldo solo en el ciclo en curso). Traspasos propios netos; giros de la línea como traspaso propio.
- `deuda_producto` suma las columnas de facturación de tarjetas (`monto_facturado`, `fecha_facturacion`, `monto_pagado`, `monto_por_facturar`, `fecha_proxima_facturacion`) desde lo que ya traen los extractores.
- Bandera `financiado_con_linea`: pago de tarjeta con un giro de la línea de crédito a ±3 días, expuesta en `caja_ciclo` y `caja_resumen`. Probada con datos sintéticos; en los datos actuales no hay casos.
- `fpc_cuadrar.py` cuadra todas las tarjetas con estado y reporta por producto (las que no traen saldo anterior quedan como no evaluables) y agrega la cuadratura de caja por cuenta y ciclo. Cuadraturas OK, carga idempotente.
- Reglas de categorización: `03_reglas.sql` queda con marcas y rubros nacionales; los comercios propios pasan a reglas por usuario en `sql/bodega/privado/reglas_usuario.sql` (ignorado) con plantilla `reglas_usuario.example.sql`. La categorización de todos los movimientos quedó idéntica y el % sin categoría no cambió.
- Migración `0003_caja.sql` (no aplicada al proyecto real): `caja_ciclo`, `caja_resumen`, columnas nuevas de `deuda_producto`, tablas editables `pago_fijo`, `deuda_manual`, `sobre` y `anotacion` con RLS por dueño, y vistas `lo_que_viene`, `deudas_todas` y `estado_sobre`. Probada en un Postgres 16 desechable con 0001+0002+0003: 50 pruebas de RLS, CRUD, chequeos y vistas con datos sintéticos.
- Lambda `fpc-publicar-supabase` publica `caja_ciclo`, `caja_resumen` y las columnas nuevas de `deuda_producto`; redesplegada en floci. Probada publicando desde la bodega de floci solo al Postgres local: conteos iguales e idempotente. Hasta aplicar `0003` en Supabase, invocarla hace fallar la publicación (se revierte y quedan los datos anteriores).
- Migración `0003_caja.sql` aplicada al Supabase del usuario (transacción, recarga del esquema) y republicado con `caja_ciclo` y `caja_resumen`.
- Cargados en Supabase los datos editables del usuario (pagos fijos con pausas y fecha de inicio, deudas manuales con saldos estimados y sobres esenciales), sin duplicar productos que ya vienen de los bancos; el perfil solo se completó donde estaba vacío.
- App web: Resumen basado en plata real (disponible hoy, lo que viene, tarjetas con fecha de pago, caja del ciclo, consumo), `/pagos-fijos`, `/salir-de-deudas` (simulador avalancha y bola de nieve con escenarios, ADR-008) y `/anotar` (anotador de compras con sobres). 20 pruebas del simulador; capturas del modo demo regeneradas. Desplegada.
- Migración `0004_tope_tarjeta.sql`: columna `producto` y tipo `tope_tarjeta` en `presupuesto` (el límite por tarjeta no cabía en `categoria`, que es un dominio del catálogo); índices únicos con la tarjeta. Aplicada y probada con RLS como usuario (dos límites guardados y revertidos).
- Resumen: el bloque "Lo que viene" queda compacto (una cifra, una línea y el detalle plegado).
- Migración `0005_lo_que_viene_hoy_pagado.sql`: pagos fijos y cuotas manuales que vencen hoy se asumen pagados.
- Migración `0006_lo_que_viene_ciclo.sql`: "Lo que viene" llega hasta el cierre del ciclo (día anterior al corte), no hasta el próximo sueldo; lo que vence entre el cierre y el sueldo se paga con ese sueldo. Una tarjeta vencida con al menos el mínimo pagado deja de aparecer, y los pagos a tarjeta vistos en movimientos cuentan aunque el portal aún no los refleje. Aplicada; la réplica de la app usa el mismo cierre.
- Recarga tras los pagos del día: tres bancos extraídos (BCI al segundo intento: el navegador se cerró durante el login), bodega cuadrada, Supabase republicado y app desplegada.
- Migración `0007_mes_y_carro.sql`: tablas `pago_marcado`, `compra` y `compra_item` con RLS; función `cerrar_compra` (crea la anotación del sobre en la misma transacción); vista `pagos_ciclo` (pagos del ciclo en curso y el siguiente con estado pagado, mínimo o pendiente); `lo_que_viene` pasa a salir de `pagos_ciclo` y `estado_sobre` mide los sobres mensuales por ciclo de sueldo, sin contar dos veces lo anotado con débito o crédito. Migración `0008_pagos_ciclo_tarjetas.sql`: la estimación de tarjetas del próximo ciclo usa cuotas del mes, compras al contado sin facturar y lo que quedó sin pagar, en vez del monto por facturar del portal. Ambas aplicadas y probadas con RLS como usuario (compra cerrada y revertida; el rol anónimo no ve el esquema).
- App: pantalla **Mes** (balance del ciclo, qué hacer con la plata de hoy, pagos con marca manual y detección automática, sobres con ritmo diario y edición de montos; pestaña del próximo ciclo con sueldo esperado editable) y **Carro** (compra abierta con productos, total contra el sobre, productos frecuentes con último precio). Deudas anotadas y límite por tarjeta pasan a `/deudas/anotadas`; `/plan`, `/presupuestos` y `/salir-de-deudas` redirigen. El Resumen cambia el plan y las alertas por una tarjeta de sobres. Se retira el simulador de salida de deudas (ADR-009). 9 pruebas Vitest; capturas del modo demo regeneradas. Desplegada.
- Marcados como pagados los pagos fijos y deudas anotadas del ciclo en curso que el usuario confirmó pagados.
- Fintoc retirado del proyecto: todos los datos vienen del scraping. Se borran la Lambda `extractor_movimientos`, su programación, el secreto `fpc/fintoc`, las colas SQS del webhook, `scripts/registrar_link.py`, los secretos de link tokens en floci y las variables de Fintoc y Emisso de `.env`. `terraform apply` destruyó 6 recursos y el plan queda sin cambios; la bodega se recargó con cuadraturas OK. ADR-001 y ADR-002 quedan como retiradas; README, arquitectura, diagrama, TODO y DUDAS actualizados.
- Hogar compartido (ADR-010), migración `0009_hogar.sql` aplicada en una transacción: tablas de hogar, miembros, invitaciones y productos compartidos; RLS de todas las tablas extendida al hogar (productos a elección del dueño, agregados solo si comparte todo, carro, anotaciones y marcas escribibles por el hogar); `ciclo_actual()` reemplaza a `caja_resumen` en `pagos_ciclo`, `lo_que_viene` y `estado_sobre`; `cerrar_compra` anota a nombre del dueño de la compra. Probado con un usuario de prueba en una transacción revertida: la pareja ve solo lo compartido y no ve agregados, su compra cae en el sobre del titular con su autoría, sus marcas de pago se ven en Mes, y no puede crear pagos fijos, editar sobres ni invitar; la vista del titular no cambia.
- App: pantalla Hogar (invitar, cancelar, quitar, elegir qué se comparte; vista de miembro con salida del hogar), aceptación automática de la invitación al primer ingreso, controles de edición ocultos para miembros y autoría en el carro. Desplegada.
- Hogar: las lecturas que traen una fila por persona (`credito_mes`, `plan_ajuste`, `perfil`) se filtran por el titular; sin eso el Resumen de un miembro fallaba con "multiple rows returned" (visto en los logs de Vercel). El texto de la invitación aclara que no se envía correo. Desplegado.
- Íconos: `favicon.ico`, `apple-touch-icon.png`, íconos 192/512 y `manifest.webmanifest` desde el logo; en iPhone ya no aparece la letra del título. Verificado que Vercel los sirve con HTTP 200.
- Vault: nuevas notas [[APP_WEB]] y [[OPERACION]]; [[ARQUITECTURA]] reescrita con la bodega real (sin RLS local ni tablas que no existen); mapa del vault con índice de ADRs; DUDAS 10 y 11 cerradas; TODO al día. `.env.example` sin `SUPABASE_DB_URL` (vive en el Llavero).
- Actualización a pedido y diaria (ADR-011): migración `0010_contabilidad_y_actualizacion.sql` aplicada (solicitudes, fotos de balance, conciliación y vistas `balance_actual`, `resultado_mensual`, `libro`, `conciliacion_saldos`); `scripts/trabajador_actualizacion.py` y agente de launchd instalado (`scripts/instalar_actualizacion.sh`). Probado de punta a punta: una solicitud pasó por pendiente → corriendo → parcial con avance por banco, y la corrida diaria partió sola al despertar el equipo.
- La carga solo toma una corrida si trae movimientos de cuenta (antes una corrida fallida con solo créditos podía reemplazar a la buena).
- `fpc_cuadrar` guarda sus verificaciones en `dw.conciliacion`; se publican en Supabase (Lambda redesplegada).
- App: botón Actualizar con avance por banco en el encabezado y pantalla Contabilidad (balance, resultados, libro y conciliación). Desplegada.
- Diagnóstico de red: el router anuncia ruta IPv6 sin dirección; por eso Falabella falla de forma intermitente (ver [[OPERACION]]).
- Topes de crédito en el Resumen: `presentacion.uso_credito` (compras nuevas con tarjeta y giros de la línea por ciclo; `dw.caja_movimiento` expone `giro_linea`) publicada en Supabase; migración `0011_topes_credito.sql` (uso y topes, con RLS de hogar). El tope baja un porcentaje cada ciclo hasta la meta; tarjeta del Resumen con barra, saldo por día y tope del próximo ciclo. Corregido el signo de las compras en cuotas (`monto_total_compra` viene positivo). Probado en demo guardando un tope; desplegado.
- Copias `*-safeBackup-*` que OneDrive sincronizó desde otro equipo se movieron fuera del repo (`~/.fpc/respaldos-onedrive/`): una de `providers.tf` hacía fallar Terraform.
